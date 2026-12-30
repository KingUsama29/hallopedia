import type { RealtimeChatTypingPayload } from '~/composables/useRealtimeEvents'

export interface RemoteTypingState {
  senderRole: 'CUSTOMER' | 'ADMIN'
  senderName: string
  expiresAt: number
}

const REMOTE_TYPING_TTL_MS = 3_600
const LOCAL_TYPING_THROTTLE_MS = 2_400
const LOCAL_TYPING_IDLE_STOP_MS = 3_000

const remoteClearTimers = new Map<string, ReturnType<typeof setTimeout>>()

export function orderTypingKey(orderId: string): string {
  return `order:${orderId}`
}

export function inquiryTypingKey(inquiryId: string): string {
  return `inquiry:${inquiryId}`
}

export function useChatTyping() {
  const typingMap = useState<Record<string, RemoteTypingState>>(
    'hallopedia:chat:typing-map',
    () => ({}),
  )

  function clearRemoteTyping(key: string) {
    const existingTimer = remoteClearTimers.get(key)
    if (existingTimer) {
      clearTimeout(existingTimer)
      remoteClearTimers.delete(key)
    }
    if (typingMap.value[key]) {
      const next = { ...typingMap.value }
      delete next[key]
      typingMap.value = next
    }
  }

  function recordRemoteTyping(payload: RealtimeChatTypingPayload) {
    const key =
      payload.channel === 'ORDER' && payload.orderId
        ? orderTypingKey(payload.orderId)
        : payload.channel === 'INQUIRY' && payload.inquiryId
          ? inquiryTypingKey(payload.inquiryId)
          : null
    if (!key) return

    if (!payload.isTyping) {
      clearRemoteTyping(key)
      return
    }

    const prevTimer = remoteClearTimers.get(key)
    if (prevTimer) clearTimeout(prevTimer)

    const expiresAt = Date.now() + REMOTE_TYPING_TTL_MS
    typingMap.value = {
      ...typingMap.value,
      [key]: {
        senderRole: payload.senderRole,
        senderName: payload.senderName,
        expiresAt,
      },
    }

    const timer = setTimeout(() => {
      remoteClearTimers.delete(key)
      const current = typingMap.value[key]
      if (current && current.expiresAt <= Date.now()) {
        const next = { ...typingMap.value }
        delete next[key]
        typingMap.value = next
      }
    }, REMOTE_TYPING_TTL_MS + 100)
    remoteClearTimers.set(key, timer)
  }

  function isRemoteTyping(key: string, expectedRole?: 'CUSTOMER' | 'ADMIN'): boolean {
    const entry = typingMap.value[key]
    if (!entry) return false
    if (entry.expiresAt <= Date.now()) return false
    if (expectedRole && entry.senderRole !== expectedRole) return false
    return true
  }

  function getRemoteTypingText(
    key: string,
    expectedRole: 'CUSTOMER' | 'ADMIN',
    fallbackName: string,
  ): string | null {
    const entry = typingMap.value[key]
    if (!entry || entry.expiresAt <= Date.now() || entry.senderRole !== expectedRole) return null
    const name = entry.senderName.trim() || fallbackName
    return `${name} sedang mengetik...`
  }

  function createTypingBroadcaster(sendFn: (isTyping: boolean) => Promise<void> | void) {
    let isCurrentlyTyping = false
    let lastSentTrueAt = 0
    let idleTimer: ReturnType<typeof setTimeout> | null = null

    function clearIdleTimer() {
      if (idleTimer !== null) {
        clearTimeout(idleTimer)
        idleTimer = null
      }
    }

    function stopTyping() {
      clearIdleTimer()
      if (!isCurrentlyTyping) return
      isCurrentlyTyping = false
      lastSentTrueAt = 0
      void sendFn(false)
    }

    function handleInput(hasContent: boolean) {
      if (!hasContent) {
        stopTyping()
        return
      }
      const now = Date.now()
      if (!isCurrentlyTyping || now - lastSentTrueAt >= LOCAL_TYPING_THROTTLE_MS) {
        isCurrentlyTyping = true
        lastSentTrueAt = now
        void sendFn(true)
      }
      clearIdleTimer()
      idleTimer = setTimeout(() => {
        stopTyping()
      }, LOCAL_TYPING_IDLE_STOP_MS)
    }

    return { handleInput, stopTyping }
  }

  return {
    typingMap,
    recordRemoteTyping,
    clearRemoteTyping,
    isRemoteTyping,
    getRemoteTypingText,
    createTypingBroadcaster,
  }
}
