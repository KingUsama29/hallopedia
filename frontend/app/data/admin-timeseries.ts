import type { AdminInquiryItem } from './assistant-widget.ts'
import { formatIdr } from './catalog.ts'
import { resolveInvoiceDueState } from './invoice-paylater.ts'
import type { OrderRecord } from './orders.ts'

export type AdminChartWindow = '7D' | '30D' | '90D' | 'ALL'
export type AdminChartSeriesMode = 'CONFIRMED' | 'COMPARE'

export interface AdminRevenueSeriesPoint {
  dateIso: string
  label: string
  confirmedIdr: number
  grossIdr: number
  ordersCount: number
}

export interface AdminSplinePoint {
  x: number
  y: number
}

export interface AdminActionQueueItem {
  id: string
  kind: 'INVOICE_REVIEW' | 'INVOICE_DUE' | 'UNREAD_CHAT' | 'PRE_INQUIRY' | 'NEEDS_SCHEDULE'
  title: string
  subtitle: string
  badgeLabel: string
  to: string
  urgency: 'HIGH' | 'MEDIUM'
}

export interface AdminKanbanColumn {
  id: 'AWAITING_PAYMENT_INVOICE' | 'READY_SCHEDULE' | 'SCHEDULED' | 'PUBLISHED'
  label: string
  dotClass: string
  orders: OrderRecord[]
}

export const ADMIN_CHART_WINDOWS: readonly { value: AdminChartWindow; label: string }[] = [
  { value: '7D', label: '7H' },
  { value: '30D', label: '30H' },
  { value: '90D', label: '90H' },
  { value: 'ALL', label: 'Semua' },
]

export function getWitaIsoDate(tsMs: number): string {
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

function formatShortDayLabel(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number)
  if (!y || !m || !d) return dateIso
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)))
}

export function getWitaGreeting(nowMs: number = Date.now()): string {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar',
  }).format(new Date(nowMs))
  const hour = Number.parseInt(hourStr, 10)
  if (hour >= 5 && hour < 11) return 'Selamat pagi'
  if (hour >= 11 && hour < 15) return 'Selamat siang'
  if (hour >= 15 && hour < 19) return 'Selamat sore'
  return 'Selamat malam'
}

export function formatWitaTodayHeader(nowMs: number = Date.now()): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  }).format(new Date(nowMs))
}

export function buildAdminRevenueSeries(
  orders: readonly OrderRecord[],
  windowKey: AdminChartWindow,
  nowMs: number = Date.now(),
): AdminRevenueSeriesPoint[] {
  const dayMs = 24 * 60 * 60 * 1000
  const bucketCount = windowKey === '7D' ? 7 : windowKey === '30D' ? 10 : 8
  const spanDays = windowKey === '7D' ? 7 : windowKey === '30D' ? 30 : windowKey === '90D' ? 90 : 30
  const activeOrders = orders.filter((o) => o.status !== 'CANCELLED' && o.status !== 'EXPIRED')

  // Determine start & end date in WITA — final bucket must ALWAYS end cleanly on endMs (never tomorrow)
  let endMs = nowMs
  let startMs = nowMs - (spanDays - 1) * dayMs
  if (windowKey === 'ALL') {
    const timestamps = activeOrders.map((o) => Date.parse(o.createdAt)).filter((t) => !Number.isNaN(t))
    if (timestamps.length > 0) {
      const minTs = Math.min(...timestamps)
      const maxTs = Math.max(...timestamps, nowMs)
      endMs = maxTs
      startMs = Math.min(minTs, endMs - (bucketCount - 1) * dayMs)
    } else {
      startMs = endMs - (bucketCount - 1) * dayMs
    }
  }

  const totalRangeMs = Math.max(dayMs * (bucketCount - 1), endMs - startMs)
  const stepMs = totalRangeMs / (bucketCount - 1)

  const buckets: { startIso: string; endIso: string; point: AdminRevenueSeriesPoint }[] = []
  for (let i = 0; i < bucketCount; i++) {
    const bucketTs = startMs + i * stepMs
    const prevTs = i === 0 ? startMs - stepMs : startMs + (i - 1) * stepMs
    const dateIso = getWitaIsoDate(bucketTs)
    const prevIso = getWitaIsoDate(prevTs)
    buckets.push({
      startIso: i === 0 ? '' : prevIso,
      endIso: dateIso,
      point: {
        dateIso,
        label: formatShortDayLabel(dateIso),
        confirmedIdr: 0,
        grossIdr: 0,
        ordersCount: 0,
      },
    })
  }

  const earliestAllowedIso = windowKey === 'ALL' ? '' : getWitaIsoDate(startMs)
  const latestAllowedIso = getWitaIsoDate(endMs)

  for (const order of activeOrders) {
    const parsedTs = Date.parse(order.createdAt)
    if (Number.isNaN(parsedTs)) continue
    const orderDate = getWitaIsoDate(parsedTs)
    if (earliestAllowedIso && orderDate < earliestAllowedIso) continue
    if (orderDate > latestAllowedIso) continue

    let targetBucket = buckets[buckets.length - 1]!
    for (const bucket of buckets) {
      if (orderDate <= bucket.endIso) {
        targetBucket = bucket
        break
      }
    }
    targetBucket.point.confirmedIdr += Math.max(0, order.paymentSummary.paidIdr)
    targetBucket.point.grossIdr += Math.max(0, order.paymentSummary.totalIdr)
    targetBucket.point.ordersCount += 1
  }

  return buckets.map((b) => b.point)
}

/**
 * Monotonic cubic Bezier SVG path builder (Fritsch-Carlson tangents).
 * Guarantees smooth curves that NEVER dip below baseline yMax when adjacent points are 0.
 */
export function buildSmoothSplinePath(
  points: readonly AdminSplinePoint[],
  yMin: number,
  yMax: number,
): string {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`

  const n = points.length
  const slopes: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1]!.x - points[i]!.x || 1
    slopes.push((points[i + 1]!.y - points[i]!.y) / dx)
  }

  const tangents: number[] = new Array(n).fill(0)
  tangents[0] = slopes[0]!
  tangents[n - 1] = slopes[n - 2]!
  for (let i = 1; i < n - 1; i++) {
    const prev = slopes[i - 1]!
    const next = slopes[i]!
    tangents[i] = prev * next <= 0 ? 0 : (prev + next) / 2
  }

  let path = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i]!
    const p1 = points[i + 1]!
    const dx = (p1.x - p0.x) / 3
    const clampY = (val: number) => Math.min(yMax, Math.max(yMin, val))
    const cp1x = p0.x + dx
    const cp1y = clampY(p0.y + tangents[i]! * dx)
    const cp2x = p1.x - dx
    const cp2y = clampY(p1.y - tangents[i + 1]! * dx)
    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
  }
  return path
}

export function buildSmoothAreaPath(
  points: readonly AdminSplinePoint[],
  yMin: number,
  yMax: number,
): string {
  if (points.length < 2) return ''
  const line = buildSmoothSplinePath(points, yMin, yMax)
  const last = points[points.length - 1]!
  const first = points[0]!
  return `${line} L ${last.x.toFixed(1)} ${yMax.toFixed(1)} L ${first.x.toFixed(1)} ${yMax.toFixed(1)} Z`
}

export function buildAdminActionQueue(
  orders: readonly OrderRecord[],
  inquiries: readonly AdminInquiryItem[],
): AdminActionQueueItem[] {
  const items: AdminActionQueueItem[] = []

  for (const order of orders) {
    if (order.status === 'CANCELLED' || order.status === 'EXPIRED') continue

    if (order.status === 'WAITING_INVOICE_APPROVAL') {
      items.push({
        id: `act-inv-${order.id}`,
        kind: 'INVOICE_REVIEW',
        title: `ACC Invoice ${order.brandName}`,
        subtitle: `${formatIdr(order.paymentSummary.totalIdr)} · ${order.orderCode}`,
        badgeLabel: 'Invoice',
        to: `/admin/orders/${order.id}`,
        urgency: 'HIGH',
      })
    }

    const invDue = resolveInvoiceDueState(order)
    if (invDue && (invDue.kind === 'OVERDUE' || invDue.kind === 'DUE_TODAY' || invDue.kind === 'DUE_TOMORROW')) {
      items.push({
        id: `act-inv-due-${order.id}`,
        kind: 'INVOICE_DUE',
        title: `${invDue.badgeLabel} · ${order.brandName}`,
        subtitle: `Sisa ${formatIdr(order.paymentSummary.remainingIdr)} · ${order.orderCode}`,
        badgeLabel: invDue.kind === 'OVERDUE' ? 'Overdue' : 'Jatuh Tempo',
        to: `/admin/orders/${order.id}`,
        urgency: invDue.kind === 'DUE_TOMORROW' ? 'MEDIUM' : 'HIGH',
      })
    }

    const unread = order.messages.filter((m) => m.senderRole === 'CUSTOMER' && !m.readByAdmin).length
    if (unread > 0) {
      items.push({
        id: `act-chat-${order.id}`,
        kind: 'UNREAD_CHAT',
        title: `Balas chat ${order.brandName}`,
        subtitle: `${unread} pesan pelanggan belum dibaca · ${order.orderCode}`,
        badgeLabel: 'Chat',
        to: `/admin/conversations?orderId=${encodeURIComponent(order.id)}`,
        urgency: 'HIGH',
      })
    }

    if (
      order.status === 'BRIEF_SUBMITTED' ||
      order.status === 'INVOICE_APPROVED' ||
      order.status === 'DP_PAID' ||
      order.status === 'PAID'
    ) {
      items.push({
        id: `act-sch-${order.id}`,
        kind: 'NEEDS_SCHEDULE',
        title: `Kunci jadwal WITA ${order.brandName}`,
        subtitle: `${order.orderCode} · ${order.serviceType === 'VISIT_PRODUCTION' ? 'Visit Produksi' : 'Publikasi Langsung'}`,
        badgeLabel: 'Jadwal',
        to: `/admin/orders/${order.id}`,
        urgency: 'MEDIUM',
      })
    }
  }

  for (const inq of inquiries) {
    if (inq.status !== 'WAITING_ADMIN') continue
    items.push({
      id: `act-inq-${inq.id}`,
      kind: 'PRE_INQUIRY',
      title: `Tanggapi tanya katalog (${inq.contact})`,
      subtitle: inq.message.slice(0, 56),
      badgeLabel: 'Katalog',
      to: '/admin/conversations?channel=PRE_INQUIRIES',
      urgency: 'HIGH',
    })
  }

  return items.sort((a, b) => (a.urgency === 'HIGH' ? 0 : 1) - (b.urgency === 'HIGH' ? 0 : 1)).slice(0, 6)
}

export function groupOrdersForKanbanBoard(orders: readonly OrderRecord[]): AdminKanbanColumn[] {
  const columns: AdminKanbanColumn[] = [
    { id: 'AWAITING_PAYMENT_INVOICE', label: 'Bayar & Review Invoice', dotClass: 'bg-amber-500', orders: [] },
    { id: 'READY_SCHEDULE', label: 'Siap Jadwal WITA', dotClass: 'bg-[#ed3541]', orders: [] },
    { id: 'SCHEDULED', label: 'Terjadwal WITA', dotClass: 'bg-neutral-500', orders: [] },
    { id: 'PUBLISHED', label: 'Sudah Tayang', dotClass: 'bg-emerald-600', orders: [] },
  ]

  for (const order of orders) {
    if (order.status === 'PENDING_PAYMENT' || order.status === 'WAITING_INVOICE_APPROVAL') {
      columns[0]!.orders.push(order)
    } else if (
      order.status === 'BRIEF_SUBMITTED' ||
      order.status === 'INVOICE_APPROVED' ||
      order.status === 'DP_PAID' ||
      order.status === 'PAID'
    ) {
      columns[1]!.orders.push(order)
    } else if (order.status === 'SCHEDULED') {
      columns[2]!.orders.push(order)
    } else if (order.status === 'PUBLISHED') {
      columns[3]!.orders.push(order)
    }
  }
  return columns
}

