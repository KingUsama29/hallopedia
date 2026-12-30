import { computed } from 'vue'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useAppToast } from '~/composables/useAppToast'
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
const SEEN_RESOLVED_STORAGE_KEY = 'hallopedia:assistant:seen-resolved:v1'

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

function readSeenResolvedIds(): string[] {
  if (!import.meta.client) return []
  try {
    const raw = window.localStorage.getItem(SEEN_RESOLVED_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string').slice(0, 50) : []
  } catch { return [] }
}

function writeSeenResolvedIds(ids: readonly string[]) {
  if (!import.meta.client) return
  try { window.localStorage.setItem(SEEN_RESOLVED_STORAGE_KEY, JSON.stringify(ids.slice(0, 50))) } catch { /* ignore */ }
}

export function useAssistantWidget() {
  const { apiFetch } = useApiClient()
  const { toastInfo, toastError } = useAppToast()
  const isOpen = useState<boolean>('hallopedia:assistant:open', () => false)
  const activeTab = useState<AssistantTab>('hallopedia:assistant:tab', () => 'AI_CHAT')
  const aiInput = useState<string>('hallopedia:assistant:ai-input', () => '')
  const isAiReplying = useState<boolean>('hallopedia:assistant:ai-replying', () => false)
  const adminContact = useState<string>('hallopedia:assistant:admin-contact', () => '')
  const adminMessageInput = useState<string>('hallopedia:assistant:admin-msg', () => '')
  const aiMessages = useState<AiChatMessage[]>('hallopedia:assistant:ai-messages', () => [...INITIAL_AI_MESSAGES])
  const adminInquiries = useState<AdminInquiryItem[]>('hallopedia:assistant:session-inquiries', () => [])
  const isInquiriesHydrated = useState<boolean>('hallopedia:assistant:inquiries-hydrated', () => false)
  const seenResolvedIds = useState<string[]>('hallopedia:assistant:seen-resolved', () => [])
  const starterPrompts = useState<AssistantTemplateChip[]>('hallopedia:assistant:starter-prompts', () => [...ASSISTANT_TEMPLATE_CHIPS])
  const faqItems = useState<TransactionFaqItem[]>('hallopedia:assistant:faqs', () => [...TRANSACTION_FAQ_ITEMS])
  const isStarterPromptsHydrated = useState<boolean>('hallopedia:assistant:prompts-hydrated', () => false)
  const focusRequestCounter = useState<number>('hallopedia:assistant:focus-seq', () => 0)
  const focusRequestTarget = useState<AssistantFocusTarget>('hallopedia:assistant:focus-target', () => null)

  const unreadBadgeCount = computed(() => {
    const seen = new Set(seenResolvedIds.value)
    return adminInquiries.value.filter((item) => item.status === 'RESOLVED' && !seen.has(item.id)).length
  })
  const hasWaitingInquiries = computed(() => adminInquiries.value.some((item) => item.status === 'WAITING_ADMIN'))

  function syncSeenFromStorage() {
    if (import.meta.client && seenResolvedIds.value.length === 0) seenResolvedIds.value = readSeenResolvedIds()
  }

  function markResolvedInquiriesSeen() {
    syncSeenFromStorage()
    const resolvedIds = adminInquiries.value.filter((item) => item.status === 'RESOLVED').map((item) => item.id)
    if (resolvedIds.length === 0) return
    const merged = Array.from(new Set([...resolvedIds, ...seenResolvedIds.value])).slice(0, 50)
    seenResolvedIds.value = merged
    writeSeenResolvedIds(merged)
  }

  function requestFocus(target: Exclude<AssistantFocusTarget, null>) {
    focusRequestTarget.value = target
    focusRequestCounter.value += 1
  }

  async function hydrateStarterPrompts(): Promise<void> {
    if (!import.meta.client || isStarterPromptsHydrated.value) return
    if (starterPromptsInFlight) return starterPromptsInFlight

    starterPromptsInFlight = apiFetch<StarterPromptsApiPayload>('/chatbot/starter-prompts', {
      retryOn401: false,
    })
      .then((res) => {
        if (res.data.starterPrompts.length > 0) {
          starterPrompts.value = res.data.starterPrompts.map((p) => ({
            id: p.id,
            label: p.label,
            promptText: p.promptText,
          }))
        }
        if (res.data.faqs.length > 0) {
          faqItems.value = res.data.faqs.map((f) => {
            const category =
              f.category === 'PAYMENT' || f.category === 'MATERIAL' || f.category === 'SCHEDULE'
                ? f.category
                : 'PAYMENT'
            const categoryLabel =
              category === 'MATERIAL'
                ? 'MATERI & REVISI'
                : category === 'SCHEDULE'
                  ? 'JADWAL & TAYANG'
                  : 'PEMBAYARAN'
            return {
              id: f.id,
              category,
              categoryLabel,
              question: f.question,
              answer: f.answer,
            }
          })
        }
        isStarterPromptsHydrated.value = true
      })
      .catch(() => {
        // Fallback aman ke konstanta lokal jika backend tidak terjangkau
      })
      .finally(() => {
        starterPromptsInFlight = null
      })

    return starterPromptsInFlight
  }

  async function fetchMyInquiries(options?: {
    force?: boolean
    notifyNewReplies?: boolean
  }): Promise<AdminInquiryItem[]> {
    if (!import.meta.client) return []
    clearLegacyInquiryStorage()
    syncSeenFromStorage()
    if (isInquiriesHydrated.value && !options?.force) return adminInquiries.value
    if (myInquiriesInFlight && !options?.force) return myInquiriesInFlight

    const prevResolvedIds = new Set(
      adminInquiries.value.filter((i) => i.status === 'RESOLVED').map((i) => i.id),
    )

    myInquiriesInFlight = apiFetch<AdminInquiryItem[]>('/inquiries/mine', { retryOn401: false })
      .then((res) => {
        const nextItems = res.data ?? []
        const seen = new Set(seenResolvedIds.value)
        const newlyResolved = nextItems.filter(
          (item) => item.status === 'RESOLVED' && !prevResolvedIds.has(item.id) && !seen.has(item.id),
        )
        adminInquiries.value = nextItems
        isInquiriesHydrated.value = true
        if (isOpen.value && activeTab.value === 'ADMIN_CHAT') {
          markResolvedInquiriesSeen()
        } else if (options?.notifyNewReplies && newlyResolved.length > 0) {
          toastInfo(
            'Admin Hallopedia telah membalas pertanyaan Anda. Buka tab Chat Admin di widget kanan bawah.',
            'Balasan Admin Masuk',
          )
        }
        return nextItems
      })
      .catch(() => {
        isInquiriesHydrated.value = true
        return adminInquiries.value
      })
      .finally(() => {
        myInquiriesInFlight = null
      })

    return myInquiriesInFlight
  }

  function applyRealtimeInquiryResolved(inquiry: AdminInquiryItem) {
    syncSeenFromStorage()
    const idx = adminInquiries.value.findIndex((item) => item.id === inquiry.id)
    if (idx === -1) {
      adminInquiries.value = [inquiry, ...adminInquiries.value]
    } else {
      const next = [...adminInquiries.value]
      next[idx] = inquiry
      adminInquiries.value = next
    }
    if (isOpen.value && activeTab.value === 'ADMIN_CHAT') {
      markResolvedInquiriesSeen()
    } else {
      toastInfo(
        'Admin Hallopedia telah membalas pertanyaan Anda di widget Tanya Admin.',
        'Balasan Admin Masuk',
      )
    }
  }

  function hydrateAdminInquiries(forceReload = false) {
    clearLegacyInquiryStorage()
    void hydrateStarterPrompts()
    void fetchMyInquiries({ force: forceReload, notifyNewReplies: forceReload })
  }

  function openWidget(options: OpenAssistantOptions = {}) {
    if (options.tab) {
      activeTab.value = options.tab
    }
    if (options.prefillAi !== undefined) {
      aiInput.value = options.prefillAi
    }
    if (options.prefillAdmin !== undefined) {
      adminMessageInput.value = options.prefillAdmin
    }
    isOpen.value = true
    void hydrateStarterPrompts()
    void fetchMyInquiries({ force: true })
    if (activeTab.value === 'ADMIN_CHAT') {
      markResolvedInquiriesSeen()
    }
    requestFocus(activeTab.value === 'ADMIN_CHAT' ? 'ADMIN_TEXTAREA' : 'AI_INPUT')
  }

  function closeWidget(options: { restoreFocus?: boolean } = {}) {
    isOpen.value = false
    if (options.restoreFocus) {
      requestFocus('TRIGGER')
    }
  }

  function toggleWidget() {
    if (isOpen.value) {
      closeWidget({ restoreFocus: true })
      return
    }
    openWidget()
  }

  async function submitAdminInquiry(params: {
    contact: string
    message: string
    packageContext: string | null
    website?: string
  }): Promise<{ ok: true; inquiry: AdminInquiryItem } | { ok: false; error: string }> {
    const contact = params.contact.trim()
    const message = params.message.trim()
    if (contact.length < 3) {
      return {
        ok: false,
        error: 'Masukkan nomor WhatsApp atau email aktif (minimal 3 karakter) agar Admin dapat membalas Anda.',
      }
    }
    if (message.length < 5) {
      return {
        ok: false,
        error: 'Tulis pertanyaan minimal 5 karakter sebelum mengirim ke Admin.',
      }
    }

    try {
      const res = await apiFetch<AdminInquiryItem>('/inquiries', {
        method: 'POST',
        body: {
          contact,
          packageContext: params.packageContext ? params.packageContext.slice(0, 160) : null,
          message,
          ...(params.website !== undefined ? { website: params.website } : {}),
        },
        retryOn401: false,
      })
      adminInquiries.value = [
        res.data,
        ...adminInquiries.value.filter((item) => item.id !== res.data.id),
      ]
      return { ok: true, inquiry: res.data }
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof ApiClientError
            ? error.message
            : 'Gagal mengirim pertanyaan ke Admin saat ini. Silakan coba beberapa saat lagi.',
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
    aiMessages.value.push({
      id: `user-${Date.now()}`,
      sender: 'USER',
      text: question,
      timeLabel: formatCurrentClock(),
    })
    isAiReplying.value = true
    try {
      const res = await apiFetch<ChatbotReplyApiPayload>('/chatbot/messages', {
        method: 'POST',
        body: { message: question.slice(0, 500), history },
        retryOn401: false,
      })
      aiMessages.value.push({
        id: `ai-${Date.now()}`,
        sender: 'AI',
        text: res.data.reply,
        timeLabel: formatCurrentClock(),
        suggestAdminHandoff: res.data.suggestAdminHandoff,
        source: res.data.source,
      })
    } catch (error) {
      if (error instanceof ApiClientError && (error.statusCode === 429 || error.statusCode === 400)) {
        toastError(error.message, error.statusCode === 429 ? 'Batas Tanya AI' : 'Validasi Pertanyaan')
        aiMessages.value.push({
          id: `ai-${Date.now()}`,
          sender: 'AI',
          text: error.message,
          timeLabel: formatCurrentClock(),
          suggestAdminHandoff: error.statusCode === 429,
          source: 'FAQ_FALLBACK',
        })
        return
      }
      const local = resolveLocalAiReply(question, accounts, packages, faqItems.value)
      aiMessages.value.push({
        id: `ai-${Date.now()}`,
        sender: 'AI',
        text: local.text,
        timeLabel: formatCurrentClock(),
        suggestAdminHandoff: local.suggestAdminHandoff,
        source: 'FAQ_FALLBACK',
      })
    } finally {
      isAiReplying.value = false
    }
  }

  return {
    isOpen, activeTab, aiInput, isAiReplying, adminContact, adminMessageInput,
    aiMessages, adminInquiries, hasWaitingInquiries, starterPrompts, faqItems,
    unreadBadgeCount, focusRequestCounter, focusRequestTarget, requestFocus,
    hydrateStarterPrompts, hydrateAdminInquiries, fetchMyInquiries,
    markResolvedInquiriesSeen, applyRealtimeInquiryResolved,
    openWidget, closeWidget, toggleWidget, askAiAssistant, submitAdminInquiry,
  }
}
