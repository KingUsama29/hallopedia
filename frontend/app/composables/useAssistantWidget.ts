import { computed } from 'vue'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useAppToast } from '~/composables/useAppToast'
import { inquiryTypingKey, useChatTyping } from '~/composables/useChatTyping'
import type {
  RealtimeInquiryMessagePayload,
  RealtimeInquiryReadPayload,
} from '~/composables/useRealtimeEvents'
import {
  ASSISTANT_TEMPLATE_CHIPS,
  formatCurrentClock,
  resolveLocalAiReply,
  type AdminInquiryItem,
  type AiChatMessage,
  type AssistantTab,
  type AssistantTemplateChip,
} from '~/data/assistant-widget'
import type { CatalogPackage, MediaAccount } from '~/data/catalog'
import { TRANSACTION_FAQ_ITEMS, type TransactionFaqItem } from '~/data/homepage-faq'

export type AssistantFocusTarget = 'AI_INPUT' | 'ADMIN_TEXTAREA' | 'TRIGGER' | null
export interface OpenAssistantOptions { tab?: AssistantTab; prefillAi?: string; prefillAdmin?: string }

interface StarterPromptsApiPayload {
  starterPrompts: Array<{ id: string; label: string; promptText: string; category: string }>
  faqs: Array<{ id: string; category: string; question: string; answer: string }>
}

interface ChatbotReplyApiPayload {
  reply: string
  source: 'GEMINI' | 'FAQ_FALLBACK'
  suggestAdminHandoff: boolean
  model: string | null
  generatedAt: string
}

const LEGACY_INQUIRY_STORAGE_KEY = 'hallopedia:admin-inquiries:v1'
const INITIAL_AI_MESSAGES: AiChatMessage[] = [
  {
    id: 'ai-welcome',
    sender: 'AI',
    text: 'Halo. Tanyakan seputar harga paket, wilayah akun, atau pembayaran — ketik sendiri atau klik template di bawah untuk langsung masuk ke kolom ketik.',
    timeLabel: 'Siap',
  },
]

let starterPromptsInFlight: Promise<void> | null = null
let myInquiriesInFlight: Promise<AdminInquiryItem[]> | null = null
let legacyInquiryCleaned = false

function clearLegacyInquiryStorage() {
  if (!import.meta.client || legacyInquiryCleaned) return
  legacyInquiryCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_INQUIRY_STORAGE_KEY)
    window.sessionStorage.removeItem(LEGACY_INQUIRY_STORAGE_KEY)
  } catch { /* ignore */ }
}

function mapFaqCategory(raw: string): { category: TransactionFaqItem['category']; categoryLabel: string } {
  const category: TransactionFaqItem['category'] =
    raw === 'PAYMENT' || raw === 'MATERIAL' || raw === 'SCHEDULE' ? raw : 'PAYMENT'
  const categoryLabel =
    category === 'MATERIAL' ? 'MATERI & REVISI' : category === 'SCHEDULE' ? 'JADWAL & TAYANG' : 'PEMBAYARAN'
  return { category, categoryLabel }
}

export function useAssistantWidget() {
  const { apiFetch } = useApiClient()
  const { toastInfo, toastError } = useAppToast()
  const { clearRemoteTyping } = useChatTyping()

  const isOpen = useState<boolean>('hallopedia:assistant:open', () => false)
  const activeTab = useState<AssistantTab>('hallopedia:assistant:tab', () => 'AI_CHAT')
  const aiInput = useState<string>('hallopedia:assistant:ai-input', () => '')
  const isAiReplying = useState<boolean>('hallopedia:assistant:ai-replying', () => false)
  const adminContact = useState<string>('hallopedia:assistant:admin-contact', () => '')
  const adminMessageInput = useState<string>('hallopedia:assistant:admin-msg', () => '')
  const aiMessages = useState<AiChatMessage[]>('hallopedia:assistant:ai-messages', () => [...INITIAL_AI_MESSAGES])
  const adminInquiries = useState<AdminInquiryItem[]>('hallopedia:assistant:session-inquiries', () => [])
  const isInquiriesHydrated = useState<boolean>('hallopedia:assistant:inquiries-hydrated', () => false)
  const starterPrompts = useState<AssistantTemplateChip[]>('hallopedia:assistant:starter-prompts', () => [...ASSISTANT_TEMPLATE_CHIPS])
  const faqItems = useState<TransactionFaqItem[]>('hallopedia:assistant:faqs', () => [...TRANSACTION_FAQ_ITEMS])
  const isStarterPromptsHydrated = useState<boolean>('hallopedia:assistant:prompts-hydrated', () => false)
  const focusRequestCounter = useState<number>('hallopedia:assistant:focus-seq', () => 0)
  const focusRequestTarget = useState<AssistantFocusTarget>('hallopedia:assistant:focus-target', () => null)

  const activeInquiryThread = computed<AdminInquiryItem | null>(() => adminInquiries.value[0] ?? null)

  const unreadBadgeCount = computed(() =>
    adminInquiries.value.reduce((sum, item) => sum + (item.unreadByCustomerCount ?? 0), 0),
  )

  const hasWaitingInquiries = computed(() => adminInquiries.value.length > 0)

  function upsertInquiryThread(next: AdminInquiryItem) {
    const idx = adminInquiries.value.findIndex((item) => item.id === next.id)
    if (idx === -1) {
      adminInquiries.value = [next, ...adminInquiries.value]
    } else {
      const list = [...adminInquiries.value]
      list[idx] = next
      adminInquiries.value = list
    }
    if (!adminContact.value.trim() && next.contact) {
      adminContact.value = next.contact
    }
  }

  function requestFocus(target: Exclude<AssistantFocusTarget, null>) {
    focusRequestTarget.value = target
    focusRequestCounter.value += 1
  }

  async function hydrateStarterPrompts(): Promise<void> {
    if (!import.meta.client || isStarterPromptsHydrated.value) return
    if (starterPromptsInFlight) return starterPromptsInFlight

    starterPromptsInFlight = apiFetch<StarterPromptsApiPayload>('/chatbot/starter-prompts', { retryOn401: false })
      .then((res) => {
        if (res.data.starterPrompts.length > 0) {
          starterPrompts.value = res.data.starterPrompts.map(({ id, label, promptText }) => ({ id, label, promptText }))
        }
        if (res.data.faqs.length > 0) {
          faqItems.value = res.data.faqs.map((f) => ({
            id: f.id,
            ...mapFaqCategory(f.category),
            question: f.question,
            answer: f.answer,
          }))
        }
        isStarterPromptsHydrated.value = true
      })
      .catch(() => {})
      .finally(() => { starterPromptsInFlight = null })

    return starterPromptsInFlight
  }

  async function markActiveInquiryRead(inquiryIdOverride?: string): Promise<void> {
    if (!import.meta.client) return
    const targets = inquiryIdOverride
      ? adminInquiries.value.filter(
          (i) => i.id === inquiryIdOverride && (i.unreadByCustomerCount ?? 0) > 0,
        )
      : adminInquiries.value.filter((i) => (i.unreadByCustomerCount ?? 0) > 0)
    if (targets.length === 0) return

    await Promise.all(
      targets.map(async (target) => {
        try {
          await apiFetch(`/inquiries/${encodeURIComponent(target.id)}/read`, {
            method: 'PATCH',
            body: {},
            retryOn401: false,
          })
          upsertInquiryThread({
            ...target,
            unreadByCustomerCount: 0,
            messages: (target.messages ?? []).map((m) =>
              m.senderRole === 'ADMIN' ? { ...m, readByCustomer: true } : m,
            ),
          })
        } catch { /* ignore transient network error */ }
      }),
    )
  }

  async function fetchMyInquiries(options?: {
    force?: boolean
    notifyNewReplies?: boolean
  }): Promise<AdminInquiryItem[]> {
    if (!import.meta.client) return []
    clearLegacyInquiryStorage()
    if (isInquiriesHydrated.value && !options?.force) return adminInquiries.value
    if (myInquiriesInFlight && !options?.force) return myInquiriesInFlight

    const prevUnread = unreadBadgeCount.value

    myInquiriesInFlight = apiFetch<AdminInquiryItem[]>('/inquiries/mine', { retryOn401: false })
      .then((res) => {
        const nextItems = res.data ?? []
        adminInquiries.value = nextItems
        isInquiriesHydrated.value = true
        if (!adminContact.value.trim() && nextItems[0]?.contact) {
          adminContact.value = nextItems[0].contact
        }
        const nextUnread = nextItems.reduce((sum, item) => sum + (item.unreadByCustomerCount ?? 0), 0)
        if (isOpen.value && activeTab.value === 'ADMIN_CHAT' && nextUnread > 0) {
          void markActiveInquiryRead()
        } else if (options?.notifyNewReplies && nextUnread > prevUnread) {
          toastInfo('Admin Hallopedia membalas pesan Anda di widget Chat Admin.', 'Balasan Admin Masuk')
        }
        return nextItems
      })
      .catch(() => {
        isInquiriesHydrated.value = true
        return adminInquiries.value
      })
      .finally(() => { myInquiriesInFlight = null })

    return myInquiriesInFlight
  }

  function applyRealtimeInquiryMessage(payload: RealtimeInquiryMessagePayload) {
    if (payload.message.senderRole === 'ADMIN') {
      clearRemoteTyping(inquiryTypingKey(payload.inquiry.id))
    }
    upsertInquiryThread(payload.inquiry)
    if (payload.message.senderRole !== 'ADMIN') return
    if (isOpen.value && activeTab.value === 'ADMIN_CHAT') {
      void markActiveInquiryRead(payload.inquiry.id)
    } else {
      toastInfo('Admin Hallopedia membalas pesan Anda di widget Chat Admin.', 'Balasan Admin Masuk')
    }
  }

  function applyRealtimeInquiryRead(payload: RealtimeInquiryReadPayload) {
    if (payload.readerRole !== 'ADMIN') return
    const existing = adminInquiries.value.find((i) => i.id === payload.inquiryId)
    if (!existing) return
    upsertInquiryThread({
      ...existing,
      unreadByAdminCount: 0,
      messages: (existing.messages ?? []).map((m) => (m.senderRole === 'CUSTOMER' ? { ...m, readByAdmin: true } : m)),
    })
  }

  function applyRealtimeInquiryResolved(inquiry: AdminInquiryItem) {
    clearRemoteTyping(inquiryTypingKey(inquiry.id))
    upsertInquiryThread(inquiry)
    if (isOpen.value && activeTab.value === 'ADMIN_CHAT') {
      void markActiveInquiryRead(inquiry.id)
    } else if (inquiry.status === 'RESOLVED' && (inquiry.unreadByCustomerCount ?? 0) > 0) {
      toastInfo('Admin Hallopedia menanggapi percakapan Anda di widget Chat Admin.', 'Balasan Admin Masuk')
    }
  }

  function hydrateAdminInquiries(forceReload = false) {
    clearLegacyInquiryStorage()
    void hydrateStarterPrompts()
    void fetchMyInquiries({ force: forceReload, notifyNewReplies: forceReload })
  }

  function openWidget(options: OpenAssistantOptions = {}) {
    if (options.tab) activeTab.value = options.tab
    if (options.prefillAi !== undefined) aiInput.value = options.prefillAi
    if (options.prefillAdmin !== undefined) adminMessageInput.value = options.prefillAdmin
    isOpen.value = true
    void hydrateStarterPrompts()
    void fetchMyInquiries({ force: true }).then(() => {
      if (activeTab.value === 'ADMIN_CHAT') void markActiveInquiryRead()
    })
    requestFocus(activeTab.value === 'ADMIN_CHAT' ? 'ADMIN_TEXTAREA' : 'AI_INPUT')
  }

  function closeWidget(options: { restoreFocus?: boolean } = {}) {
    isOpen.value = false
    if (options.restoreFocus) requestFocus('TRIGGER')
  }

  function toggleWidget() {
    if (isOpen.value) {
      closeWidget({ restoreFocus: true })
      return
    }
    openWidget()
  }

  async function sendInquiryTyping(isTyping: boolean): Promise<void> {
    const threadId = activeInquiryThread.value?.id
    if (!import.meta.client || !threadId) return
    try {
      await apiFetch(`/inquiries/${encodeURIComponent(threadId)}/typing`, {
        method: 'POST',
        body: { isTyping },
        retryOn401: false,
      })
    } catch { /* ignore ephemeral typing failure */ }
  }

  async function submitAdminInquiry(params: {
    contact?: string
    message: string
    packageContext: string | null
    website?: string
    isAuthenticatedCustomer?: boolean
  }): Promise<{ ok: true; inquiry: AdminInquiryItem } | { ok: false; error: string }> {
    const contact = (params.contact ?? '').trim()
    const message = params.message.trim()
    const existing = activeInquiryThread.value

    if (!existing && !params.isAuthenticatedCustomer && contact.length < 3) {
      return {
        ok: false,
        error: 'Masukkan nomor WhatsApp atau email aktif (minimal 3 karakter) untuk memulai chat Admin.',
      }
    }
    if (!message) {
      return { ok: false, error: 'Tulis pesan terlebih dahulu sebelum mengirim ke Admin.' }
    }

    try {
      if (existing) {
        const res = await apiFetch<{ inquiry: AdminInquiryItem }>(`/inquiries/${encodeURIComponent(existing.id)}/messages`, {
          method: 'POST',
          body: {
            content: message,
            ...(contact.length >= 3 && contact !== existing.contact ? { contact } : {}),
            ...(params.packageContext ? { packageContext: params.packageContext.slice(0, 160) } : {}),
          },
          retryOn401: false,
        })
        upsertInquiryThread(res.data.inquiry)
        return { ok: true, inquiry: res.data.inquiry }
      }
      const res = await apiFetch<AdminInquiryItem>('/inquiries', {
        method: 'POST',
        body: {
          ...(contact.length >= 3 ? { contact } : {}),
          packageContext: params.packageContext ? params.packageContext.slice(0, 160) : null,
          message,
          ...(params.website !== undefined ? { website: params.website } : {}),
        },
        retryOn401: false,
      })
      upsertInquiryThread(res.data)
      return { ok: true, inquiry: res.data }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof ApiClientError ? error.message : 'Gagal mengirim pesan ke Admin saat ini. Silakan coba beberapa saat lagi.',
      }
    }
  }

  async function askAiAssistant(
    rawQuestion: string,
    accounts: readonly MediaAccount[],
    packages: readonly CatalogPackage[],
  ): Promise<void> {
    const question = rawQuestion.trim()
    if (!question || isAiReplying.value) return
    const history = aiMessages.value
      .filter((m) => m.id !== 'ai-welcome' && (m.sender === 'USER' || m.sender === 'AI'))
      .slice(-6)
      .map((m) => ({
        role: m.sender === 'USER' ? ('user' as const) : ('model' as const),
        text: m.text.slice(0, 600),
      }))
    const pushAiMessage = (text: string, suggestAdminHandoff: boolean, source: 'GEMINI' | 'FAQ_FALLBACK') => {
      aiMessages.value.push({ id: `ai-${Date.now()}`, sender: 'AI', text, timeLabel: formatCurrentClock(), suggestAdminHandoff, source })
    }
    aiMessages.value.push({ id: `user-${Date.now()}`, sender: 'USER', text: question, timeLabel: formatCurrentClock() })
    isAiReplying.value = true
    try {
      const res = await apiFetch<ChatbotReplyApiPayload>('/chatbot/messages', {
        method: 'POST',
        body: { message: question.slice(0, 500), history },
        retryOn401: false,
      })
      pushAiMessage(res.data.reply, res.data.suggestAdminHandoff, res.data.source)
    } catch (error) {
      if (error instanceof ApiClientError && (error.statusCode === 429 || error.statusCode === 400)) {
        toastError(error.message, error.statusCode === 429 ? 'Batas Tanya AI' : 'Validasi Pertanyaan')
        pushAiMessage(error.message, error.statusCode === 429, 'FAQ_FALLBACK')
        return
      }
      const local = resolveLocalAiReply(question, accounts, packages, faqItems.value)
      pushAiMessage(local.text, local.suggestAdminHandoff, 'FAQ_FALLBACK')
    } finally {
      isAiReplying.value = false
    }
  }

  return {
    isOpen, activeTab, aiInput, isAiReplying, adminContact, adminMessageInput,
    aiMessages, adminInquiries, activeInquiryThread, hasWaitingInquiries,
    starterPrompts, faqItems, unreadBadgeCount, focusRequestCounter, focusRequestTarget,
    requestFocus, hydrateStarterPrompts, hydrateAdminInquiries, fetchMyInquiries,
    markActiveInquiryRead, applyRealtimeInquiryMessage, applyRealtimeInquiryRead,
    applyRealtimeInquiryResolved, sendInquiryTyping, openWidget, closeWidget,
    toggleWidget, askAiAssistant, submitAdminInquiry,
  }
}
