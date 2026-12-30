import type { Prisma, PrismaClient } from '@prisma/client'
import type { Logger } from 'pino'
import type { MinimalPushPayload, WebPushAdapter } from '../adapters/web-push.adapter.js'
import {
  addDaysToIsoDate,
  buildInvoiceReminderCopy,
  getWitaDateIso,
  INVOICE_REMINDER_LEAD_DAYS,
  type InvoiceReminderStage,
} from '../domain/invoice-reminder.js'
import type { EventHub } from '../services/event-hub.service.js'

const INVOICE_REMINDER_LOCK_KEY = 48291038
const DEFAULT_REMINDER_INTERVAL_MS = 5 * 60 * 1000
const DEFAULT_INITIAL_DELAY_MS = 15 * 1000

export interface InvoiceReminderJobDeps {
  eventHub?: EventHub
  webPushAdapter?: WebPushAdapter
}

export interface InvoiceReminderSweepOptions {
  now?: Date
}

export interface InvoiceReminderSweepItem {
  orderId: string
  orderCode: string
  stage: InvoiceReminderStage
  notifiedAdmin: boolean
}

export interface InvoiceReminderSweepResult {
  acquired: boolean
  remindedCount: number
  items: InvoiceReminderSweepItem[]
}

interface ClaimedInvoiceRow {
  id: string
  order_code: string
  customer_id: string
  remaining_amount: Prisma.Decimal | string | number
  invoice_due_at: Date
}

interface PendingDispatchItem {
  orderId: string
  orderCode: string
  customerId: string
  conversationId: string | null
  messageDto: {
    id: string
    senderRole: 'ADMIN'
    senderName: string
    text: string
    sentAt: string
    readByCustomer: boolean
    readByAdmin: boolean
  } | null
  stage: InvoiceReminderStage
  customerPushTitle: string
  customerPushBody: string
  notifyAdmin: boolean
  adminPushTitle: string | null
  adminPushBody: string | null
}

async function dispatchWebPushSafe(
  prisma: PrismaClient,
  adapter: WebPushAdapter | undefined,
  userIds: string[],
  payload: MinimalPushPayload,
): Promise<void> {
  if (!adapter || !adapter.enabled || userIds.length === 0) return

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId: { in: userIds } },
    select: { id: true, endpoint: true, p256dhKey: true, authKey: true },
  })
  if (subscriptions.length === 0) return

  const goneIds: string[] = []
  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        const res = await adapter.send(sub, payload)
        if (!res.ok && res.gone) goneIds.push(sub.id)
      } catch {
        // Best-effort delivery; never fail reminder scheduler
      }
    }),
  )

  if (goneIds.length > 0) {
    await prisma.pushSubscription
      .deleteMany({ where: { id: { in: goneIds } } })
      .catch(() => {})
  }
}

export async function runInvoiceReminderSweepOnce(
  prisma: PrismaClient,
  deps: InvoiceReminderJobDeps = {},
  options?: InvoiceReminderSweepOptions,
): Promise<InvoiceReminderSweepResult> {
  const now = options?.now ?? new Date()
  const todayWita = getWitaDateIso(now)
  const leadCutoff = addDaysToIsoDate(todayWita, INVOICE_REMINDER_LEAD_DAYS)

  const txResult = await prisma.$transaction(async (tx) => {
    const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(${INVOICE_REMINDER_LOCK_KEY}) AS locked
    `
    if (!lockRows[0]?.locked) {
      return { acquired: false as const, dispatches: [] as PendingDispatchItem[] }
    }

    const claimedRows = await tx.$queryRaw<ClaimedInvoiceRow[]>`
      UPDATE orders
      SET invoice_last_reminder_date = ${todayWita}::date,
          invoice_reminder_count = invoice_reminder_count + 1,
          updated_at = NOW()
      WHERE payment_scheme = 'INVOICE'
        AND invoice_approval_status = 'APPROVED'
        AND status NOT IN ('CANCELLED', 'EXPIRED')
        AND remaining_amount > 0
        AND invoice_due_at IS NOT NULL
        AND invoice_due_at <= ${leadCutoff}::date
        AND (invoice_last_reminder_date IS NULL OR invoice_last_reminder_date < ${todayWita}::date)
      RETURNING id, order_code, customer_id, remaining_amount, invoice_due_at
    `

    if (claimedRows.length === 0) {
      return { acquired: true as const, dispatches: [] as PendingDispatchItem[] }
    }

    const orderIds = claimedRows.map((row) => row.id)
    const conversations = await tx.conversation.findMany({
      where: { orderId: { in: orderIds } },
      select: { id: true, orderId: true },
    })
    const convIdByOrderId = new Map<string, string>()
    for (const conv of conversations) {
      if (conv.orderId) convIdByOrderId.set(conv.orderId, conv.id)
    }

    const dispatches: PendingDispatchItem[] = []

    for (const row of claimedRows) {
      const dueDateIso =
        row.invoice_due_at instanceof Date
          ? row.invoice_due_at.toISOString().slice(0, 10)
          : String(row.invoice_due_at).slice(0, 10)
      const amountIdr = Math.round(Number(row.remaining_amount))
      const copy = buildInvoiceReminderCopy({
        orderCode: row.order_code,
        amountIdr,
        dueDateIso,
        todayWitaIso: todayWita,
      })

      const convId = convIdByOrderId.get(row.id) ?? null
      let messageDto: PendingDispatchItem['messageDto'] = null

      if (convId) {
        const createdMsg = await tx.message.create({
          data: {
            conversationId: convId,
            senderId: null,
            senderRole: 'ADMIN',
            content: copy.chatText,
            readByCustomer: false,
            readByAdmin: true,
            createdAt: now,
          },
        })
        await tx.conversation.update({
          where: { id: convId },
          data: { lastMessageAt: now },
        })
        messageDto = {
          id: createdMsg.id,
          senderRole: 'ADMIN',
          senderName: 'Admin Hallopedia',
          text: createdMsg.content,
          sentAt: createdMsg.createdAt.toISOString(),
          readByCustomer: false,
          readByAdmin: true,
        }
      }

      dispatches.push({
        orderId: row.id,
        orderCode: row.order_code,
        customerId: row.customer_id,
        conversationId: convId,
        messageDto,
        stage: copy.stage,
        customerPushTitle: copy.customerPushTitle,
        customerPushBody: copy.customerPushBody,
        notifyAdmin: copy.notifyAdmin,
        adminPushTitle: copy.adminPushTitle,
        adminPushBody: copy.adminPushBody,
      })
    }

    return { acquired: true as const, dispatches }
  })

  if (!txResult.acquired) {
    return { acquired: false, remindedCount: 0, items: [] }
  }

  if (txResult.dispatches.length === 0) {
    return { acquired: true, remindedCount: 0, items: [] }
  }

  const needsAdminPush = txResult.dispatches.some((d) => d.notifyAdmin)
  const adminIds =
    needsAdminPush && deps.webPushAdapter?.enabled
      ? (
          await prisma.profile.findMany({
            where: { role: 'ADMIN' },
            select: { id: true },
          })
        ).map((a) => a.id)
      : []

  for (const item of txResult.dispatches) {
    if (deps.eventHub && item.conversationId && item.messageDto) {
      const eventPayload = {
        conversationId: item.conversationId,
        orderId: item.orderId,
        orderCode: item.orderCode,
        message: item.messageDto,
      }
      deps.eventHub.publishToUser(item.customerId, 'chat.message', eventPayload)
      deps.eventHub.publishToAdmins('chat.message', eventPayload)
    }

    await dispatchWebPushSafe(prisma, deps.webPushAdapter, [item.customerId], {
      title: item.customerPushTitle,
      body: item.customerPushBody,
      orderId: item.orderId,
      targetPath: `/dashboard/orders/${encodeURIComponent(item.orderId)}`,
      tag: `hallopedia-invoice-due-${item.orderId}-${todayWita}`,
    })

    if (item.notifyAdmin && item.adminPushTitle && item.adminPushBody && adminIds.length > 0) {
      await dispatchWebPushSafe(prisma, deps.webPushAdapter, adminIds, {
        title: item.adminPushTitle,
        body: item.adminPushBody,
        orderId: item.orderId,
        targetPath: `/admin/orders/${encodeURIComponent(item.orderId)}`,
        tag: `hallopedia-admin-invoice-due-${item.orderId}-${todayWita}`,
      })
    }
  }

  return {
    acquired: true,
    remindedCount: txResult.dispatches.length,
    items: txResult.dispatches.map((d) => ({
      orderId: d.orderId,
      orderCode: d.orderCode,
      stage: d.stage,
      notifiedAdmin: d.notifyAdmin,
    })),
  }
}

export function startInvoiceReminderScheduler(
  prisma: PrismaClient,
  logger: Logger,
  deps: InvoiceReminderJobDeps,
  options?: { intervalMs?: number; initialDelayMs?: number },
): { stop: () => void } {
  const intervalMs = options?.intervalMs ?? DEFAULT_REMINDER_INTERVAL_MS
  const initialDelayMs = options?.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS
  let running = false

  const tick = async () => {
    if (running) return
    running = true
    try {
      const result = await runInvoiceReminderSweepOnce(prisma, deps)
      if (result.remindedCount > 0) {
        logger.info(
          { remindedCount: result.remindedCount, items: result.items },
          'Dispatched daily automated PayLater invoice reminders',
        )
      }
    } catch (err) {
      logger.error({ err }, 'Invoice reminder scheduler tick failed')
    } finally {
      running = false
    }
  }

  const initialTimer = setTimeout(() => {
    void tick()
  }, initialDelayMs)
  initialTimer.unref()

  const intervalTimer = setInterval(() => {
    void tick()
  }, intervalMs)
  intervalTimer.unref()

  return {
    stop: () => {
      clearTimeout(initialTimer)
      clearInterval(intervalTimer)
    },
  }
}

