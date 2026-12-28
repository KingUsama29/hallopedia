import { computed } from 'vue'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import {
  ASSISTANT_TEMPLATE_CHIPS,
  type AdminInquiryItem,
  type AiChatMessage,
  type AssistantTab,
  type AssistantTemplateChip,
} from '~/data/assistant-widget'
import { TRANSACTION_FAQ_ITEMS, type TransactionFaqItem } from '~/data/homepage-faq'

export type AssistantFocusTarget = 'AI_INPUT' | 'ADMIN_TEXTAREA' | 'TRIGGER' | null

export interface OpenAssistantOptions {
  tab?: AssistantTab
  prefillAi?: string
  prefillAdmin?: string
}

interface StarterPromptsApiPayload {
  starterPrompts: Array<{
    id: string
    label: string
    promptText: string
    category: string
  }>
  faqs: Array<{
    id: string
    category: string
    question: string
    answer: string
  }>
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
let legacyInquiryCleaned = false

function clearLegacyInquiryStorage() {
  if (!import.meta.client || legacyInquiryCleaned) return
  legacyInquiryCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_INQUIRY_STORAGE_KEY)
    window.sessionStorage.removeItem(LEGACY_INQUIRY_STORAGE_KEY)
  } catch {
    // Abaikan jika browser membatasi akses storage
  }
}

export function useAssistantWidget() {
  const { apiFetch } = useApiClient()
  const isOpen = useState<boolean>('hallopedia:assistant:open', () => false)
  const activeTab = useState<AssistantTab>('hallopedia:assistant:tab', () => 'AI_CHAT')
  const aiInput = useState<string>('hallopedia:assistant:ai-input', () => '')
  const adminContact = useState<string>('hallopedia:assistant:admin-contact', () => '')
  const adminMessageInput = useState<string>('hallopedia:assistant:admin-msg', () => '')
  const aiMessages = useState<AiChatMessage[]>('hallopedia:assistant:ai-messages', () => [...INITIAL_AI_MESSAGES])
  const adminInquiries = useState<AdminInquiryItem[]>('hallopedia:assistant:session-inquiries', () => [])
  const starterPrompts = useState<AssistantTemplateChip[]>(
    'hallopedia:assistant:starter-prompts',
    () => [...ASSISTANT_TEMPLATE_CHIPS],
  )
  const faqItems = useState<TransactionFaqItem[]>(
    'hallopedia:assistant:faqs',
    () => [...TRANSACTION_FAQ_ITEMS],
  )
  const isStarterPromptsHydrated = useState<boolean>('hallopedia:assistant:prompts-hydrated', () => false)
  const focusRequestCounter = useState<number>('hallopedia:assistant:focus-seq', () => 0)
  const focusRequestTarget = useState<AssistantFocusTarget>('hallopedia:assistant:focus-target', () => null)

  const unreadBadgeCount = computed(
    () => adminInquiries.value.filter((item) => item.status === 'WAITING_ADMIN').length,
  )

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

  function hydrateAdminInquiries() {
    clearLegacyInquiryStorage()
    void hydrateStarterPrompts()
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
      adminInquiries.value = [res.data, ...adminInquiries.value]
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

  return {
    isOpen,
    activeTab,
    aiInput,
    adminContact,
    adminMessageInput,
    aiMessages,
    adminInquiries,
    starterPrompts,
    faqItems,
    unreadBadgeCount,
    focusRequestCounter,
    focusRequestTarget,
    requestFocus,
    hydrateStarterPrompts,
    hydrateAdminInquiries,
    openWidget,
    closeWidget,
    toggleWidget,
    submitAdminInquiry,
  }
}
