import type { ContentFormat, OrderStatus, Prisma, PrismaClient } from '@prisma/client'
import type { AdminAnalyticsQueryInput } from '../validators/post-transaction.validator.js'

const CONTENT_FORMAT_LABELS: Record<ContentFormat, string> = {
  FEED_REELS: 'Feed / Reels',
  INSTASTORY: 'Instastory',
  VISIT_BUNDLE: 'Visit Produksi + Talent',
}

export interface AdminFormatRevenueRowDto {
  format: ContentFormat
  label: string
  orderItemsCount: number
  grossValueIdr: number
  sharePercent: number
}

export interface AdminAnalyticsSummaryDto {
  range: AdminAnalyticsQueryInput['range']
  totalOrders: number
  activeOrders: number
  confirmedRevenueIdr: number
  outstandingReceivablesIdr: number
  collectionRatePercent: number
  pendingInvoiceCount: number
  needsScheduleCount: number
  unreadCustomerMessagesCount: number
  unreadConversationsCount: number
  publishedCount: number
  expiredCount: number
  cancelledCount: number
  pipeline: {
    pendingPayment: number
    invoiceReview: number
    readyForSchedule: number
    scheduled: number
    published: number
    closed: number
  }
  revenueByFormat: AdminFormatRevenueRowDto[]
}

function getWitaStartOfDayUtc(offsetDays = 0, nowMs: number = Date.now()): Date {
  const witaDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs - offsetDays * 86_400_000))

  // Asia/Makassar (WITA) is fixed UTC+08:00 (no DST)
  return new Date(`${witaDateStr}T00:00:00.000+08:00`)
}

function resolveRangeCreatedAtFilter(range: AdminAnalyticsQueryInput['range']): Date | null {
  switch (range) {
    case 'TODAY':
      return getWitaStartOfDayUtc(0)
    case '7D':
      return getWitaStartOfDayUtc(6)
    case '30D':
      return getWitaStartOfDayUtc(29)
    case '90D':
      return getWitaStartOfDayUtc(89)
    case 'ALL':
      return null
  }
}

export class AdminAnalyticsService {
  constructor(private readonly prisma: PrismaClient) {}

  async getAnalytics(query: AdminAnalyticsQueryInput): Promise<AdminAnalyticsSummaryDto> {
    const startUtc = resolveRangeCreatedAtFilter(query.range)
    const orderWhere: Prisma.OrderWhereInput = startUtc
      ? { createdAt: { gte: startUtc } }
      : {}
    const activeOrderWhere: Prisma.OrderWhereInput = {
      ...orderWhere,
      status: { notIn: ['CANCELLED', 'EXPIRED'] },
    }

    // Pure SQL aggregations executed in PostgreSQL (zero JS row loops)
    const [statusGroups, formatGroups, unreadByConversation] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['status'],
        where: orderWhere,
        _count: { _all: true },
        _sum: {
          paidAmount: true,
          remainingAmount: true,
        },
      }),
      this.prisma.orderItem.groupBy({
        by: ['contentFormat'],
        where: { order: activeOrderWhere },
        _count: { _all: true },
        _sum: { subtotalAmount: true },
      }),
      this.prisma.message.groupBy({
        by: ['conversationId'],
        where: {
          senderRole: 'CUSTOMER',
          readByAdmin: false,
          conversation: { orderId: { not: null }, order: { is: orderWhere } },
        },
        _count: { _all: true },
      }),
    ])

    let totalOrders = 0
    let confirmedRevenueIdr = 0
    let outstandingReceivablesIdr = 0
    let pendingInvoiceCount = 0
    let needsScheduleCount = 0
    let publishedCount = 0
    let expiredCount = 0
    let cancelledCount = 0

    const pipeline = {
      pendingPayment: 0,
      invoiceReview: 0,
      readyForSchedule: 0,
      scheduled: 0,
      published: 0,
      closed: 0,
    }

    const readyStatuses = new Set<OrderStatus>([
      'BRIEF_SUBMITTED',
      'PAID',
      'DP_PAID',
      'INVOICE_APPROVED',
    ])

    for (const grp of statusGroups) {
      const count = grp._count._all
      totalOrders += count

      if (grp.status === 'CANCELLED') {
        cancelledCount += count
        pipeline.closed += count
        continue
      }
      if (grp.status === 'EXPIRED') {
        expiredCount += count
        pipeline.closed += count
        continue
      }

      confirmedRevenueIdr += Math.max(0, Math.round(grp._sum.paidAmount?.toNumber() ?? 0))
      outstandingReceivablesIdr += Math.max(0, Math.round(grp._sum.remainingAmount?.toNumber() ?? 0))

      if (grp.status === 'PENDING_PAYMENT') pipeline.pendingPayment += count
      if (grp.status === 'WAITING_INVOICE_APPROVAL') {
        pendingInvoiceCount += count
        pipeline.invoiceReview += count
      }
      if (readyStatuses.has(grp.status)) {
        needsScheduleCount += count
        pipeline.readyForSchedule += count
      }
      if (grp.status === 'SCHEDULED') pipeline.scheduled += count
      if (grp.status === 'PUBLISHED') {
        publishedCount += count
        pipeline.published += count
      }
    }

    const activeOrders = totalOrders - cancelledCount - expiredCount
    const totalBillable = confirmedRevenueIdr + outstandingReceivablesIdr
    const collectionRatePercent =
      totalBillable > 0 ? Math.round((confirmedRevenueIdr / totalBillable) * 100) : 0

    const formatMap = new Map<ContentFormat, { count: number; gross: number }>([
      ['FEED_REELS', { count: 0, gross: 0 }],
      ['INSTASTORY', { count: 0, gross: 0 }],
      ['VISIT_BUNDLE', { count: 0, gross: 0 }],
    ])

    let totalGrossAllFormats = 0
    for (const grp of formatGroups) {
      const gross = Math.max(0, Math.round(grp._sum.subtotalAmount?.toNumber() ?? 0))
      formatMap.set(grp.contentFormat, { count: grp._count._all, gross })
      totalGrossAllFormats += gross
    }

    const formats: ContentFormat[] = ['FEED_REELS', 'INSTASTORY', 'VISIT_BUNDLE']
    const revenueByFormat: AdminFormatRevenueRowDto[] = formats.map((format) => {
      const stats = formatMap.get(format) ?? { count: 0, gross: 0 }
      return {
        format,
        label: CONTENT_FORMAT_LABELS[format],
        orderItemsCount: stats.count,
        grossValueIdr: stats.gross,
        sharePercent:
          totalGrossAllFormats > 0 ? Math.round((stats.gross / totalGrossAllFormats) * 100) : 0,
      }
    })

    const unreadConversationsCount = unreadByConversation.length
    const unreadCustomerMessagesCount = unreadByConversation.reduce(
      (sum, row) => sum + row._count._all,
      0,
    )

    return {
      range: query.range,
      totalOrders,
      activeOrders,
      confirmedRevenueIdr,
      outstandingReceivablesIdr,
      collectionRatePercent,
      pendingInvoiceCount,
      needsScheduleCount,
      unreadCustomerMessagesCount,
      unreadConversationsCount,
      publishedCount,
      expiredCount,
      cancelledCount,
      pipeline,
      revenueByFormat,
    }
  }
}
