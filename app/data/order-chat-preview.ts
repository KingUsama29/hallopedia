import { sanitizeInstagramPermalink } from './catalog.ts'
import {
  formatIndonesianFullDateTime,
  getLocalTodayIsoDate,
  sanitizeGoogleDriveOrHttpsUrl,
  type OrderRecord,
  type OrderSchedulePreference,
  type PublicationScheduleItem,
} from './order-types.ts'
import { buildPlannedSchedules } from './order-workspace.ts'

export type ChatMessageSegment =
  | { kind: 'text'; value: string }
  | { kind: 'link'; url: string; displayText: string; isGoogleDrive: boolean }

export interface GoogleDriveLinkAttachment {
  url: string
  previewUrl: string | null
  kind: 'FILE' | 'FOLDER' | 'DOCS'
  actionLabel: string
}

const CHAT_URL_PATTERN = /https?:\/\/[^\s<>"']+/gi
const TRAILING_URL_PUNCTUATION = /[.,;:!?)\]\}'"]+$/
const DRIVE_FILE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,120}$/

export function isGoogleDriveHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === 'drive.google.com' || lower === 'docs.google.com'
}

export function extractDrivePreviewUrl(rawUrl: string): string | null {
  const safeUrl = sanitizeGoogleDriveOrHttpsUrl(rawUrl)
  if (!safeUrl) return null
  const parsed = new URL(safeUrl)
  if (parsed.hostname.toLowerCase() !== 'drive.google.com') return null

  const fileMatch = parsed.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{10,120})(?:\/|$)/)
  if (fileMatch?.[1]) {
    return `https://drive.google.com/file/d/${fileMatch[1]}/preview`
  }

  if (parsed.pathname === '/open' || parsed.pathname === '/uc') {
    const queryId = parsed.searchParams.get('id')?.trim() ?? ''
    if (DRIVE_FILE_ID_PATTERN.test(queryId)) {
      return `https://drive.google.com/file/d/${queryId}/preview`
    }
  }
  return null
}

function pushTextSegment(segments: ChatMessageSegment[], value: string) {
  if (!value) return
  const prev = segments[segments.length - 1]
  if (prev && prev.kind === 'text') {
    prev.value += value
    return
  }
  segments.push({ kind: 'text', value })
}

export function parseChatMessageSegments(rawText: string): ChatMessageSegment[] {
  if (!rawText) return []
  const segments: ChatMessageSegment[] = []
  let lastIndex = 0
  CHAT_URL_PATTERN.lastIndex = 0

  let match: RegExpExecArray | null
  while ((match = CHAT_URL_PATTERN.exec(rawText)) !== null) {
    const start = match.index
    const matchedToken = match[0]
    if (start > lastIndex) {
      pushTextSegment(segments, rawText.slice(lastIndex, start))
    }

    const strippedTrailing = matchedToken.match(TRAILING_URL_PUNCTUATION)?.[0] ?? ''
    const cleanToken = strippedTrailing
      ? matchedToken.slice(0, matchedToken.length - strippedTrailing.length)
      : matchedToken
    const safeUrl = sanitizeGoogleDriveOrHttpsUrl(cleanToken)

    if (safeUrl) {
      const parsed = new URL(safeUrl)
      segments.push({
        kind: 'link',
        url: safeUrl,
        displayText: cleanToken,
        isGoogleDrive: isGoogleDriveHostname(parsed.hostname),
      })
      pushTextSegment(segments, strippedTrailing)
    } else {
      pushTextSegment(segments, matchedToken)
    }
    lastIndex = start + matchedToken.length
  }

  if (lastIndex < rawText.length) {
    pushTextSegment(segments, rawText.slice(lastIndex))
  }
  return segments
}

export function extractGoogleDriveLinks(rawText: string): GoogleDriveLinkAttachment[] {
  const attachments: GoogleDriveLinkAttachment[] = []
  const seenUrls = new Set<string>()

  for (const seg of parseChatMessageSegments(rawText)) {
    if (seg.kind !== 'link' || !seg.isGoogleDrive || seenUrls.has(seg.url)) continue
    seenUrls.add(seg.url)
    const previewUrl = extractDrivePreviewUrl(seg.url)
    const parsed = new URL(seg.url)
    if (previewUrl) {
      attachments.push({
        url: seg.url,
        previewUrl,
        kind: 'FILE',
        actionLabel: 'TINJAU DI GOOGLE DRIVE ↗',
      })
    } else if (parsed.pathname.includes('/folders/')) {
      attachments.push({
        url: seg.url,
        previewUrl: null,
        kind: 'FOLDER',
        actionLabel: 'BUKA FOLDER DRIVE ↗',
      })
    } else {
      attachments.push({
        url: seg.url,
        previewUrl: null,
        kind: 'DOCS',
        actionLabel: 'BUKA TAUTAN GOOGLE DRIVE ↗',
      })
    }
  }
  return attachments
}

export function buildSampleAdminDriveReply(
  orderCode: string,
  serviceType: OrderRecord['serviceType'],
): string {
  const workLabel = serviceType === 'VISIT_PRODUCTION' ? 'video hasil liputan & editing' : 'draf materi tayang'
  return `Halo Kak, berikut ${workLabel} untuk pesanan ${orderCode}: https://drive.google.com/file/d/1HallopediaHasilProduksi2026/view?usp=sharing — silakan ditinjau dan kabari kami bila sudah sesuai (ACC) atau ada bagian yang ingin direvisi.`
}

function addOneDayIso(baseIso: string): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  if (!y || !m || !d) return baseIso
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

export type AdminPreviewAction =
  | { type: 'MARK_CUSTOMER_MESSAGES_READ' }
  | { type: 'REPLY_CHAT'; text?: string }
  | { type: 'CONFIRM_SCHEDULE'; date?: string; timeWita?: string }
  | { type: 'MARK_PUBLISHED'; instagramUrl: string }

export function appendCustomerChatMessage(
  order: OrderRecord,
  rawText: string,
): { ok: true; order: OrderRecord } | { ok: false; error: string } {
  const text = rawText.trim()
  if (!text) return { ok: false, error: 'Tulis pesan terlebih dahulu sebelum mengirim.' }
  if (text.length > 1000) return { ok: false, error: 'Panjang pesan maksimal 1.000 karakter.' }

  const nowIso = new Date().toISOString()
  return {
    ok: true,
    order: {
      ...order,
      updatedAt: nowIso,
      messages: [
        ...order.messages,
        {
          id: `msg-cust-${Date.now()}`,
          senderRole: 'CUSTOMER',
          senderName: order.brandName || order.customerName,
          text,
          sentAt: nowIso,
          readByCustomer: true,
          readByAdmin: false,
        },
      ],
    },
  }
}

export function markAdminMessagesRead(order: OrderRecord): OrderRecord {
  const hasUnread = order.messages.some((m) => m.senderRole === 'ADMIN' && !m.readByCustomer)
  if (!hasUnread) return order
  return {
    ...order,
    messages: order.messages.map((m) =>
      m.senderRole === 'ADMIN' && !m.readByCustomer ? { ...m, readByCustomer: true } : m,
    ),
  }
}

function withCustomerMessagesReadByAdmin(messages: readonly OrderRecord['messages'][number][]) {
  return messages.map((m) =>
    m.senderRole === 'CUSTOMER' && !m.readByAdmin ? { ...m, readByAdmin: true } : m,
  )
}

export function applyPreviewAdminAction(
  order: OrderRecord,
  action: AdminPreviewAction,
): { ok: true; order: OrderRecord } | { ok: false; error: string } {
  if (order.status === 'CANCELLED' || order.status === 'EXPIRED') {
    return {
      ok: false,
      error: 'Pesanan yang sudah dibatalkan atau kedaluwarsa tidak dapat diperbarui atau dijadwalkan ulang.',
    }
  }
  const nowIso = new Date().toISOString()
  const syncedMessages = withCustomerMessagesReadByAdmin(order.messages)

  if (action.type === 'MARK_CUSTOMER_MESSAGES_READ') {
    return {
      ok: true,
      order: {
        ...order,
        updatedAt: nowIso,
        messages: syncedMessages,
      },
    }
  }

  if (action.type === 'REPLY_CHAT') {
    const scheduleHint = formatIndonesianFullDateTime(
      order.schedulePreference?.preferredDate ?? order.targetPublishDate,
      order.schedulePreference?.preferredTimeWita ?? null,
    )
    const fallbackReply =
      order.serviceType === 'VISIT_PRODUCTION'
        ? `Halo ${order.brandName}, tim produksi kami sudah meninjau brief Visit${scheduleHint ? ` untuk jadwal ${scheduleHint}` : ''}. Kami akan segera menghubungi PIC sebelum tim berangkat ke lokasi.`
        : `Halo ${order.brandName}, materi & brief untuk ${order.orderCode} sudah kami terima${scheduleHint ? ` (target ${scheduleHint})` : ''}. Admin siap memproses antrean publikasi.`
    const text = action.text?.trim() || fallbackReply
    return {
      ok: true,
      order: {
        ...order,
        updatedAt: nowIso,
        messages: [
          ...syncedMessages,
          {
            id: `msg-adm-${Date.now()}`,
            senderRole: 'ADMIN',
            senderName: 'Admin Operasional Hallopedia',
            text,
            sentAt: nowIso,
            readByCustomer: false,
            readByAdmin: true,
          },
        ],
      },
    }
  }

  if (order.status === 'PENDING_PAYMENT' || order.status === 'WAITING_INVOICE_APPROVAL') {
    return {
      ok: false,
      error:
        order.status === 'WAITING_INVOICE_APPROVAL'
          ? 'Setujui pengajuan Invoice terlebih dahulu sebelum menetapkan jadwal atau menandai tayang.'
          : 'Jadwal & status tayang baru dapat dikunci setelah pembayaran DP/Penuh pelanggan terkonfirmasi.',
    }
  }

  const visitLocation =
    order.schedulePreference?.serviceType === 'VISIT_PRODUCTION'
      ? order.schedulePreference.meetingLocation
      : order.brief?.serviceType === 'VISIT_PRODUCTION'
        ? order.brief.locationAddress
        : ''
  const visitMapsUrl =
    order.schedulePreference?.serviceType === 'VISIT_PRODUCTION'
      ? order.schedulePreference.meetingMapsUrl
      : order.brief?.serviceType === 'VISIT_PRODUCTION'
        ? (order.brief.meetingMapsUrl ?? null)
        : null

  if (action.type === 'CONFIRM_SCHEDULE') {
    const fallbackFutureDate = addOneDayIso(getLocalTodayIsoDate())
    const date = (
      action.date ??
      order.schedulePreference?.preferredDate ??
      order.targetPublishDate ??
      fallbackFutureDate
    ).trim() || fallbackFutureDate
    const time = (action.timeWita ?? order.schedulePreference?.preferredTimeWita ?? '19:00').trim()
    const formatted = formatIndonesianFullDateTime(date, time) ?? 'Sesuai kesepakatan Admin'
    const baseSchedules = order.schedules.length
      ? order.schedules
      : buildPlannedSchedules(order, date, time, visitLocation || null)
    const confirmedSchedules: PublicationScheduleItem[] = baseSchedules.map((s) => ({
      ...s,
      scheduledAtLabel: formatted,
      scheduledDate: date,
      scheduledTimeWita: time,
      meetingLocation: visitLocation || s.meetingLocation || null,
      status: s.status === 'PUBLISHED' ? 'PUBLISHED' : 'CONFIRMED',
    }))
    const nextSchedulePreference: OrderSchedulePreference =
      order.serviceType === 'VISIT_PRODUCTION'
        ? {
            serviceType: 'VISIT_PRODUCTION',
            preferredDate: date,
            preferredTimeWita: time,
            meetingLocation: visitLocation,
            meetingMapsUrl: visitMapsUrl,
          }
        : {
            serviceType: 'DIRECT_POST',
            preferredDate: date,
            preferredTimeWita: time,
          }
    const note =
      order.serviceType === 'VISIT_PRODUCTION'
        ? `Jadwal kunjungan tim produksi dikonfirmasi resmi: ${formatted}.`
        : `Slot publikasi di ${order.accountsSnapshot.length} akun dikonfirmasi: ${formatted}.`
    return {
      ok: true,
      order: {
        ...order,
        status: 'SCHEDULED',
        schedulePreference: nextSchedulePreference,
        targetPublishDate: date,
        schedules: confirmedSchedules,
        updatedAt: nowIso,
        statusLogs: [{ id: `log-sch-${Date.now()}`, status: 'SCHEDULED', note, createdAt: nowIso }, ...order.statusLogs],
        messages: [
          ...syncedMessages,
          {
            id: `msg-adm-sch-${Date.now()}`,
            senderRole: 'ADMIN',
            senderName: 'Admin Operasional Hallopedia',
            text: note,
            sentAt: nowIso,
            readByCustomer: false,
            readByAdmin: true,
          },
        ],
      },
    }
  }

  const safeIgUrl = sanitizeInstagramPermalink(action.instagramUrl)
  if (!safeIgUrl) {
    return {
      ok: false,
      error: 'Tautan bukti tayang harus berupa link resmi https://www.instagram.com/...',
    }
  }
  const baseSchedules = order.schedules.length
    ? order.schedules
    : buildPlannedSchedules(
        order,
        order.schedulePreference?.preferredDate ?? order.targetPublishDate,
        order.schedulePreference?.preferredTimeWita ?? null,
        visitLocation || null,
      )
  const publishedSchedules: PublicationScheduleItem[] = baseSchedules.map((s) => ({
    ...s,
    status: 'PUBLISHED',
    publishedPermalink: safeIgUrl,
  }))
  const note = `Konten kampanye ${order.orderCode} sudah tayang di jaringan Hallopedia (${safeIgUrl}).`
  return {
    ok: true,
    order: {
      ...order,
      status: 'PUBLISHED',
      schedules: publishedSchedules,
      updatedAt: nowIso,
      statusLogs: [{ id: `log-pub-${Date.now()}`, status: 'PUBLISHED', note, createdAt: nowIso }, ...order.statusLogs],
      messages: [
        ...syncedMessages,
        {
          id: `msg-adm-pub-${Date.now()}`,
          senderRole: 'ADMIN',
          senderName: 'Admin Operasional Hallopedia',
          text: `${note} Terima kasih telah beriklan bersama Hallopedia.`,
          sentAt: nowIso,
          readByCustomer: false,
          readByAdmin: true,
        },
      ],
    },
  }
}

