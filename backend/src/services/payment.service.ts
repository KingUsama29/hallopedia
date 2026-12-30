import { createHash, timingSafeEqual } from 'node:crypto'
import {
  Prisma,
  type OrderStatus,
  type PaymentChannel,
  type PaymentPurpose,
  type PaymentStatus,
  type PrismaClient,
} from '@prisma/client'
import {
  mapMidtransPaymentTypeToChannel,
  type MidtransAdapter,
  type MidtransTransactionStatus,
} from '../adapters/midtrans.adapter.js'
import type { MinimalPushPayload, WebPushAdapter } from '../adapters/web-push.adapter.js'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'
import {
  buildInvoiceReminderCopy,
  formatIndonesianDateOnly,
  getWitaDateIso,
  resolveDefaultInvoiceDueDate,
  type InvoiceReminderStage,
} from '../domain/invoice-reminder.js'
import { transitionOrder } from '../domain/order-state-machine.js'
import type {
  AdminInvoiceActionInput,
  AdminInvoiceReminderInput,
  CreateOrderPaymentInput,
  MidtransNotificationInput,
} from '../validators/payment.validator.js'
import type { EventHub } from './event-hub.service.js'
import { FULL_ORDER_INCLUDE, mapOrderRowToDto, type OrderRecordDto } from './order-mapper.js'
import { calculatePayNowDecimal } from './order-pricing.service.js'

const TERMINAL_PAYMENT_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  'SETTLED',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
])

const OPERATIONAL_NON_REGRESSION_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'BRIEF_SUBMITTED',
  'SCHEDULED',
  'PUBLISHED',
])

export interface InitiatedPaymentDto {
  paymentId: string
  orderId: string
  orderCode: string
  midtransOrderId: string
  paymentPurpose: PaymentPurpose
  channel: PaymentChannel
  amountIdr: number
  snapToken: string
  redirectUrl: string | null
  snapScriptUrl: string
  clientKey: string
  isProduction: boolean
  expiresAt: string | null
  reused: boolean
}

export interface WebhookProcessResult {
  midtransOrderId: string
  paymentStatus: PaymentStatus
  orderStatus: OrderStatus
  idempotent: boolean
  reconciliationFlag: boolean
}

export interface ReconciliationResultDto {
  order: OrderRecordDto
  paymentStatus: PaymentStatus
  midtransStatus: string
  reconciliationFlag: boolean
}

function toIdr(value: Prisma.Decimal): number {
  return Math.round(value.toNumber())
}

function toUtcDateOrNull(isoDate: string | null | undefined): Date | null {
  if (!isoDate) return null
  return new Date(`${isoDate}T00:00:00.000Z`)
}

function formatIdrText(amountIdr: number): string {
  return `Rp ${amountIdr.toLocaleString('id-ID')}`
}

export function verifyMidtransWebhookSignature(
  params: {
    orderId: string
    statusCode: string
    grossAmount: string
    signatureKey: string | undefined
  },
  serverKey: string,
): boolean {
  const provided = (params.signatureKey ?? '').trim().toLowerCase()
  if (!provided || !/^[0-9a-f]{128}$/.test(provided)) {
    return false
  }
  const expected = createHash('sha512')
    .update(`${params.orderId}${params.statusCode}${params.grossAmount}${serverKey}`)
    .digest('hex')

  const expectedBuf = Buffer.from(expected, 'hex')
  const providedBuf = Buffer.from(provided, 'hex')
  if (expectedBuf.length !== providedBuf.length) {
    return false
  }
  return timingSafeEqual(expectedBuf, providedBuf)
}

export interface PaymentRealtimeDeps {
  eventHub?: EventHub
  webPushAdapter?: WebPushAdapter
}

export class PaymentService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: Pick<AppEnv, 'MIDTRANS_SERVER_KEY' | 'ORDER_PAYMENT_EXPIRY_HOURS'>,
    private readonly midtrans: MidtransAdapter,
    private readonly realtime?: PaymentRealtimeDeps,
  ) {}

  async createCustomerPayment(
    customerId: string,
    orderId: string,
    input: CreateOrderPaymentInput,
  ): Promise<InitiatedPaymentDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: {
        customer: { select: { fullName: true, email: true } },
      },
    })
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }

    const now = new Date()
    if (
      order.paymentScheme !== 'INVOICE' &&
      order.status === 'PENDING_PAYMENT' &&
      order.paidAmount.equals(0) &&
      order.paymentExpiresAt !== null &&
      order.paymentExpiresAt <= now
    ) {
      await this.expireSingleOrderSafely(order.id)
      throw new AppError(
        409,
        'ORDER_ALREADY_EXPIRED',
        'Batas waktu pembayaran 12 jam telah berakhir. Gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.',
      )
    }

    if (order.status === 'EXPIRED' || order.status === 'CANCELLED') {
      throw new AppError(
        409,
        'ORDER_NOT_PAYABLE',
        'Pesanan yang sudah kedaluwarsa atau dibatalkan tidak dapat dibayar.',
      )
    }

    if (order.remainingAmount.lte(0)) {
      throw new AppError(409, 'ORDER_ALREADY_PAID', 'Pesanan ini sudah lunas 100%.')
    }

    let paymentPurpose: PaymentPurpose
    let amount: Prisma.Decimal

    if (order.paymentScheme === 'INVOICE') {
      if (order.invoiceApprovalStatus === 'SETTLED') {
        throw new AppError(409, 'ORDER_ALREADY_PAID', 'Tagihan Invoice ini sudah lunas 100%.')
      }
      if (order.invoiceApprovalStatus !== 'APPROVED') {
        throw new AppError(
          409,
          'INVOICE_NOT_APPROVED',
          'Pengajuan Invoice masih menunggu persetujuan Admin sebelum dapat dilunasi melalui Midtrans Snap.',
        )
      }
      if (input.purpose === 'DP_SETTLEMENT') {
        throw new AppError(
          409,
          'INVALID_PAYMENT_PURPOSE',
          'Pesanan skema Invoice tidak menggunakan tahap pelunasan DP.',
        )
      }
      paymentPurpose = 'INVOICE_SETTLEMENT'
      amount = order.remainingAmount
    } else if (order.paymentScheme === 'FULL') {
      if (!order.paidAmount.equals(0) || order.status !== 'PENDING_PAYMENT') {
        throw new AppError(409, 'ORDER_NOT_PAYABLE', 'Pesanan penuh ini tidak dalam status menunggu pembayaran.')
      }
      if (input.purpose === 'DP_SETTLEMENT' || input.purpose === 'INVOICE_SETTLEMENT') {
        throw new AppError(
          409,
          'INVALID_PAYMENT_PURPOSE',
          'Pesanan skema Penuh tidak menggunakan tahap pelunasan DP atau Invoice.',
        )
      }
      paymentPurpose = 'FULL'
      amount = order.totalAmount
    } else {
      // DP scheme
      if (input.purpose === 'INVOICE_SETTLEMENT') {
        throw new AppError(
          409,
          'INVALID_PAYMENT_PURPOSE',
          'Pesanan skema DP tidak menggunakan tahap pelunasan Invoice.',
        )
      }
      if (order.paidAmount.equals(0)) {
        if (input.purpose === 'DP_SETTLEMENT') {
          throw new AppError(
            409,
            'DP_INITIAL_REQUIRED',
            'Selesaikan pembayaran awal DP 50% terlebih dahulu sebelum pelunasan sisa tagihan.',
          )
        }
        paymentPurpose = 'DP_INITIAL'
        amount = calculatePayNowDecimal(order.totalAmount, 'DP')
      } else {
        if (input.purpose === 'INITIAL') {
          throw new AppError(
            409,
            'DP_ALREADY_PAID',
            'Uang muka DP 50% sudah terbayar. Gunakan tujuan DP_SETTLEMENT untuk melunasi sisa tagihan.',
          )
        }
        paymentPurpose = 'DP_SETTLEMENT'
        amount = order.remainingAmount
      }
    }

    // Reuse an existing active PENDING Snap payment for the same purpose & channel so duplicate clicks don't spam Midtrans,
    // while switching payment channel cleanly mints a fresh Snap token with the new enabled_payments list.
    const existingPending = await this.prisma.payment.findFirst({
      where: {
        orderId: order.id,
        paymentPurpose,
        ...(input.channel ? { channel: input.channel } : {}),
        status: 'PENDING',
        snapToken: { not: null },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { attemptNumber: 'desc' },
    })

    if (existingPending && existingPending.snapToken && existingPending.amount.equals(amount)) {
      return {
        paymentId: existingPending.id,
        orderId: order.id,
        orderCode: order.orderCode,
        midtransOrderId: existingPending.midtransOrderId,
        paymentPurpose: existingPending.paymentPurpose,
        channel: existingPending.channel,
        amountIdr: toIdr(existingPending.amount),
        snapToken: existingPending.snapToken,
        redirectUrl: null,
        snapScriptUrl: this.midtrans.snapScriptUrl,
        clientKey: this.midtrans.clientKey,
        isProduction: this.midtrans.isProduction,
        expiresAt: existingPending.expiresAt ? existingPending.expiresAt.toISOString() : null,
        reused: true,
      }
    }

    const latestAttempt = await this.prisma.payment.aggregate({
      where: { orderId: order.id },
      _max: { attemptNumber: true },
    })
    const attemptNumber = (latestAttempt._max.attemptNumber ?? 0) + 1
    const suffix =
      paymentPurpose === 'DP_SETTLEMENT'
        ? `S${attemptNumber}`
        : paymentPurpose === 'INVOICE_SETTLEMENT'
          ? `I${attemptNumber}`
          : `P${attemptNumber}`
    const midtransOrderId = `${order.orderCode}-${suffix}`

    const expiryDate =
      paymentPurpose === 'DP_SETTLEMENT' || paymentPurpose === 'INVOICE_SETTLEMENT'
        ? new Date(now.getTime() + this.env.ORDER_PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000)
        : (order.paymentExpiresAt ??
          new Date(now.getTime() + this.env.ORDER_PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000))

    const remainingMinutes = Math.max(1, Math.floor((expiryDate.getTime() - now.getTime()) / 60_000))
    const amountIdr = toIdr(amount)
    const itemLabel =
      paymentPurpose === 'DP_INITIAL'
        ? `DP 50% ${order.orderCode}`
        : paymentPurpose === 'DP_SETTLEMENT'
          ? `Pelunasan Sisa DP ${order.orderCode}`
          : paymentPurpose === 'INVOICE_SETTLEMENT'
            ? `Pelunasan Invoice ${order.orderCode}`
            : `Pembayaran Penuh ${order.orderCode}`

    const snap = await this.midtrans.createSnapTransaction({
      midtransOrderId,
      grossAmount: amountIdr,
      customer: {
        firstName: order.customer.fullName,
        email: order.customer.email,
        phone: order.contactWhatsapp,
      },
      itemDetails: [
        {
          id: midtransOrderId,
          name: itemLabel,
          price: amountIdr,
          quantity: 1,
        },
      ],
      expiryMinutes: remainingMinutes,
      ...(input.channel ? { preferredChannel: input.channel } : {}),
    })

    const createdPayment = await this.prisma.payment.create({
      data: {
        orderId: order.id,
        midtransOrderId,
        attemptNumber,
        paymentPurpose,
        channel: input.channel ?? 'QRIS',
        amount,
        status: 'PENDING',
        snapToken: snap.token,
        expiresAt: expiryDate,
      },
    })

    return {
      paymentId: createdPayment.id,
      orderId: order.id,
      orderCode: order.orderCode,
      midtransOrderId: createdPayment.midtransOrderId,
      paymentPurpose: createdPayment.paymentPurpose,
      channel: createdPayment.channel,
      amountIdr,
      snapToken: snap.token,
      redirectUrl: snap.redirectUrl,
      snapScriptUrl: this.midtrans.snapScriptUrl,
      clientKey: this.midtrans.clientKey,
      isProduction: this.midtrans.isProduction,
      expiresAt: createdPayment.expiresAt ? createdPayment.expiresAt.toISOString() : null,
      reused: false,
    }
  }

  async handleMidtransWebhook(notification: MidtransNotificationInput): Promise<WebhookProcessResult> {
    const isValidSig = verifyMidtransWebhookSignature(
      {
        orderId: notification.order_id,
        statusCode: notification.status_code,
        grossAmount: notification.gross_amount,
        signatureKey: notification.signature_key,
      },
      this.env.MIDTRANS_SERVER_KEY,
    )

    if (!isValidSig) {
      throw new AppError(401, 'INVALID_SIGNATURE', 'Tanda tangan webhook Midtrans tidak valid.')
    }

    // Defense-in-depth: cross-check authoritative transaction state directly via Midtrans Status API
    const verified = await this.midtrans.getTransactionStatus(notification.order_id)
    if (verified.transactionStatus === 'not_found') {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Transaksi tidak ditemukan di gateway Midtrans.')
    }

    return this.applyVerifiedMidtransStatus(verified, notification as Record<string, unknown>)
  }

  async reconcileCustomerPayment(
    customerId: string,
    orderId: string,
    paymentId: string,
  ): Promise<ReconciliationResultDto> {
    const payment = await this.prisma.payment.findFirst({
      where: {
        id: paymentId,
        orderId,
        order: { customerId },
      },
      include: { order: true },
    })

    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Data pembayaran pesanan tidak ditemukan.')
    }

    let finalStatus: PaymentStatus = payment.status
    let midtransStatus = payment.status.toLowerCase()
    let reconciliationFlag = payment.reconciliationFlag

    if (!TERMINAL_PAYMENT_STATUSES.has(payment.status)) {
      const verified = await this.midtrans.getTransactionStatus(payment.midtransOrderId)
      midtransStatus = verified.transactionStatus
      if (verified.transactionStatus !== 'not_found') {
        const processed = await this.applyVerifiedMidtransStatus(verified)
        finalStatus = processed.paymentStatus
        reconciliationFlag = processed.reconciliationFlag
      }
    }

    const updatedOrder = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: FULL_ORDER_INCLUDE,
    })
    if (!updatedOrder) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }

    return {
      order: mapOrderRowToDto(updatedOrder),
      paymentStatus: finalStatus,
      midtransStatus,
      reconciliationFlag,
    }
  }

  async handleAdminInvoiceAction(
    adminId: string,
    orderId: string,
    input: AdminInvoiceActionInput,
  ): Promise<OrderRecordDto> {
    const existing = await this.prisma.order.findUnique({ where: { id: orderId } })
    if (!existing) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }

    if (existing.paymentScheme !== 'INVOICE') {
      throw new AppError(
        422,
        'NOT_AN_INVOICE_ORDER',
        'Aksi verifikasi Invoice hanya berlaku untuk pesanan dengan skema Invoice Resmi.',
      )
    }

    if (existing.status === 'CANCELLED' || existing.status === 'EXPIRED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Pesanan yang sudah dibatalkan atau kedaluwarsa tidak dapat diverifikasi.',
      )
    }

    if (input.action === 'APPROVE') {
      if (
        existing.status !== 'WAITING_INVOICE_APPROVAL' ||
        existing.invoiceApprovalStatus !== 'PENDING_REVIEW'
      ) {
        throw new AppError(
          409,
          'INVOICE_ALREADY_PROCESSED',
          'Pengajuan Invoice ini sudah diproses sebelumnya.',
        )
      }

      const resolvedDueIso = input.dueAt ?? resolveDefaultInvoiceDueDate(existing.createdAt)
      const dueDate = toUtcDateOrNull(resolvedDueIso)
      const note = `Invoice instansi disetujui Admin dengan jatuh tempo ${formatIndonesianDateOnly(resolvedDueIso)}. Formulir brief dan penjadwalan telah dibuka; pelunasan dapat dilakukan langsung via Midtrans Snap di halaman pesanan.`

      await this.prisma.$transaction(async (tx) => {
        await transitionOrder(tx, {
          orderId: existing.id,
          fromStatus: 'WAITING_INVOICE_APPROVAL',
          toStatus: 'INVOICE_APPROVED',
          actorId: adminId,
          actorRole: 'ADMIN',
          note,
          extraWhere: {
            paymentScheme: 'INVOICE',
            invoiceApprovalStatus: 'PENDING_REVIEW',
          },
          extraData: {
            invoiceApprovalStatus: 'APPROVED',
            ...(dueDate ? { invoiceDueAt: dueDate } : {}),
          },
          systemMessage: {
            text: note,
            readByCustomer: false,
            readByAdmin: true,
          },
        })
      })
    } else if (input.action === 'SETTLE') {
      if (existing.invoiceApprovalStatus === 'SETTLED' || existing.remainingAmount.equals(0)) {
        throw new AppError(409, 'INVOICE_ALREADY_SETTLED', 'Tagihan Invoice ini sudah tercatat lunas.')
      }
      if (existing.invoiceApprovalStatus !== 'APPROVED') {
        throw new AppError(
          409,
          'INVOICE_NOT_APPROVED',
          'Invoice harus disetujui (APPROVE) terlebih dahulu sebelum ditandai lunas.',
        )
      }

      const now = new Date()
      const nextStatus: OrderStatus = OPERATIONAL_NON_REGRESSION_STATUSES.has(existing.status)
        ? existing.status
        : 'PAID'
      const note = `Pembayaran Invoice instansi sebesar ${formatIdrText(toIdr(existing.totalAmount))} dikonfirmasi Lunas 100% oleh Admin.`

      await this.prisma.$transaction(async (tx) => {
        const updated = await tx.order.updateMany({
          where: {
            id: existing.id,
            paymentScheme: 'INVOICE',
            invoiceApprovalStatus: { not: 'SETTLED' },
            status: existing.status,
          },
          data: {
            status: nextStatus,
            invoiceApprovalStatus: 'SETTLED',
            paidAmount: existing.totalAmount,
            remainingAmount: new Prisma.Decimal(0),
            paymentExpiresAt: null,
          },
        })

        if (updated.count !== 1) {
          throw new AppError(
            409,
            'CONCURRENT_STATE_CONFLICT',
            'Status Invoice berubah secara bersamaan. Muat ulang halaman.',
          )
        }

        const latestAttempt = await tx.payment.aggregate({
          where: { orderId: existing.id },
          _max: { attemptNumber: true },
        })
        await tx.payment.create({
          data: {
            orderId: existing.id,
            midtransOrderId: `${existing.orderCode}-INV-${(latestAttempt._max.attemptNumber ?? 0) + 1}`,
            attemptNumber: (latestAttempt._max.attemptNumber ?? 0) + 1,
            paymentPurpose: 'FULL',
            channel: 'INVOICE',
            amount: existing.totalAmount,
            status: 'SETTLED',
            paidAt: now,
          },
        })

        await tx.orderStatusLog.create({
          data: {
            orderId: existing.id,
            actorId: adminId,
            actorRole: 'ADMIN',
            previousStatus: existing.status,
            newStatus: nextStatus,
            note,
          },
        })

        const conversation = await tx.conversation.findUnique({
          where: { orderId: existing.id },
          select: { id: true },
        })
        if (conversation) {
          await tx.message.create({
            data: {
              conversationId: conversation.id,
              senderId: null,
              senderRole: 'SYSTEM',
              content: note,
              readByCustomer: false,
              readByAdmin: true,
              createdAt: now,
            },
          })
          await tx.conversation.update({
            where: { id: conversation.id },
            data: { lastMessageAt: now },
          })
        }
      })
    } else {
      // REJECT
      if (existing.status !== 'WAITING_INVOICE_APPROVAL' || !existing.paidAmount.equals(0)) {
        throw new AppError(
          409,
          'CANNOT_REJECT_INVOICE',
          'Hanya pengajuan Invoice yang masih menunggu persetujuan dan belum dibayar yang dapat ditolak.',
        )
      }

      const note = `Pengajuan Invoice ditolak oleh Admin. Alasan: ${input.reason}`
      await this.prisma.$transaction(async (tx) => {
        await transitionOrder(tx, {
          orderId: existing.id,
          fromStatus: 'WAITING_INVOICE_APPROVAL',
          toStatus: 'CANCELLED',
          actorId: adminId,
          actorRole: 'ADMIN',
          note,
          extraWhere: {
            paymentScheme: 'INVOICE',
            paidAmount: new Prisma.Decimal(0),
          },
          extraData: {
            paymentExpiresAt: null,
          },
          systemMessage: {
            text: note,
            readByCustomer: false,
            readByAdmin: true,
          },
        })
      })
    }

    const updatedOrder = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: FULL_ORDER_INCLUDE,
    })
    return mapOrderRowToDto(updatedOrder)
  }

  async sendManualInvoiceReminder(
    adminId: string,
    orderId: string,
    input: AdminInvoiceReminderInput,
  ): Promise<{ order: OrderRecordDto; stage: InvoiceReminderStage }> {
    const existing = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderCode: true,
        customerId: true,
        paymentScheme: true,
        status: true,
        invoiceApprovalStatus: true,
        invoiceDueAt: true,
        remainingAmount: true,
        conversation: { select: { id: true } },
      },
    })

    if (!existing) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }
    if (existing.paymentScheme !== 'INVOICE') {
      throw new AppError(
        422,
        'NOT_AN_INVOICE_ORDER',
        'Pengingat jatuh tempo hanya berlaku untuk pesanan dengan skema Invoice Resmi.',
      )
    }
    if (existing.status === 'CANCELLED' || existing.status === 'EXPIRED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Pesanan yang sudah dibatalkan atau kedaluwarsa tidak dapat dikirimi pengingat.',
      )
    }
    if (existing.invoiceApprovalStatus === 'SETTLED' || existing.remainingAmount.lte(0)) {
      throw new AppError(409, 'INVOICE_ALREADY_SETTLED', 'Tagihan Invoice ini sudah tercatat lunas.')
    }
    if (existing.invoiceApprovalStatus !== 'APPROVED') {
      throw new AppError(
        409,
        'INVOICE_NOT_APPROVED',
        'Setujui pengajuan Invoice terlebih dahulu sebelum mengirim pengingat tagihan.',
      )
    }

    const now = new Date()
    const todayWita = getWitaDateIso(now)
    const dueDateIso = existing.invoiceDueAt ? existing.invoiceDueAt.toISOString().slice(0, 10) : null
    const copy = buildInvoiceReminderCopy({
      orderCode: existing.orderCode,
      amountIdr: toIdr(existing.remainingAmount),
      dueDateIso,
      todayWitaIso: todayWita,
      customNote: input.note,
    })

    const txOut = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: {
          id: existing.id,
          paymentScheme: 'INVOICE',
          invoiceApprovalStatus: 'APPROVED',
          remainingAmount: { gt: new Prisma.Decimal(0) },
          status: { notIn: ['CANCELLED', 'EXPIRED'] },
        },
        data: {
          invoiceLastReminderDate: toUtcDateOrNull(todayWita),
          invoiceReminderCount: { increment: 1 },
        },
      })
      if (updated.count !== 1) {
        throw new AppError(
          409,
          'CONCURRENT_STATE_CONFLICT',
          'Status Invoice berubah secara bersamaan. Muat ulang halaman.',
        )
      }

      let messageDto: {
        id: string
        senderRole: 'ADMIN'
        senderName: string
        text: string
        sentAt: string
        readByCustomer: boolean
        readByAdmin: boolean
      } | null = null

      if (existing.conversation) {
        const msg = await tx.message.create({
          data: {
            conversationId: existing.conversation.id,
            senderId: adminId,
            senderRole: 'ADMIN',
            content: copy.chatText,
            readByCustomer: false,
            readByAdmin: true,
            createdAt: now,
          },
          include: { sender: { select: { fullName: true } } },
        })
        await tx.conversation.update({
          where: { id: existing.conversation.id },
          data: { lastMessageAt: now },
        })
        messageDto = {
          id: msg.id,
          senderRole: 'ADMIN',
          senderName: msg.sender?.fullName || 'Admin Hallopedia',
          text: msg.content,
          sentAt: msg.createdAt.toISOString(),
          readByCustomer: false,
          readByAdmin: true,
        }
      }

      return { messageDto }
    })

    if (this.realtime?.eventHub && existing.conversation && txOut.messageDto) {
      const eventPayload = {
        conversationId: existing.conversation.id,
        orderId: existing.id,
        orderCode: existing.orderCode,
        message: txOut.messageDto,
      }
      this.realtime.eventHub.publishToUser(existing.customerId, 'chat.message', eventPayload)
      this.realtime.eventHub.publishToAdmins('chat.message', eventPayload)
    }

    await this.dispatchPushSafe([existing.customerId], {
      title: copy.customerPushTitle,
      body: copy.customerPushBody,
      orderId: existing.id,
      targetPath: `/dashboard/orders/${encodeURIComponent(existing.id)}`,
      tag: `hallopedia-invoice-due-${existing.id}-${todayWita}`,
    })

    const updatedOrder = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: FULL_ORDER_INCLUDE,
    })
    return { order: mapOrderRowToDto(updatedOrder), stage: copy.stage }
  }

  private async dispatchPushSafe(userIds: string[], payload: MinimalPushPayload): Promise<void> {
    const adapter = this.realtime?.webPushAdapter
    if (!adapter || !adapter.enabled || userIds.length === 0) return

    const subscriptions = await this.prisma.pushSubscription.findMany({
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
          // Best-effort push delivery
        }
      }),
    )

    if (goneIds.length > 0) {
      await this.prisma.pushSubscription
        .deleteMany({ where: { id: { in: goneIds } } })
        .catch(() => {})
    }
  }

  private async applyVerifiedMidtransStatus(
    verified: MidtransTransactionStatus,
    rawNotification?: Record<string, unknown>,
  ): Promise<WebhookProcessResult> {
    const rawPayload = (rawNotification ?? verified.rawPayload) as Prisma.InputJsonValue

    interface PostCommitBroadcast {
      conversationId: string
      orderId: string
      orderCode: string
      customerId: string
      isInvoiceSettlement: boolean
      messageDto: {
        id: string
        senderRole: 'SYSTEM'
        senderName: string
        text: string
        sentAt: string
        readByCustomer: boolean
        readByAdmin: boolean
      }
    }

    const txOutcome = await this.prisma.$transaction<{
      result: WebhookProcessResult
      broadcast: PostCommitBroadcast | null
    }>(async (tx) => {
      const payment = await tx.payment.findUnique({
        where: { midtransOrderId: verified.orderId },
        include: { order: true },
      })

      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Catatan pembayaran tidak ditemukan.')
      }

      // Strict amount comparison using Decimal (never floating point)
      let verifiedAmount: Prisma.Decimal
      try {
        verifiedAmount = new Prisma.Decimal(verified.grossAmount)
      } catch {
        throw new AppError(422, 'AMOUNT_MISMATCH', 'Nominal gross_amount dari Midtrans tidak valid.')
      }

      if (!payment.amount.equals(verifiedAmount)) {
        throw new AppError(
          422,
          'AMOUNT_MISMATCH',
          'Nominal pembayaran tidak cocok dengan tagihan resmi di server.',
        )
      }

      const txStatus = verified.transactionStatus.toLowerCase()
      const fraudStatus = (verified.fraudStatus ?? '').toLowerCase()
      const detectedChannel = mapMidtransPaymentTypeToChannel(
        verified.paymentType,
        verified.vaBank,
        payment.channel,
      )

      const isSettled =
        txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus === 'accept')

      // Idempotency:
      // - Already SETTLED payment is always a 200 no-op (prevents double credit or duplicate logs).
      // - Non-settlement replay on an already-terminal payment (EXPIRED/CANCELLED/FAILED) is also a 200 no-op.
      // - HOWEVER, if Midtrans confirms settlement on a locally EXPIRED/CANCELLED/FAILED attempt (e.g., after
      //   expiry-sweeper ran), NEVER swallow it silently — route it into Guardrail #5 to flag reconciliation!
      if (
        payment.status === 'SETTLED' ||
        (TERMINAL_PAYMENT_STATUSES.has(payment.status) && !isSettled)
      ) {
        return {
          result: {
            midtransOrderId: payment.midtransOrderId,
            paymentStatus: payment.status,
            orderStatus: payment.order.status,
            idempotent: true,
            reconciliationFlag: payment.reconciliationFlag,
          },
          broadcast: null,
        }
      }

      if (!isSettled) {
        let nextPayStatus: PaymentStatus | null = null
        if (txStatus === 'expire') nextPayStatus = 'EXPIRED'
        else if (txStatus === 'cancel') nextPayStatus = 'CANCELLED'
        else if (txStatus === 'deny' || txStatus === 'failure') nextPayStatus = 'FAILED'

        if (!nextPayStatus) {
          // Still pending (including capture + fraud_status='challenge' which must NOT settle)
          await tx.payment.update({
            where: { id: payment.id },
            data: {
              channel: detectedChannel,
              ...(verified.transactionId ? { midtransTransactionId: verified.transactionId } : {}),
              rawWebhookPayload: rawPayload,
            },
          })
          return {
            result: {
              midtransOrderId: payment.midtransOrderId,
              paymentStatus: 'PENDING',
              orderStatus: payment.order.status,
              idempotent: false,
              reconciliationFlag: false,
            },
            broadcast: null,
          }
        }

        const updatedFail = await tx.payment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: {
            status: nextPayStatus,
            channel: detectedChannel,
            ...(verified.transactionId ? { midtransTransactionId: verified.transactionId } : {}),
            rawWebhookPayload: rawPayload,
          },
        })

        return {
          result: {
            midtransOrderId: payment.midtransOrderId,
            paymentStatus: updatedFail.count === 1 ? nextPayStatus : payment.status,
            orderStatus: payment.order.status,
            idempotent: updatedFail.count !== 1,
            reconciliationFlag: false,
          },
          broadcast: null,
        }
      }

      // Settled path: optimistic lock on Payment(current non-SETTLED status -> SETTLED)
      const now = new Date()
      const order = payment.order
      const isLateOrClosedAttempt =
        payment.status !== 'PENDING' ||
        order.status === 'EXPIRED' ||
        order.status === 'CANCELLED' ||
        order.remainingAmount.lte(0) ||
        (order.paymentScheme === 'INVOICE' && order.invoiceApprovalStatus === 'SETTLED')

      const updatedPay = await tx.payment.updateMany({
        where: { id: payment.id, status: payment.status },
        data: {
          status: 'SETTLED',
          channel: detectedChannel,
          ...(verified.transactionId ? { midtransTransactionId: verified.transactionId } : {}),
          rawWebhookPayload: rawPayload,
          paidAt: now,
          ...(isLateOrClosedAttempt ? { reconciliationFlag: true } : {}),
        },
      })

      if (updatedPay.count !== 1) {
        return {
          result: {
            midtransOrderId: payment.midtransOrderId,
            paymentStatus: 'SETTLED',
            orderStatus: order.status,
            idempotent: true,
            reconciliationFlag: payment.reconciliationFlag || isLateOrClosedAttempt,
          },
          broadcast: null,
        }
      }

      // Guardrail #5: Late settlement on EXPIRED/CANCELLED/already-settled order or locally closed attempt -> flag reconciliation for Admin, never silently revive
      if (isLateOrClosedAttempt) {
        const isAlreadySettled =
          order.remainingAmount.lte(0) ||
          (order.paymentScheme === 'INVOICE' && order.invoiceApprovalStatus === 'SETTLED')
        const reconReason = isAlreadySettled
          ? `saat tagihan pesanan sudah tercatat lunas (status ${order.status})`
          : `terlambat saat pesanan berstatus ${order.status}`
        const reconNote = `REKONSILIASI ADMIN: Pembayaran Midtrans (${payment.midtransOrderId}) sebesar ${formatIdrText(toIdr(payment.amount))} diterima ${reconReason}. Status pesanan tidak diubah otomatis; harap verifikasi refund atau penerbitan ulang manual.`
        await tx.orderStatusLog.create({
          data: {
            orderId: order.id,
            actorId: null,
            actorRole: 'SYSTEM',
            previousStatus: order.status,
            newStatus: order.status,
            note: reconNote,
          },
        })
        const conv = await tx.conversation.findUnique({
          where: { orderId: order.id },
          select: { id: true },
        })
        if (conv) {
          await tx.message.create({
            data: {
              conversationId: conv.id,
              senderId: null,
              senderRole: 'SYSTEM',
              content: reconNote,
              readByCustomer: true,
              readByAdmin: false,
              createdAt: now,
            },
          })
          await tx.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: now } })
        }
        return {
          result: {
            midtransOrderId: payment.midtransOrderId,
            paymentStatus: 'SETTLED',
            orderStatus: order.status,
            idempotent: false,
            reconciliationFlag: true,
          },
          broadcast: null,
        }
      }

      const nextPaid = order.paidAmount.plus(payment.amount)
      if (nextPaid.gt(order.totalAmount)) {
        throw new AppError(
          422,
          'OVERPAYMENT_DETECTED',
          'Nominal pembayaran melebihi sisa tagihan pesanan.',
        )
      }

      const nextRemaining = order.totalAmount.minus(nextPaid)

      // Non-regression: operational statuses (BRIEF_SUBMITTED / SCHEDULED / PUBLISHED) stay intact on DP settlement
      let nextOrderStatus: OrderStatus = order.status
      if (OPERATIONAL_NON_REGRESSION_STATUSES.has(order.status)) {
        nextOrderStatus = order.status
      } else if (nextRemaining.equals(0)) {
        nextOrderStatus = 'PAID'
      } else {
        nextOrderStatus = 'DP_PAID'
      }

      const updatedOrder = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          paidAmount: order.paidAmount,
        },
        data: {
          status: nextOrderStatus,
          paidAmount: nextPaid,
          remainingAmount: nextRemaining,
          paymentExpiresAt: null,
          ...(order.paymentScheme === 'INVOICE' && nextRemaining.equals(0)
            ? { invoiceApprovalStatus: 'SETTLED' }
            : {}),
        },
      })

      if (updatedOrder.count !== 1) {
        throw new AppError(
          409,
          'CONCURRENT_STATE_CONFLICT',
          'Status pesanan berubah secara bersamaan saat memproses pembayaran.',
        )
      }

      const note =
        payment.paymentPurpose === 'DP_INITIAL'
          ? `Pembayaran DP 50% (${formatIdrText(toIdr(payment.amount))}) terkonfirmasi melalui Midtrans. Sisa pelunasan ${formatIdrText(toIdr(nextRemaining))}.`
          : payment.paymentPurpose === 'DP_SETTLEMENT'
            ? `Pelunasan sisa pembayaran DP (${formatIdrText(toIdr(payment.amount))}) terkonfirmasi melalui Midtrans. Pesanan kini lunas 100%.`
            : payment.paymentPurpose === 'INVOICE_SETTLEMENT'
              ? `Pelunasan tagihan Invoice (${formatIdrText(toIdr(payment.amount))}) terkonfirmasi otomatis melalui Midtrans. Pesanan kini lunas 100%.`
              : `Pembayaran penuh (${formatIdrText(toIdr(payment.amount))}) terkonfirmasi melalui Midtrans. Anda siap mengirim brief & materi kampanye.`

      await tx.orderStatusLog.create({
        data: {
          orderId: order.id,
          actorId: null,
          actorRole: 'SYSTEM',
          previousStatus: order.status,
          newStatus: nextOrderStatus,
          note,
        },
      })

      const conv = await tx.conversation.findUnique({
        where: { orderId: order.id },
        select: { id: true },
      })
      let broadcast: PostCommitBroadcast | null = null
      if (conv) {
        const createdMsg = await tx.message.create({
          data: {
            conversationId: conv.id,
            senderId: null,
            senderRole: 'SYSTEM',
            content: note,
            readByCustomer: true,
            readByAdmin: false,
            createdAt: now,
          },
        })
        await tx.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: now } })
        broadcast = {
          conversationId: conv.id,
          orderId: order.id,
          orderCode: order.orderCode,
          customerId: order.customerId,
          isInvoiceSettlement: payment.paymentPurpose === 'INVOICE_SETTLEMENT',
          messageDto: {
            id: createdMsg.id,
            senderRole: 'SYSTEM',
            senderName: 'Sistem Pesanan Hallopedia',
            text: createdMsg.content,
            sentAt: createdMsg.createdAt.toISOString(),
            readByCustomer: true,
            readByAdmin: false,
          },
        }
      }

      return {
        result: {
          midtransOrderId: payment.midtransOrderId,
          paymentStatus: 'SETTLED',
          orderStatus: nextOrderStatus,
          idempotent: false,
          reconciliationFlag: false,
        },
        broadcast,
      }
    })

    if (txOutcome.broadcast) {
      const broadcast = txOutcome.broadcast
      if (this.realtime?.eventHub) {
        const eventPayload = {
          conversationId: broadcast.conversationId,
          orderId: broadcast.orderId,
          orderCode: broadcast.orderCode,
          message: broadcast.messageDto,
        }
        this.realtime.eventHub.publishToUser(broadcast.customerId, 'chat.message', eventPayload)
        this.realtime.eventHub.publishToAdmins('chat.message', eventPayload)
      }
      if (broadcast.isInvoiceSettlement && this.realtime?.webPushAdapter?.enabled) {
        const admins = await this.prisma.profile.findMany({
          where: { role: 'ADMIN' },
          select: { id: true },
        })
        await this.dispatchPushSafe(
          admins.map((a) => a.id),
          {
            title: 'Pelunasan Invoice Otomatis · Hallopedia',
            body: `Tagihan Invoice pesanan ${broadcast.orderCode} baru saja dilunasi pelanggan melalui Midtrans.`,
            orderId: broadcast.orderId,
            targetPath: `/admin/orders/${encodeURIComponent(broadcast.orderId)}`,
            tag: `hallopedia-invoice-settled-${broadcast.orderId}`,
          },
        )
      }
    }

    return txOutcome.result
  }

  private async expireSingleOrderSafely(orderId: string): Promise<void> {
    const note = `Batas waktu pembayaran ${this.env.ORDER_PAYMENT_EXPIRY_HOURS} jam terlewati sebelum konfirmasi pembayaran diterima. Pesanan otomatis kedaluwarsa — gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.`
    try {
      await this.prisma.$transaction(async (tx) => {
        await transitionOrder(tx, {
          orderId,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'EXPIRED',
          actorId: null,
          actorRole: 'SYSTEM',
          note,
          extraWhere: {
            paymentScheme: { not: 'INVOICE' },
            paidAmount: new Prisma.Decimal(0),
            paymentExpiresAt: { lte: new Date() },
          },
          systemMessage: {
            text: note,
            readByCustomer: true,
            readByAdmin: true,
          },
        })
      })
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONCURRENT_STATE_CONFLICT') {
        return
      }
      throw error
    }
  }
}
