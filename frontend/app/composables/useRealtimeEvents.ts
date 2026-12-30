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

export interface RealtimeInquiryMessagePayload {
  inquiry: AdminInquiryItem
  message: OrderChatMessage
}

export interface RealtimeInquiryReadPayload {
  inquiryId: string
  conversationId: string
  readerRole: 'CUSTOMER' | 'ADMIN'
  readAt: string
}

export interface RealtimeChatTypingPayload {
  channel: 'ORDER' | 'INQUIRY'
  conversationId: string
  orderId?: string
  inquiryId?: string
  senderRole: 'CUSTOMER' | 'ADMIN'
  senderName: string
  isTyping: boolean
  sentAt: string
}

export interface RealtimeEventHandlers {
  onChatMessage?: (payload: RealtimeChatMessagePayload) => void
  onChatRead?: (payload: RealtimeChatReadPayload) => void
  onChatTyping?: (payload: RealtimeChatTypingPayload) => void
  onInquiryCreated?: (payload: RealtimeInquiryPayload) => void
  onInquiryMessage?: (payload: RealtimeInquiryMessagePayload) => void
  onInquiryRead?: (payload: RealtimeInquiryReadPayload) => void
  onInquiryResolved?: (payload: RealtimeInquiryPayload) => void
}

const MAX_RECONNECT_ATTEMPTS = 5
const BASE_RECONNECT_DELAY_MS = 3_000

let activeEventSource: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let reconnectAttempts = 0
let recoveryInFlight = false
let connectionEpoch = 0
let resolvedApiBase = '/api'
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
  connectionEpoch += 1
  clearReconnectTimer()
  reconnectAttempts = 0
  recoveryInFlight = false
  if (activeEventSource) {
    activeEventSource.close()
    activeEventSource = null
  }
}

async function tryRefreshSessionCookie(apiBase: string): Promise<'OK' | 'UNAUTHENTICATED' | 'NETWORK_ERROR'> {
  try {
    const res = await fetch(`${apiBase}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'HallopediaClient',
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
  const epochAtSchedule = connectionEpoch
  const apiBaseAtSchedule = resolvedApiBase
  const delayMs = Math.min(30_000, BASE_RECONNECT_DELAY_MS * 2 ** reconnectAttempts)
  reconnectAttempts += 1

  clearReconnectTimer()
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null
    try {
      if (epochAtSchedule !== connectionEpoch || listeners.size === 0 || !hasSessionHintCookie()) {
        return
      }
      const refreshStatus = await tryRefreshSessionCookie(apiBaseAtSchedule)
      if (epochAtSchedule !== connectionEpoch) {
        return
      }
      if (refreshStatus === 'UNAUTHENTICATED') {
        disconnectRealtimeEvents()
        return
      }
      connectRealtimeEvents(apiBaseAtSchedule)
    } finally {
      if (epochAtSchedule === connectionEpoch) {
        recoveryInFlight = false
      }
    }
  }, delayMs)
}

export function connectRealtimeEvents(apiBaseOverride?: string): void {
  if (!import.meta.client) return
  if (typeof EventSource === 'undefined') return
  if (apiBaseOverride) {
    resolvedApiBase = apiBaseOverride.replace(/\/+$/, '') || '/api'
  }
  if (!hasSessionHintCookie()) {
    disconnectRealtimeEvents()
    return
  }
  if (activeEventSource && activeEventSource.readyState !== EventSource.CLOSED) {
    return
  }

  const source = new EventSource(`${resolvedApiBase}/events`, { withCredentials: true })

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

  source.addEventListener('chat.typing', (event) => {
    const payload = parseJsonSafe<RealtimeChatTypingPayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onChatTyping?.(payload)
    }
  })

  source.addEventListener('inquiry.created', (event) => {
    const payload = parseJsonSafe<RealtimeInquiryPayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onInquiryCreated?.(payload)
    }
  })

  source.addEventListener('inquiry.message', (event) => {
    const payload = parseJsonSafe<RealtimeInquiryMessagePayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onInquiryMessage?.(payload)
    }
  })

  source.addEventListener('inquiry.read', (event) => {
    const payload = parseJsonSafe<RealtimeInquiryReadPayload>((event as MessageEvent<string>).data)
    if (!payload) return
    for (const handler of listeners) {
      handler.onInquiryRead?.(payload)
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
  const config = useRuntimeConfig()
  const configuredApiBase = String(config.public.apiBase || '/api').replace(/\/+$/, '') || '/api'

  function subscribeRealtimeEvents(handlers: RealtimeEventHandlers): () => void {
    if (!import.meta.client) return () => {}
    listeners.add(handlers)
    connectRealtimeEvents(configuredApiBase)

    return () => {
      listeners.delete(handlers)
      if (listeners.size === 0) {
        disconnectRealtimeEvents()
      }
    }
  }

  return {
    connectRealtimeEvents: () => connectRealtimeEvents(configuredApiBase),
    disconnectRealtimeEvents,
    subscribeRealtimeEvents,
  }
}
