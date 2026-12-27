import type { PrismaClient } from '@prisma/client'
import type { Logger } from 'pino'

const EXPIRY_SWEEPER_LOCK_KEY = 48291037
const DEFAULT_SWEEP_INTERVAL_MS = 5 * 60 * 1000
const DEFAULT_GRACE_MINUTES = 10

export interface ExpirySweepOptions {
  expiryHours?: number
  graceMinutes?: number
}

export interface ExpirySweepResult {
  acquired: boolean
  expiredCount: number
  expiredOrderIds: string[]
}

export async function runExpirySweepOnce(
  prisma: PrismaClient,
  options?: ExpirySweepOptions,
): Promise<ExpirySweepResult> {
  const expiryHours = options?.expiryHours ?? 12
  const graceMinutes = Math.max(0, Math.floor(options?.graceMinutes ?? DEFAULT_GRACE_MINUTES))
  const note = `Batas waktu pembayaran ${expiryHours} jam terlewati sebelum konfirmasi pembayaran diterima. Pesanan otomatis kedaluwarsa — gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.`

  return prisma.$transaction(async (tx) => {
    // Transaction-scoped advisory lock works safely with PgBouncer/Prisma pools and auto-releases on commit/rollback
    const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(${EXPIRY_SWEEPER_LOCK_KEY}) AS locked
    `
    if (!lockRows[0]?.locked) {
      return { acquired: false, expiredCount: 0, expiredOrderIds: [] }
    }

    const expiredRows = await tx.$queryRaw<Array<{ id: string }>>`
      UPDATE orders
      SET status = 'EXPIRED', updated_at = NOW()
      WHERE status = 'PENDING_PAYMENT'
        AND payment_scheme <> 'INVOICE'
        AND paid_amount = 0
        AND payment_expires_at IS NOT NULL
        AND payment_expires_at <= NOW() - (${graceMinutes} * INTERVAL '1 minute')
      RETURNING id
    `

    if (expiredRows.length === 0) {
      return { acquired: true, expiredCount: 0, expiredOrderIds: [] }
    }

    const expiredIds = expiredRows.map((row) => row.id)

    await tx.payment.updateMany({
      where: {
        orderId: { in: expiredIds },
        status: 'PENDING',
      },
      data: {
        status: 'EXPIRED',
      },
    })

    await tx.orderStatusLog.createMany({
      data: expiredIds.map((orderId) => ({
        orderId,
        actorId: null,
        actorRole: 'SYSTEM',
        previousStatus: 'PENDING_PAYMENT',
        newStatus: 'EXPIRED',
        note,
      })),
    })

    const conversations = await tx.conversation.findMany({
      where: { orderId: { in: expiredIds } },
      select: { id: true },
    })

    if (conversations.length > 0) {
      const convIds = conversations.map((c) => c.id)
      const sentAt = new Date()
      await tx.message.createMany({
        data: convIds.map((conversationId) => ({
          conversationId,
          senderId: null,
          senderRole: 'SYSTEM',
          content: note,
          readByCustomer: true,
          readByAdmin: true,
          createdAt: sentAt,
        })),
      })
      await tx.conversation.updateMany({
        where: { id: { in: convIds } },
        data: { lastMessageAt: sentAt },
      })
    }

    return {
      acquired: true,
      expiredCount: expiredIds.length,
      expiredOrderIds: expiredIds,
    }
  })
}

export function startExpirySweeper(
  prisma: PrismaClient,
  logger: Logger,
  options?: ExpirySweepOptions & { intervalMs?: number },
): { stop: () => void } {
  const intervalMs = options?.intervalMs ?? DEFAULT_SWEEP_INTERVAL_MS
  let running = false

  const tick = async () => {
    if (running) return
    running = true
    try {
      const result = await runExpirySweepOnce(prisma, options)
      if (result.expiredCount > 0) {
        logger.info(
          { expiredCount: result.expiredCount, expiredOrderIds: result.expiredOrderIds },
          'Expired overdue unpaid orders via background sweeper',
        )
      }
    } catch (err) {
      logger.error({ err }, 'Order expiry sweeper tick failed')
    } finally {
      running = false
    }
  }

  const timer = setInterval(() => {
    void tick()
  }, intervalMs)
  timer.unref()

  return {
    stop: () => {
      clearInterval(timer)
    },
  }
}
