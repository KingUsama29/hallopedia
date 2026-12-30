import type { OrderChatMessage, OrderRecord } from './orders.ts'

export const PUBLISHED_CHAT_GRACE_HOURS = 72
export const PUBLISHED_CHAT_GRACE_MS = PUBLISHED_CHAT_GRACE_HOURS * 60 * 60 * 1000

export type OrderChatAccessState =
  | { kind: 'LOCKED_CLOSED'; message: string }
  | { kind: 'LOCKED_PUBLISHED_EXPIRED'; message: string }
  | { kind: 'OPEN_GRACE_PERIOD'; closesAtIso: string; remainingLabel: string }
  | { kind: 'OPEN' }

function formatGraceRemaining(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remHours = hours % 24
    return remHours > 0 ? `${days} hari ${remHours} jam tersisa` : `${days} hari tersisa`
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} jam ${minutes} menit tersisa` : `${hours} jam tersisa`
  }
  return `${minutes} menit tersisa`
}

export function resolveOrderChatAccessState(
  order: OrderRecord,
  nowMs: number = Date.now(),
): OrderChatAccessState {
  if (order.status === 'CANCELLED' || order.status === 'EXPIRED') {
    return {
      kind: 'LOCKED_CLOSED',
      message: `Percakapan dikunci karena pesanan berstatus ${order.status === 'EXPIRED' ? 'Kedaluwarsa' : 'Dibatalkan'}.`,
    }
  }
  if (order.status === 'PUBLISHED') {
    const closesMs = order.chatClosesAt
      ? Date.parse(order.chatClosesAt)
      : (() => {
          const pubLog = order.statusLogs.find((l) => l.status === 'PUBLISHED')
          const baseIso = order.publishedAt ?? pubLog?.createdAt ?? order.updatedAt
          const baseMs = Date.parse(baseIso)
          return Number.isNaN(baseMs) ? Number.NaN : baseMs + PUBLISHED_CHAT_GRACE_MS
        })()

    if (order.chatLocked || (!Number.isNaN(closesMs) && nowMs >= closesMs)) {
      return {
        kind: 'LOCKED_PUBLISHED_EXPIRED',
        message: `Percakapan ditutup otomatis karena masa tenggang ${PUBLISHED_CHAT_GRACE_HOURS} jam pascatayang telah berakhir (arsip read-only).`,
      }
    }
    if (!Number.isNaN(closesMs)) {
      return {
        kind: 'OPEN_GRACE_PERIOD',
        closesAtIso: new Date(closesMs).toISOString(),
        remainingLabel: formatGraceRemaining(closesMs - nowMs),
      }
    }
  }
  if (order.chatLocked) {
    return {
      kind: 'LOCKED_CLOSED',
      message: 'Utas percakapan pesanan ini telah ditutup.',
    }
  }
  return { kind: 'OPEN' }
}

export function appendDedupedChatMessage(
  order: OrderRecord,
  incoming: OrderChatMessage,
): OrderRecord {
  const existingIdx = order.messages.findIndex((m) => m.id === incoming.id)
  let nextMessages: OrderChatMessage[]
  if (existingIdx !== -1) {
    nextMessages = [...order.messages]
    nextMessages[existingIdx] = incoming
  } else {
    nextMessages = order.messages.map((m) => {
      if (incoming.senderRole === 'CUSTOMER' && m.senderRole === 'ADMIN' && !m.readByCustomer) {
        return { ...m, readByCustomer: true }
      }
      if (incoming.senderRole === 'ADMIN' && m.senderRole === 'CUSTOMER' && !m.readByAdmin) {
        return { ...m, readByAdmin: true }
      }
      return m
    })
    nextMessages.push(incoming)
  }

  return {
    ...order,
    messages: nextMessages,
    updatedAt: incoming.sentAt || order.updatedAt,
  }
}

export function applyChatReadReceipt(
  order: OrderRecord,
  readerRole: 'CUSTOMER' | 'ADMIN',
): OrderRecord {
  return {
    ...order,
    messages: order.messages.map((m) => {
      if (readerRole === 'ADMIN' && m.senderRole === 'CUSTOMER') {
        return { ...m, readByAdmin: true }
      }
      if (readerRole === 'CUSTOMER' && m.senderRole === 'ADMIN') {
        return { ...m, readByCustomer: true }
      }
      return m
    }),
  }
}
