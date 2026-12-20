import { getWitaIsoDate } from './admin-timeseries.ts'
import type { ContentFormat, ServiceType } from './catalog.ts'
import { formatIndonesianFullDateTime, type OrderRecord, type PublicationScheduleItem } from './orders.ts'

export type AdminScheduleEntryStatus = 'NEEDS_CONFIRMATION' | 'CONFIRMED' | 'PUBLISHED'

export interface AdminScheduleConflict {
  kind: 'VISIT_TIME_CLASH' | 'ACCOUNT_SLOT_CLASH'
  label: string
  withOrderCodes: string[]
}

export interface AdminScheduleEntry {
  id: string
  orderId: string
  orderCode: string
  brandName: string
  customerName: string
  customerWhatsapp: string
  serviceType: ServiceType
  status: AdminScheduleEntryStatus
  dateIso: string | null
  timeWita: string | null
  formattedScheduleLabel: string
  accountHandles: string[]
  contentFormats: ContentFormat[]
  meetingLocation: string | null
  meetingMapsUrl: string | null
  publishedPermalink: string | null
  hasUnsettledDp: boolean
  remainingIdr: number
  totalIdr: number
  conflicts: AdminScheduleConflict[]
}

export interface AdminScheduleFilter {
  serviceType: 'ALL' | ServiceType
  status: 'ALL' | AdminScheduleEntryStatus
  accountHandle: string
  query: string
}

export interface AdminScheduleKpis {
  todayCount: number
  next7DaysCount: number
  unscheduledCount: number
  publishedCount: number
  conflictCount: number
}

export interface AdminScheduleDayGroup {
  dateIso: string
  headingLabel: string
  isToday: boolean
  isTomorrow: boolean
  entries: AdminScheduleEntry[]
}

export interface WitaCalendarDayCell {
  dateIso: string
  dayNumber: number
  inCurrentMonth: boolean
  isToday: boolean
  visitCount: number
  directCount: number
  publishedCount: number
  conflictCount: number
  totalCount: number
}

const EXCLUDED_STATUSES = new Set<OrderRecord['status']>([
  'CANCELLED',
  'EXPIRED',
  'PENDING_PAYMENT',
  'WAITING_INVOICE_APPROVAL',
])

function addDaysToIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  if (!y || !m || !d) return baseIso
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)).toISOString().slice(0, 10)
}

function resolveScheduleDateAndTime(order: OrderRecord): { dateIso: string | null; timeWita: string | null } {
  const slot =
    order.schedules.find((s) => (s.status === 'CONFIRMED' || s.status === 'PUBLISHED') && s.scheduledDate) ??
    order.schedules.find((s) => s.scheduledDate)
  if (slot?.scheduledDate) return { dateIso: slot.scheduledDate, timeWita: slot.scheduledTimeWita ?? null }
  if (order.brief?.serviceType === 'DIRECT_POST' && order.brief.preferredPublishDate) {
    return { dateIso: order.brief.preferredPublishDate, timeWita: order.brief.preferredPublishTimeWita ?? null }
  }
  if (order.brief?.serviceType === 'VISIT_PRODUCTION' && order.brief.preferredVisitDate) {
    return { dateIso: order.brief.preferredVisitDate, timeWita: order.brief.preferredVisitTimeWita ?? null }
  }
  return {
    dateIso: order.schedulePreference?.preferredDate ?? order.targetPublishDate ?? null,
    timeWita: order.schedulePreference?.preferredTimeWita ?? null,
  }
}

function resolveMeetingDetails(order: OrderRecord): { meetingLocation: string | null; meetingMapsUrl: string | null } {
  if (order.serviceType !== 'VISIT_PRODUCTION') return { meetingLocation: null, meetingMapsUrl: null }
  if (order.brief?.serviceType === 'VISIT_PRODUCTION' && order.brief.locationAddress.trim()) {
    return { meetingLocation: order.brief.locationAddress.trim(), meetingMapsUrl: order.brief.meetingMapsUrl ?? null }
  }
  if (order.schedulePreference?.serviceType === 'VISIT_PRODUCTION') {
    return {
      meetingLocation: order.schedulePreference.meetingLocation.trim() || null,
      meetingMapsUrl: order.schedulePreference.meetingMapsUrl ?? null,
    }
  }
  return { meetingLocation: order.schedules.find((s) => s.meetingLocation)?.meetingLocation ?? null, meetingMapsUrl: null }
}

function collectFormats(order: OrderRecord, slots: readonly PublicationScheduleItem[]): ContentFormat[] {
  const set = new Set<ContentFormat>()
  for (const s of slots) if (s.contentFormat) set.add(s.contentFormat)
  if (set.size === 0 && order.itemsSnapshot?.length) for (const item of order.itemsSnapshot) set.add(item.contentFormat)
  if (set.size === 0) set.add(order.serviceType === 'VISIT_PRODUCTION' ? 'VISIT_BUNDLE' : 'FEED_REELS')
  return Array.from(set)
}

export function attachScheduleConflicts(entries: readonly AdminScheduleEntry[]): AdminScheduleEntry[] {
  const active = entries.filter((e) => e.status !== 'PUBLISHED' && e.dateIso && e.timeWita)
  const visitBySlot = new Map<string, AdminScheduleEntry[]>()
  const accountBySlot = new Map<string, AdminScheduleEntry[]>()

  for (const entry of active) {
    const slotKey = `${entry.dateIso}|${entry.timeWita}`
    if (entry.serviceType === 'VISIT_PRODUCTION') {
      visitBySlot.set(slotKey, [...(visitBySlot.get(slotKey) ?? []), entry])
    } else {
      for (const handle of entry.accountHandles) {
        const key = `${handle.toLowerCase()}|${slotKey}`
        accountBySlot.set(key, [...(accountBySlot.get(key) ?? []), entry])
      }
    }
  }

  return entries.map((entry) => {
    if (entry.status === 'PUBLISHED' || !entry.dateIso || !entry.timeWita) return { ...entry, conflicts: [] }
    const conflicts: AdminScheduleConflict[] = []
    const slotKey = `${entry.dateIso}|${entry.timeWita}`

    if (entry.serviceType === 'VISIT_PRODUCTION') {
      const peers = (visitBySlot.get(slotKey) ?? []).filter((p) => p.orderId !== entry.orderId)
      if (peers.length > 0) {
        conflicts.push({
          kind: 'VISIT_TIME_CLASH',
          label: `Bentrok jadwal tim Visit (${entry.timeWita} WITA) dengan ${peers.map((p) => p.orderCode).join(', ')}`,
          withOrderCodes: peers.map((p) => p.orderCode),
        })
      }
    } else {
      const clashedHandles: string[] = []
      const peerCodes = new Set<string>()
      for (const handle of entry.accountHandles) {
        const peers = (accountBySlot.get(`${handle.toLowerCase()}|${slotKey}`) ?? []).filter((p) => p.orderId !== entry.orderId)
        if (peers.length > 0) {
          clashedHandles.push(handle)
          for (const p of peers) peerCodes.add(p.orderCode)
        }
      }
      if (clashedHandles.length > 0) {
        conflicts.push({
          kind: 'ACCOUNT_SLOT_CLASH',
          label: `Bentrok slot ${clashedHandles.slice(0, 2).join(', ')} (${entry.timeWita} WITA) dengan ${Array.from(peerCodes).join(', ')}`,
          withOrderCodes: Array.from(peerCodes),
        })
      }
    }
    return { ...entry, conflicts }
  })
}

export function buildAdminScheduleEntries(orders: readonly OrderRecord[]): AdminScheduleEntry[] {
  const rawEntries: AdminScheduleEntry[] = []
  for (const order of orders) {
    if (EXCLUDED_STATUSES.has(order.status)) continue
    const { dateIso, timeWita } = resolveScheduleDateAndTime(order)
    const { meetingLocation, meetingMapsUrl } = resolveMeetingDetails(order)
    const handles = Array.from(
      new Set(order.schedules.length > 0 ? order.schedules.map((s) => s.accountHandle) : order.accountsSnapshot.map((a) => a.handle)),
    )
    const status: AdminScheduleEntryStatus =
      order.status === 'PUBLISHED' ? 'PUBLISHED' : order.status === 'SCHEDULED' ? 'CONFIRMED' : 'NEEDS_CONFIRMATION'

    rawEntries.push({
      id: `sch-entry-${order.id}`,
      orderId: order.id,
      orderCode: order.orderCode,
      brandName: order.brandName,
      customerName: order.customerName,
      customerWhatsapp: order.customerWhatsapp,
      serviceType: order.serviceType,
      status,
      dateIso,
      timeWita,
      formattedScheduleLabel: formatIndonesianFullDateTime(dateIso, timeWita) ?? dateIso ?? 'Jadwal WITA belum ditentukan',
      accountHandles: handles,
      contentFormats: collectFormats(order, order.schedules),
      meetingLocation,
      meetingMapsUrl,
      publishedPermalink: order.schedules.find((s) => s.publishedPermalink)?.publishedPermalink ?? null,
      hasUnsettledDp: order.paymentSummary.scheme === 'DP' && order.paymentSummary.paidIdr > 0 && order.paymentSummary.remainingIdr > 0,
      remainingIdr: order.paymentSummary.remainingIdr,
      totalIdr: order.paymentSummary.totalIdr,
      conflicts: [],
    })
  }

  return attachScheduleConflicts(rawEntries).sort((a, b) => {
    const aKey = a.dateIso ? `${a.dateIso}T${a.timeWita ?? '23:59'}` : '9999-12-31T23:59'
    const bKey = b.dateIso ? `${b.dateIso}T${b.timeWita ?? '23:59'}` : '9999-12-31T23:59'
    return aKey.localeCompare(bKey)
  })
}

export function filterAdminScheduleEntries(entries: readonly AdminScheduleEntry[], filter: AdminScheduleFilter): AdminScheduleEntry[] {
  const needle = filter.query.trim().toLowerCase()
  const handleNeedle = filter.accountHandle.trim().toLowerCase()
  return entries.filter((entry) => {
    if (filter.serviceType !== 'ALL' && entry.serviceType !== filter.serviceType) return false
    if (filter.status !== 'ALL' && entry.status !== filter.status) return false
    if (handleNeedle && handleNeedle !== 'all' && !entry.accountHandles.some((h) => h.toLowerCase() === handleNeedle)) return false
    if (!needle) return true
    return [entry.orderCode, entry.brandName, entry.customerName, entry.meetingLocation ?? '', ...entry.accountHandles]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })
}

export function computeScheduleKpis(entries: readonly AdminScheduleEntry[], nowMs: number = Date.now()): AdminScheduleKpis {
  const todayWita = getWitaIsoDate(nowMs)
  const sevenDaysAhead = addDaysToIso(todayWita, 6)
  let todayCount = 0
  let next7DaysCount = 0
  let unscheduledCount = 0
  let publishedCount = 0
  let conflictCount = 0

  for (const entry of entries) {
    if (entry.conflicts.length > 0) conflictCount += 1
    if (entry.status === 'PUBLISHED') {
      publishedCount += 1
      continue
    }
    if (entry.status === 'NEEDS_CONFIRMATION') unscheduledCount += 1
    if (entry.dateIso === todayWita) todayCount += 1
    if (entry.dateIso && entry.dateIso >= todayWita && entry.dateIso <= sevenDaysAhead) next7DaysCount += 1
  }
  return { todayCount, next7DaysCount, unscheduledCount, publishedCount, conflictCount }
}

export function groupScheduleEntriesByDate(
  entries: readonly AdminScheduleEntry[],
  nowMs: number = Date.now(),
): { datedGroups: AdminScheduleDayGroup[]; undatedEntries: AdminScheduleEntry[] } {
  const todayWita = getWitaIsoDate(nowMs)
  const tomorrowWita = addDaysToIso(todayWita, 1)
  const map = new Map<string, AdminScheduleEntry[]>()
  const undatedEntries: AdminScheduleEntry[] = []

  for (const entry of entries) {
    if (!entry.dateIso) {
      undatedEntries.push(entry)
      continue
    }
    map.set(entry.dateIso, [...(map.get(entry.dateIso) ?? []), entry])
  }

  const datedGroups: AdminScheduleDayGroup[] = Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateIso, groupEntries]) => {
      const fullLabel = formatIndonesianFullDateTime(dateIso) ?? dateIso
      const isToday = dateIso === todayWita
      const isTomorrow = dateIso === tomorrowWita
      return {
        dateIso,
        headingLabel: `${isToday ? 'Hari Ini · ' : isTomorrow ? 'Besok · ' : ''}${fullLabel}`,
        isToday,
        isTomorrow,
        entries: groupEntries,
      }
    })
  return { datedGroups, undatedEntries }
}

export function buildWitaMonthCalendar(
  year: number,
  monthIndex: number,
  entries: readonly AdminScheduleEntry[],
  nowMs: number = Date.now(),
): WitaCalendarDayCell[] {
  const todayWita = getWitaIsoDate(nowMs)
  const firstDayUtc = new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0))
  const startUtc = new Date(Date.UTC(year, monthIndex, 1 - ((firstDayUtc.getUTCDay() + 6) % 7), 12, 0, 0))

  const byDate = new Map<string, AdminScheduleEntry[]>()
  for (const e of entries) if (e.dateIso) byDate.set(e.dateIso, [...(byDate.get(e.dateIso) ?? []), e])

  const cells: WitaCalendarDayCell[] = []
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(startUtc.getTime() + i * 86_400_000)
    const dateIso = cellDate.toISOString().slice(0, 10)
    const dayEntries = byDate.get(dateIso) ?? []
    let visitCount = 0
    let directCount = 0
    let publishedCount = 0
    let conflictCount = 0
    for (const item of dayEntries) {
      if (item.conflicts.length > 0) conflictCount += 1
      if (item.status === 'PUBLISHED') publishedCount += 1
      else if (item.serviceType === 'VISIT_PRODUCTION') visitCount += 1
      else directCount += 1
    }
    cells.push({
      dateIso,
      dayNumber: cellDate.getUTCDate(),
      inCurrentMonth: cellDate.getUTCMonth() === monthIndex,
      isToday: dateIso === todayWita,
      visitCount,
      directCount,
      publishedCount,
      conflictCount,
      totalCount: dayEntries.length,
    })
  }
  return cells
}
