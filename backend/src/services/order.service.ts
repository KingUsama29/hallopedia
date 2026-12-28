import { randomInt } from 'node:crypto'
import { Prisma, type OrderStatus, type PaymentScheme, type PrismaClient } from '@prisma/client'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'
import { transitionOrder } from '../domain/order-state-machine.js'
import type {
  AdminListOrdersQueryInput,
  CancelOrderInput,
  CreateOrderInput,
  ListOrdersQueryInput,
  OrderItemInput,
  OrderQuoteInput,
} from '../validators/order.validator.js'
import {
  FULL_ORDER_INCLUDE,
  ORDER_LIST_INCLUDE,
  mapOrderRowToDto,
  type FullOrderRow,
  type OrderQuoteDto,
  type OrderRecordDto,
} from './order-mapper.js'
import {
  OrderPricingService,
  priceOrderFromCatalog,
  type PricedOrderResult,
} from './order-pricing.service.js'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_CODE_RETRY_ATTEMPTS = 3

const PAYMENT_SCHEME_LABELS: Record<PaymentScheme, string> = {
  FULL: 'Penuh',
  DP: 'DP 50%',
  INVOICE: 'Invoice',
}

const SERVICE_TYPE_LABELS = {
  DIRECT_POST: 'Publikasi Langsung',
  VISIT_PRODUCTION: 'Kunjungan Produksi (Visit)',
} as const

const CONTENT_FORMAT_LABELS = {
  FEED_REELS: 'Feed / Reels',
  INSTASTORY: 'Instastory',
  VISIT_BUNDLE: 'Visit + Talent (Reels & Story)',
} as const

export interface RecreatedOrderDraftDto {
  sourceOrderCode: string
  priceChanged: boolean
  previousTotalIdr: number
  nextTotalIdr: number
  droppedItemsCount: number
  draft: {
    items: Array<
      | {
          id: string
          itemKind: 'A_LA_CARTE'
          contentFormat: 'FEED_REELS' | 'INSTASTORY'
          publicationStyle: 'SEPARATE' | 'COLLAB'
          selectedAccountIds: string[]
        }
      | {
          id: string
          itemKind: 'ALL_IN_BUNDLE'
          packageId: string
          packageSku: string
          contentFormat: 'FEED_REELS' | 'INSTASTORY'
          publicationStyle: 'SEPARATE' | 'COLLAB'
          selectedAccountIds: string[]
        }
      | {
          id: string
          itemKind: 'VISIT_PACKAGE'
          packageId: string
          packageSku: string
          selectedAccountIds: string[]
        }
    >
    paymentScheme: PaymentScheme
    totalPriceIdr: number
    payNowIdr: number
  }
}

function generateCollisionSafeOrderCode(now: Date): string {
  const witaDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
  })
    .format(now)
    .replace(/-/g, '')

  let suffix = ''
  for (let i = 0; i < 4; i += 1) {
    suffix += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]
  }
  return `HLP-${witaDate}-${suffix}`
}

function toUtcDateOrNull(isoDate: string | null | undefined): Date | null {
  if (!isoDate) return null
  return new Date(`${isoDate}T00:00:00.000Z`)
}

function isOrderOverdueForExpiry(order: {
  status: OrderStatus
  paymentScheme: PaymentScheme
  paidAmount: Prisma.Decimal
  paymentExpiresAt: Date | null
}): boolean {
  return (
    order.status === 'PENDING_PAYMENT' &&
    order.paymentScheme !== 'INVOICE' &&
    order.paidAmount.equals(0) &&
    order.paymentExpiresAt !== null &&
    order.paymentExpiresAt <= new Date()
  )
}

function isOrderCodeUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false
  const prismaError = error as { code?: string; meta?: { target?: unknown } }
  if (prismaError.code !== 'P2002') return false

  const target = prismaError.meta?.target
  if (Array.isArray(target)) {
    return target.some((entry) => entry === 'order_code' || entry === 'orderCode')
  }
  if (typeof target === 'string') {
    return target.includes('order_code') || target.includes('orderCode')
  }
  return false
}

export class OrderService {
  private readonly pricingService: OrderPricingService

  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: Pick<AppEnv, 'ORDER_PAYMENT_EXPIRY_HOURS'>,
    pricingService?: OrderPricingService,
  ) {
    this.pricingService = pricingService ?? new OrderPricingService(prisma)
  }

  async quoteOrder(input: OrderQuoteInput): Promise<OrderQuoteDto> {
    const priced = await this.pricingService.price(input.items, input.paymentScheme)
    return {
      sourceName: priced.sourceName,
      serviceType: priced.serviceType,
      paymentScheme: priced.paymentScheme,
      allowedPaymentSchemes: priced.allowedPaymentSchemes,
      totalIdr: priced.totalIdr,
      payNowIdr: priced.payNowIdr,
      remainingAfterPayNowIdr: priced.remainingAfterPayNowIdr,
      items: priced.items.map((item) => ({
        itemKind: item.itemKind,
        packageId: item.packageId,
        packageSku: item.packageSku,
        contentFormat: item.contentFormat,
        publicationStyle: item.publicationStyle,
        label: item.labelSnapshot,
        sublabel: item.sublabelSnapshot,
        bonusMirroringNote: item.bonusMirroringSnapshot,
        subtotalIdr: item.subtotalIdr,
        accounts: item.accounts.map((acc) => ({
          id: acc.mediaAccountId,
          name: acc.accountNameSnapshot,
          handle: acc.accountHandleSnapshot,
          regionLabel: acc.regionLabelSnapshot,
          monogram: acc.monogram,
          ...(acc.logoPath ? { logoPath: acc.logoPath } : {}),
          appliedUnitPriceIdr: acc.appliedUnitPriceIdr,
        })),
      })),
    }
  }

  async createOrder(customerId: string, input: CreateOrderInput): Promise<OrderRecordDto> {
    const customer = await this.prisma.profile.findUnique({
      where: { id: customerId },
      select: { id: true, role: true },
    })
    if (!customer || customer.role !== 'CUSTOMER') {
      throw new AppError(403, 'FORBIDDEN', 'Hanya akun pelanggan yang dapat membuat pesanan.')
    }

    const priced = await this.pricingService.price(input.items, input.paymentScheme.scheme)

    if (input.schedulePreference.serviceType !== priced.serviceType) {
      throw new AppError(
        422,
        'SERVICE_TYPE_MISMATCH',
        `Preferensi jadwal harus sesuai tipe layanan nota (${priced.serviceType}).`,
      )
    }

    const created = await this.persistOrderWithRetry(customerId, input, priced, 1)
    return mapOrderRowToDto(created)
  }

  async listCustomerOrders(
    customerId: string,
    query: ListOrdersQueryInput,
  ): Promise<{
    orders: OrderRecordDto[]
    meta: { page: number; limit: number; total: number }
  }> {
    await this.expireOverdueOrdersForCustomer(customerId)

    const where: Prisma.OrderWhereInput = {
      customerId,
      ...(query.status ? { status: query.status } : {}),
    }

    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: ORDER_LIST_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.order.count({ where }),
    ])

    return {
      orders: rows.map(mapOrderRowToDto),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
      },
    }
  }

  async listAdminOrders(query: AdminListOrdersQueryInput): Promise<{
    orders: OrderRecordDto[]
    meta: { page: number; limit: number; total: number }
  }> {
    const search = query.q?.trim()
    const where: Prisma.OrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.scheme ? { paymentScheme: query.scheme } : {}),
      ...(search
        ? {
            OR: [
              { orderCode: { contains: search, mode: 'insensitive' } },
              { brandName: { contains: search, mode: 'insensitive' } },
              { customer: { fullName: { contains: search, mode: 'insensitive' } } },
              { customer: { email: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    }

    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: FULL_ORDER_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.order.count({ where }),
    ])

    return {
      orders: rows.map(mapOrderRowToDto),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
      },
    }
  }

  async getAdminOrderById(orderId: string): Promise<OrderRecordDto> {
    let order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: FULL_ORDER_INCLUDE,
    })
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }
    if (isOrderOverdueForExpiry(order)) {
      await this.expireSingleOrderSafely(order.id)
      order = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: FULL_ORDER_INCLUDE,
      })
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
      }
    }
    return mapOrderRowToDto(order)
  }

  async getCustomerOrderById(customerId: string, orderId: string): Promise<OrderRecordDto> {
    const existing = await this.loadOwnedOrderOr404(customerId, orderId)
    if (isOrderOverdueForExpiry(existing)) {
      await this.expireSingleOrderSafely(existing.id)
      const refreshed = await this.loadOwnedOrderOr404(customerId, orderId)
      return mapOrderRowToDto(refreshed)
    }
    return mapOrderRowToDto(existing)
  }

  async cancelCustomerOrder(
    customerId: string,
    orderId: string,
    input: CancelOrderInput,
  ): Promise<OrderRecordDto> {
    const existing = await this.loadOwnedOrderOr404(customerId, orderId)

    if (isOrderOverdueForExpiry(existing)) {
      await this.expireSingleOrderSafely(existing.id)
      throw new AppError(
        409,
        'ORDER_ALREADY_EXPIRED',
        'Batas waktu pembayaran telah berakhir sehingga pesanan otomatis kedaluwarsa.',
      )
    }

    const cancellableStatus =
      existing.status === 'PENDING_PAYMENT' || existing.status === 'WAITING_INVOICE_APPROVAL'
    if (!cancellableStatus || !existing.paidAmount.equals(0)) {
      throw new AppError(
        409,
        'CANNOT_CANCEL_ORDER',
        'Pesanan yang sudah dibayar, kedaluwarsa, atau sedang diproses tidak dapat dibatalkan.',
      )
    }

    const reason = input.reason.trim()
    const note = reason
      ? `Pesanan dibatalkan oleh pelanggan. Alasan: ${reason}`
      : 'Pesanan dibatalkan oleh pelanggan sebelum pembayaran dikonfirmasi.'

    const now = new Date()
    await this.prisma.$transaction(async (tx) => {
      await transitionOrder(tx, {
        orderId: existing.id,
        fromStatus: existing.status,
        toStatus: 'CANCELLED',
        actorId: customerId,
        actorRole: 'CUSTOMER',
        note,
        extraWhere: {
          customerId,
          paidAmount: new Prisma.Decimal(0),
          ...(existing.status === 'PENDING_PAYMENT' && existing.paymentScheme !== 'INVOICE'
            ? { OR: [{ paymentExpiresAt: null }, { paymentExpiresAt: { gt: now } }] }
            : {}),
        },
        extraData: {
          paymentExpiresAt: null,
        },
        systemMessage: {
          text: note,
          readByCustomer: true,
          readByAdmin: true,
        },
      })
    })

    const updated = await this.loadOwnedOrderOr404(customerId, orderId)
    return mapOrderRowToDto(updated)
  }

  async recreateExpiredOrder(customerId: string, orderId: string): Promise<RecreatedOrderDraftDto> {
    let existing = await this.loadOwnedOrderOr404(customerId, orderId)

    if (isOrderOverdueForExpiry(existing)) {
      await this.expireSingleOrderSafely(existing.id)
      existing = await this.loadOwnedOrderOr404(customerId, orderId)
    }

    if (existing.status !== 'EXPIRED') {
      throw new AppError(
        409,
        'ORDER_NOT_EXPIRED',
        'Fitur Buat Ulang Nota hanya tersedia untuk pesanan berstatus Kedaluwarsa (EXPIRED).',
      )
    }

    const candidateItems: OrderItemInput[] = []
    for (const item of existing.items) {
      const accountIds = item.accounts.map((a) => a.mediaAccountId)
      if (item.itemKind === 'A_LA_CARTE' && accountIds.length > 0) {
        candidateItems.push({
          itemKind: 'A_LA_CARTE',
          contentFormat: item.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
          publicationStyle:
            item.contentFormat === 'INSTASTORY'
              ? 'SEPARATE'
              : (item.publicationStyle ?? 'SEPARATE'),
          accountIds,
        })
      } else if (item.itemKind === 'ALL_IN_BUNDLE' && item.packageId && accountIds.length > 0) {
        candidateItems.push({
          itemKind: 'ALL_IN_BUNDLE',
          packageId: item.packageId,
          publicationStyle:
            item.contentFormat === 'INSTASTORY'
              ? 'SEPARATE'
              : (item.publicationStyle ?? 'SEPARATE'),
          accountIds,
        })
      } else if (item.itemKind === 'VISIT_PACKAGE' && item.packageId) {
        candidateItems.push({
          itemKind: 'VISIT_PACKAGE',
          packageId: item.packageId,
        })
      }
    }

    if (candidateItems.length === 0) {
      throw new AppError(
        422,
        'CATALOG_ITEMS_UNAVAILABLE',
        'Komposisi pesanan lama tidak dapat dimuat ulang. Silakan pilih paket langsung di katalog.',
      )
    }

    // Single batched catalog fetch (O(1) DB roundtrips), then evaluate each original line item in-memory
    const { accountsById, packagesById } = await this.pricingService.loadCatalogMaps(candidateItems)
    const fallbackSchemes: PaymentScheme[] = (['FULL', 'DP', 'INVOICE'] as PaymentScheme[]).filter(
      (scheme) => scheme !== existing.paymentScheme,
    )
    const surviving: Array<{ itemInput: OrderItemInput; allowedSchemes: PaymentScheme[] }> = []

    for (const itemInput of candidateItems) {
      let resolvedSchemes: PaymentScheme[] | null = null
      for (const candidateScheme of [existing.paymentScheme, ...fallbackSchemes]) {
        try {
          const quote = priceOrderFromCatalog(
            [itemInput],
            candidateScheme,
            accountsById,
            packagesById,
          )
          resolvedSchemes = quote.allowedPaymentSchemes
          break
        } catch (error) {
          if (error instanceof AppError && error.code === 'PAYMENT_SCHEME_NOT_ALLOWED') {
            continue
          }
          break
        }
      }
      if (resolvedSchemes) {
        surviving.push({ itemInput, allowedSchemes: resolvedSchemes })
      }
    }

    if (surviving.length === 0) {
      throw new AppError(
        422,
        'CATALOG_ITEMS_UNAVAILABLE',
        'Paket atau akun pada pesanan lama sudah tidak tersedia di katalog aktif. Silakan pilih ulang di katalog.',
      )
    }

    const survivingInputs = surviving.map((entry) => entry.itemInput)
    const commonAllowedSchemes = surviving.reduce<PaymentScheme[]>(
      (acc, entry) => acc.filter((scheme) => entry.allowedSchemes.includes(scheme)),
      ['FULL', 'DP', 'INVOICE'],
    )
    const effectiveScheme: PaymentScheme | undefined = commonAllowedSchemes.includes(
      existing.paymentScheme,
    )
      ? existing.paymentScheme
      : commonAllowedSchemes[0]

    if (!effectiveScheme) {
      throw new AppError(
        422,
        'CATALOG_ITEMS_UNAVAILABLE',
        'Kombinasi paket pada pesanan lama tidak lagi memiliki skema pembayaran yang kompatibel. Silakan pilih ulang di katalog.',
      )
    }

    const repriced = priceOrderFromCatalog(
      survivingInputs,
      effectiveScheme,
      accountsById,
      packagesById,
    )
    const previousTotalIdr = Math.round(existing.totalAmount.toNumber())

    const draftItems: RecreatedOrderDraftDto['draft']['items'] = repriced.items.map((line, idx) => {
      const freshId = `re-${line.itemKind.toLowerCase()}-${idx + 1}-${randomInt(1000, 9999)}`
      const selectedAccountIds = line.accounts.map((a) => a.mediaAccountId)
      if (line.itemKind === 'A_LA_CARTE') {
        return {
          id: freshId,
          itemKind: 'A_LA_CARTE',
          contentFormat: line.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
          publicationStyle: line.publicationStyle ?? 'SEPARATE',
          selectedAccountIds,
        }
      }
      if (line.itemKind === 'ALL_IN_BUNDLE') {
        return {
          id: freshId,
          itemKind: 'ALL_IN_BUNDLE',
          packageId: line.packageId!,
          packageSku: line.packageSku!,
          contentFormat: line.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
          publicationStyle: line.publicationStyle ?? 'SEPARATE',
          selectedAccountIds,
        }
      }
      return {
        id: freshId,
        itemKind: 'VISIT_PACKAGE',
        packageId: line.packageId!,
        packageSku: line.packageSku!,
        selectedAccountIds,
      }
    })

    return {
      sourceOrderCode: existing.orderCode,
      priceChanged: repriced.totalIdr !== previousTotalIdr,
      previousTotalIdr,
      nextTotalIdr: repriced.totalIdr,
      droppedItemsCount: Math.max(0, candidateItems.length - survivingInputs.length),
      draft: {
        items: draftItems,
        paymentScheme: repriced.paymentScheme,
        totalPriceIdr: repriced.totalIdr,
        payNowIdr: repriced.payNowIdr,
      },
    }
  }

  private async loadOwnedOrderOr404(customerId: string, orderId: string): Promise<FullOrderRow> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: FULL_ORDER_INCLUDE,
    })
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }
    return order
  }

  private async expireOverdueOrdersForCustomer(customerId: string): Promise<void> {
    const expiryHours = this.env.ORDER_PAYMENT_EXPIRY_HOURS
    const note = `Batas waktu pembayaran ${expiryHours} jam terlewati sebelum konfirmasi pembayaran diterima. Pesanan otomatis kedaluwarsa — gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.`

    await this.prisma.$transaction(async (tx) => {
      // Single atomic UPDATE ... RETURNING prevents connection pool fan-out and guarantees zero duplicate logs under concurrent reads
      const expiredRows = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE orders
        SET status = 'EXPIRED', updated_at = NOW()
        WHERE customer_id = ${customerId}::uuid
          AND status = 'PENDING_PAYMENT'
          AND payment_scheme <> 'INVOICE'
          AND paid_amount = 0
          AND payment_expires_at IS NOT NULL
          AND payment_expires_at <= NOW()
        RETURNING id
      `
      if (expiredRows.length === 0) return

      const expiredIds = expiredRows.map((row) => row.id)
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
    })
  }

  private async expireSingleOrderSafely(orderId: string): Promise<void> {
    const expiryHours = this.env.ORDER_PAYMENT_EXPIRY_HOURS
    const note = `Batas waktu pembayaran ${expiryHours} jam terlewati sebelum konfirmasi pembayaran diterima. Pesanan otomatis kedaluwarsa — gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.`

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

  private async persistOrderWithRetry(
    customerId: string,
    input: CreateOrderInput,
    priced: PricedOrderResult,
    attempt: number,
  ): Promise<FullOrderRow> {
    const now = new Date()
    const orderCode = generateCollisionSafeOrderCode(now)
    const invoiceScheme = input.paymentScheme.scheme === 'INVOICE' ? input.paymentScheme : null
    const initialStatus: OrderStatus = invoiceScheme ? 'WAITING_INVOICE_APPROVAL' : 'PENDING_PAYMENT'
    const paymentExpiresAt = invoiceScheme
      ? null
      : new Date(now.getTime() + this.env.ORDER_PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000)

    const formatSummary = Array.from(
      new Set(priced.items.map((item) => CONTENT_FORMAT_LABELS[item.contentFormat])),
    ).join(' + ')
    const serviceDesc = `${SERVICE_TYPE_LABELS[priced.serviceType]} · ${formatSummary}`
    const initialNoteText = invoiceScheme
      ? `Pengajuan Invoice atas nama ${invoiceScheme.companyName} untuk ${priced.sourceName} — ${serviceDesc} — menunggu verifikasi admin.`
      : `Pesanan ${priced.sourceName} — ${serviceDesc} — dibuat dengan skema ${PAYMENT_SCHEME_LABELS[priced.paymentScheme]}.`

    const schedule = input.schedulePreference
    const visitLocation =
      schedule.serviceType === 'VISIT_PRODUCTION' ? schedule.meetingLocation.trim() || null : null
    const visitMapsUrl =
      schedule.serviceType === 'VISIT_PRODUCTION' ? schedule.meetingMapsUrl : null

    try {
      return await this.prisma.$transaction(async (tx) => {
        return tx.order.create({
          data: {
            orderCode,
            customerId,
            brandName: input.brandName,
            contactWhatsapp: input.contactWhatsapp,
            serviceType: priced.serviceType,
            paymentScheme: priced.paymentScheme,
            status: initialStatus,
            totalAmount: priced.totalAmount,
            paidAmount: new Prisma.Decimal(0),
            remainingAmount: priced.totalAmount,
            invoiceCompanyName: invoiceScheme ? invoiceScheme.companyName : null,
            invoicePoNumber: invoiceScheme ? invoiceScheme.poNumber.trim() || null : null,
            invoiceApprovalStatus: invoiceScheme ? 'PENDING_REVIEW' : null,
            paymentExpiresAt,
            targetPublishDate: toUtcDateOrNull(schedule.preferredDate),
            targetPublishTimeWita: schedule.preferredTimeWita,
            visitMeetingLocation: visitLocation,
            visitMeetingMapsUrl: visitMapsUrl,
            initialNotes: input.initialNotes,
            items: {
              create: priced.items.map((line, index) => ({
                packageId: line.packageId,
                itemKind: line.itemKind,
                contentFormat: line.contentFormat,
                publicationStyle: line.publicationStyle,
                labelSnapshot: line.labelSnapshot,
                sublabelSnapshot: line.sublabelSnapshot,
                bonusMirroringSnapshot: line.bonusMirroringSnapshot,
                subtotalAmount: line.subtotalAmount,
                sortOrder: index + 1,
                accounts: {
                  create: line.accounts.map((acc) => ({
                    mediaAccountId: acc.mediaAccountId,
                    accountNameSnapshot: acc.accountNameSnapshot,
                    accountHandleSnapshot: acc.accountHandleSnapshot,
                    regionLabelSnapshot: acc.regionLabelSnapshot,
                    appliedUnitPriceSnapshot: acc.appliedUnitPrice,
                  })),
                },
              })),
            },
            statusLogs: {
              create: {
                actorId: customerId,
                actorRole: 'CUSTOMER',
                previousStatus: null,
                newStatus: initialStatus,
                note: initialNoteText,
              },
            },
            conversation: {
              create: {
                status: 'OPEN',
                lastMessageAt: now,
                messages: {
                  create: {
                    senderId: null,
                    senderRole: 'SYSTEM',
                    content: initialNoteText,
                    readByCustomer: true,
                    readByAdmin: true,
                    createdAt: now,
                  },
                },
              },
            },
          },
          include: FULL_ORDER_INCLUDE,
        })
      })
    } catch (error) {
      if (isOrderCodeUniqueConflict(error) && attempt < MAX_CODE_RETRY_ATTEMPTS) {
        return this.persistOrderWithRetry(customerId, input, priced, attempt + 1)
      }
      throw error
    }
  }
}
