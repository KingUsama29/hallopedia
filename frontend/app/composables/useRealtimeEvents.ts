import { hasSessionHintCookie } from '~/composables/useApiClient'
import type { AdminInquiryItem } from '~/data/assistant-widget'
import type { OrderChatMessage } from '~/data/orders'

export interface RealtimeChatMessagePayload {
  conversationId: string
  orderId: string
  orderCode: string
  message: OrderChatMessage
}

export interface RealtimeChatReadPayload {
  conversationId: string
  orderId: string
  readerRole: 'CUSTOMER' | 'ADMIN'
  readAt: string
}

export interface RealtimeInquiryPayload {
  inquiry: AdminInquiryItem
}

export interface RealtimeEventHandlers {
  onChatMessage?: (payload: RealtimeChatMessagePayload) => void
  onChatRead?: (payload: RealtimeChatReadPayload) => void
  onInquiryCreated?: (payload: RealtimeInquiryPayload) => void
  onInquiryResolved?: (payload: RealtimeInquiryPayload) => void
}

const MAX_RECONNECT_ATTEMPTS = 5
const BASE_RECONNECT_DELAY_MS = 3_000

let activeEventSource: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let reconnectAttempts = 0
let recoveryInFlight = false
const listeners = new Set<RealtimeEventHandlers>()

function parseJsonSafe<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

export function disconnectRealtimeEvents(): void {
  clearReconnectTimer()
  reconnectAttempts = 0
  if (activeEventSource) {
    activeEventSource.close()
    activeEventSource = null
  }
}

async function tryRefreshSessionCookie(): Promise<'OK' | 'UNAUTHENTICATED' | 'NETWORK_ERROR'> {
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: '{}',
    })
    if (res.ok) return 'OK'
    if (res.status === 401 || res.status === 403) return 'UNAUTHENTICATED'
    return 'NETWORK_ERROR'
  } catch {
    return 'NETWORK_ERROR'
  }
}

function scheduleReconnect(): void {
  if (listeners.size === 0 || !hasSessionHintCookie()) {
    disconnectRealtimeEvents()
    return
  }
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS || recoveryInFlight) {
    return
  }

  recoveryInFlight = true
  const delayMs = Math.min(30_000, BASE_RECONNECT_DELAY_MS * 2 ** reconnectAttempts)
  reconnectAttempts += 1

  clearReconnectTimer()
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null
    try {
      if (listeners.size === 0 || !hasSessionHintCookie()) return
      const refreshStatus = await tryRefreshSessionCookie()
      if (refreshStatus === 'UNAUTHENTICATED') {
        disconnectRealtimeEvents()
        return
      }
      connectRealtimeEvents()
    } finally {
      recoveryInFlight = false
    }
  }, delayMs)
}

export function connectRealtimeEvents(): void {
  if (!import.meta.client) return
  if (typeof EventSource === 'undefined') return
  if (!hasSessionHintCookie()) {
    disconnectRealtimeEvents()
    return
  }
  if (activeEventSource && activeEventSource.readyState !== EventSource.CLOSED) {
    return
  }

  const source = new EventSource('/api/events', { withCredentials: true })

  source.addEventListener('connected', () => {
    reconnectAttempts = 0
  })

  source.addEventListener('chat.message', (event) => {
    const payload = parseJsonSafe<RealtimeChatMessagePayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onChatMessage?.(payload)
    }
  })

  source.addEventListener('chat.read', (event) => {
    const payload = parseJsonSafe<RealtimeChatReadPayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onChatRead?.(payload)
    }
  })

  source.addEventListener('inquiry.created', (event) => {
    const payload = parseJsonSafe<RealtimeInquiryPayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onInquiryCreated?.(payload)
    }
  })

  source.addEventListener('inquiry.resolved', (event) => {
    const payload = parseJsonSafe<RealtimeInquiryPayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onInquiryResolved?.(payload)
    }
  })

  source.onerror = () => {
    // Close immediately to prevent native EventSource 401 retry storms; handle refresh + backoff cleanly
    source.close()
    if (activeEventSource === source) {
      activeEventSource = null
    }
    scheduleReconnect()
  }

  activeEventSource = source
}

export function useRealtimeEvents() {
  function subscribeRealtimeEvents(handlers: RealtimeEventHandlers): () => void {
    if (!import.meta.client) return () => {}
    listeners.add(handlers)
    connectRealtimeEvents()

    return () => {
      listeners.delete(handlers)
      if (listeners.size === 0) {
        disconnectRealtimeEvents()
      }
    }
  }

  return {
    connectRealtimeEvents,
    disconnectRealtimeEvents,
    subscribeRealtimeEvents,
  }
}
