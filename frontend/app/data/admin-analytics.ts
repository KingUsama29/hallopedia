import {
  CONTENT_FORMAT_LABELS,
  type ContentFormat,
  type PaymentScheme,
} from './catalog.ts'
import type { OrderChatMessage, OrderRecord } from './orders.ts'

export { buildPreviewSeedOrders, buildWhatsappDirectUrl, getAdminStatusBadgeClass } from './admin-seed.ts'

export type AdminDateRangePreset = 'TODAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'ALL' | 'CUSTOM'

export interface AdminDateFilter {
  preset: AdminDateRangePreset
  fromDate: string
  toDate: string
}

export type AdminOrderQueueTab =
  | 'ALL'
  | 'ACTION_NEEDED'
  | 'PENDING_PAYMENT'
  | 'INVOICE_REVIEW'
  | 'NEEDS_SCHEDULE'
  | 'SCHEDULED'
  | 'PUBLISHED'
  | 'CLOSED'

export type AdminOrderSort = 'NEWEST' | 'HIGHEST_REMAINING' | 'UNREAD_FIRST'

export interface AdminOrderFilter {
  tab: AdminOrderQueueTab
  scheme: 'ALL' | PaymentScheme
  query: string
  sortBy?: AdminOrderSort
}

export interface AdminFormatRevenueRow {
  format: ContentFormat
  label: string
  orderItemsCount: number
  grossValueIdr: number
  sharePercent: number
}

export interface AdminPipelineCounts {
  pendingPayment: number
  invoiceReview: number
  readyForSchedule: number
  scheduled: number
  published: number
  closed: number
}

export interface AdminAnalyticsSummary {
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
  pipeline: AdminPipelineCounts
  revenueByFormat: AdminFormatRevenueRow[]
}

export interface AdminConversationThread {
  orderId: string
  orderCode: string
  brandName: string
  customerName: string
  customerWhatsapp: string
  sourceName: string
  status: OrderRecord['status']
  serviceType: OrderRecord['serviceType']
  unreadByAdminCount: number
  totalMessagesCount: number
  lastMessage: OrderChatMessage | null
  lastActivityIso: string
}

export const ADMIN_DATE_PRESETS: readonly { value: AdminDateRangePreset; label: string }[] = [
  { value: 'TODAY', label: 'Hari Ini' },
  { value: 'LAST_7_DAYS', label: '7 Hari' },
  { value: 'LAST_30_DAYS', label: '30 Hari' },
  { value: 'ALL', label: 'Semua Periode' },
  { value: 'CUSTOM', label: 'Rentang Tanggal' },
]

export const ADMIN_ORDER_QUEUE_TABS: readonly { value: AdminOrderQueueTab; label: string }[] = [
  { value: 'ALL', label: 'SEMUA' },
  { value: 'ACTION_NEEDED', label: 'PERLU TINDAKAN' },
  { value: 'PENDING_PAYMENT', label: 'MENUNGGU BAYAR' },
  { value: 'INVOICE_REVIEW', label: 'REVIEW INVOICE' },
  { value: 'NEEDS_SCHEDULE', label: 'SIAP JADWAL' },
  { value: 'SCHEDULED', label: 'TERJADWAL' },
  { value: 'PUBLISHED', label: 'SUDAH TAYANG' },
  { value: 'CLOSED', label: 'BATAL / HANGUS' },
]

export function countOrderUnreadByAdmin(order: Pick<OrderRecord, 'messages'>): number {
  return order.messages.filter((m) => m.senderRole === 'CUSTOMER' && !m.readByAdmin).length
}

function getWitaIsoDateString(tsMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Makassar',
  }).formatToParts(new Date(tsMs))
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const m = parts.find((p) => p.type === 'month')?.value ?? '01'
  const d = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${d}`
}

export function filterOrdersByDateRange(
  orders: readonly OrderRecord[],
  filter: AdminDateFilter,
  nowMs: number = Date.now(),
): OrderRecord[] {
  if (filter.preset === 'ALL') return [...orders]
  const todayWita = getWitaIsoDateString(nowMs)

  if (filter.preset === 'TODAY') {
    return orders.filter((order) => {
      const ts = Date.parse(order.createdAt)
      return !Number.isNaN(ts) && getWitaIsoDateString(ts) === todayWita
    })
  }

  if (filter.preset === 'LAST_7_DAYS' || filter.preset === 'LAST_30_DAYS') {
    const days = filter.preset === 'LAST_7_DAYS' ? 7 : 30
    const cutoffWita = getWitaIsoDateString(nowMs - (days - 1) * 24 * 60 * 60 * 1000)
    return orders.filter((order) => {
      const ts = Date.parse(order.createdAt)
      if (Number.isNaN(ts)) return false
      const orderDate = getWitaIsoDateString(ts)
      return orderDate >= cutoffWita && orderDate <= todayWita
    })
  }

  const from = filter.fromDate.trim()
  const to = filter.toDate.trim()
  return orders.filter((order) => {
    const ts = Date.parse(order.createdAt)
    if (Number.isNaN(ts)) return false
    const orderDate = getWitaIsoDateString(ts)
    if (from && orderDate < from) return false
    if (to && orderDate > to) return false
    return true
  })
}

export function matchesAdminOrderTab(order: OrderRecord, tab: AdminOrderQueueTab): boolean {
  if (tab === 'ALL') return true
  if (tab === 'CLOSED') return order.status === 'CANCELLED' || order.status === 'EXPIRED'
  if (tab === 'PENDING_PAYMENT') return order.status === 'PENDING_PAYMENT'
  if (tab === 'SCHEDULED') return order.status === 'SCHEDULED'
  if (tab === 'PUBLISHED') return order.status === 'PUBLISHED'
  if (tab === 'INVOICE_REVIEW') {
    return (
      order.status === 'WAITING_INVOICE_APPROVAL' ||
      (order.paymentSummary.scheme === 'INVOICE' &&
        order.paymentSummary.approvalStatus === 'PENDING_REVIEW' &&
        order.status !== 'CANCELLED' &&
        order.status !== 'EXPIRED')
    )
  }
  if (tab === 'NEEDS_SCHEDULE') {
    return (
      order.status === 'BRIEF_SUBMITTED' ||
      order.status === 'PAID' ||
      order.status === 'DP_PAID' ||
      order.status === 'INVOICE_APPROVED'
    )
  }
  return (
    matchesAdminOrderTab(order, 'INVOICE_REVIEW') ||
    matchesAdminOrderTab(order, 'NEEDS_SCHEDULE') ||
    countOrderUnreadByAdmin(order) > 0
  )
}

export function filterAdminOrders(
  orders: readonly OrderRecord[],
  filter: AdminOrderFilter,
): OrderRecord[] {
  const needle = filter.query.trim().toLowerCase()
  const sortBy: AdminOrderSort = filter.sortBy ?? 'NEWEST'

  return orders
    .filter((order) => {
      if (!matchesAdminOrderTab(order, filter.tab)) return false
      if (filter.scheme !== 'ALL' && order.paymentSummary.scheme !== filter.scheme) return false
      if (!needle) return true
      const haystack = [
        order.orderCode,
        order.brandName,
        order.customerName,
        order.customerEmail,
        order.sourceName,
        ...order.accountsSnapshot.map((a) => `${a.name} ${a.handle}`),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
    .sort((a, b) => {
      if (sortBy === 'HIGHEST_REMAINING') {
        const diff = b.paymentSummary.remainingIdr - a.paymentSummary.remainingIdr
        if (diff !== 0) return diff
      } else if (sortBy === 'UNREAD_FIRST') {
        const diff = countOrderUnreadByAdmin(b) - countOrderUnreadByAdmin(a)
        if (diff !== 0) return diff
      }
      return Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt)
    })
}

export function computeAdminAnalytics(orders: readonly OrderRecord[]): AdminAnalyticsSummary {
  let confirmedRevenueIdr = 0
  let outstandingReceivablesIdr = 0
  let pendingInvoiceCount = 0
  let needsScheduleCount = 0
  let unreadCustomerMessagesCount = 0
  let unreadConversationsCount = 0
  let publishedCount = 0
  let expiredCount = 0
  let cancelledCount = 0

  const pipeline: AdminPipelineCounts = {
    pendingPayment: 0,
    invoiceReview: 0,
    readyForSchedule: 0,
    scheduled: 0,
    published: 0,
    closed: 0,
  }

  const formatTotals: Record<ContentFormat, { count: number; gross: number }> = {
    FEED_REELS: { count: 0, gross: 0 },
    INSTASTORY: { count: 0, gross: 0 },
    VISIT_BUNDLE: { count: 0, gross: 0 },
  }

  for (const order of orders) {
    const unread = countOrderUnreadByAdmin(order)
    unreadCustomerMessagesCount += unread
    if (unread > 0) unreadConversationsCount += 1

    if (order.status === 'CANCELLED') {
      cancelledCount += 1
      pipeline.closed += 1
      continue
    }
    if (order.status === 'EXPIRED') {
      expiredCount += 1
      pipeline.closed += 1
      continue
    }

    confirmedRevenueIdr += Math.max(0, order.paymentSummary.paidIdr)
    outstandingReceivablesIdr += Math.max(0, order.paymentSummary.remainingIdr)

    if (order.status === 'PENDING_PAYMENT') pipeline.pendingPayment += 1
    if (matchesAdminOrderTab(order, 'INVOICE_REVIEW')) {
      pendingInvoiceCount += 1
      pipeline.invoiceReview += 1
    }
    if (matchesAdminOrderTab(order, 'NEEDS_SCHEDULE')) {
      needsScheduleCount += 1
      pipeline.readyForSchedule += 1
    }
    if (order.status === 'SCHEDULED') pipeline.scheduled += 1
    if (order.status === 'PUBLISHED') {
      publishedCount += 1
      pipeline.published += 1
    }

    if (order.itemsSnapshot && order.itemsSnapshot.length > 0) {
      for (const item of order.itemsSnapshot) {
        formatTotals[item.contentFormat].count += 1
        formatTotals[item.contentFormat].gross += Math.max(0, item.subtotalIdr)
      }
    } else {
      const fmt: ContentFormat = order.serviceType === 'VISIT_PRODUCTION' ? 'VISIT_BUNDLE' : 'FEED_REELS'
      formatTotals[fmt].count += 1
      formatTotals[fmt].gross += Math.max(0, order.paymentSummary.totalIdr)
    }
  }

  const totalBillable = confirmedRevenueIdr + outstandingReceivablesIdr
  const collectionRatePercent =
    totalBillable > 0 ? Math.round((confirmedRevenueIdr / totalBillable) * 100) : 0

  const totalGrossAllFormats =
    formatTotals.FEED_REELS.gross + formatTotals.INSTASTORY.gross + formatTotals.VISIT_BUNDLE.gross
  const formats: ContentFormat[] = ['FEED_REELS', 'INSTASTORY', 'VISIT_BUNDLE']
  const revenueByFormat: AdminFormatRevenueRow[] = formats.map((format) => ({
    format,
    label: CONTENT_FORMAT_LABELS[format],
    orderItemsCount: formatTotals[format].count,
    grossValueIdr: formatTotals[format].gross,
    sharePercent:
      totalGrossAllFormats > 0
        ? Math.round((formatTotals[format].gross / totalGrossAllFormats) * 100)
        : 0,
  }))

  return {
    totalOrders: orders.length,
    activeOrders: orders.length - cancelledCount - expiredCount,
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

export function buildAdminConversationThreads(orders: readonly OrderRecord[]): AdminConversationThread[] {
  return orders
    .map((order) => {
      const lastMessage = order.messages[order.messages.length - 1] ?? null
      return {
        orderId: order.id,
        orderCode: order.orderCode,
        brandName: order.brandName,
        customerName: order.customerName,
        customerWhatsapp: order.customerWhatsapp,
        sourceName: order.sourceName,
        status: order.status,
        serviceType: order.serviceType,
        unreadByAdminCount: countOrderUnreadByAdmin(order),
        totalMessagesCount: order.messages.length,
        lastMessage,
        lastActivityIso: lastMessage?.sentAt ?? order.updatedAt ?? order.createdAt,
      }
    })
    .sort((a, b) => {
      if (b.unreadByAdminCount !== a.unreadByAdminCount) {
        return b.unreadByAdminCount - a.unreadByAdminCount
      }
      return Date.parse(b.lastActivityIso) - Date.parse(a.lastActivityIso)
    })
}
