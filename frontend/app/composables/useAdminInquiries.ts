import { computed } from 'vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { inquiryTypingKey, useChatTyping } from '~/composables/useChatTyping'
import type {
  RealtimeInquiryMessagePayload,
  RealtimeInquiryPayload,
  RealtimeInquiryReadPayload,
} from '~/composables/useRealtimeEvents'
import type { AdminInquiryItem, InquiryChatMessage } from '~/data/assistant-widget'

const LEGACY_INQUIRIES_STORAGE_KEY = 'hallopedia:admin-inquiries:v1'
let adminInquiriesInFlight: Promise<AdminInquiryItem[]> | null = null
let legacyCleaned = false

function clearLegacyInquiryStorage() {
  if (!import.meta.client || legacyCleaned) return
  legacyCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_INQUIRIES_STORAGE_KEY)
    window.sessionStorage.removeItem(LEGACY_INQUIRIES_STORAGE_KEY)
  } catch { /* ignore */ }
}

function sortInquiryThreads(items: readonly AdminInquiryItem[]): AdminInquiryItem[] {
  return [...items].sort((a, b) => {
    const aUnread = (a.unreadByAdminCount ?? 0) > 0
    const bUnread = (b.unreadByAdminCount ?? 0) > 0
    if (aUnread !== bUnread) return aUnread ? -1 : 1
    if ((a.status === 'WAITING_ADMIN') !== (b.status === 'WAITING_ADMIN')) {
      return a.status === 'WAITING_ADMIN' ? -1 : 1
    }
    const aTime = Date.parse(a.lastMessageAt ?? a.createdAt ?? '') || 0
    const bTime = Date.parse(b.lastMessageAt ?? b.createdAt ?? '') || 0
    return bTime - aTime
  })
}

export function useAdminInquiries() {
  const { apiFetch } = useApiClient()
  const { currentAdmin } = useAdminAuth()
  const { clearRemoteTyping } = useChatTyping()
  const preTransactionInquiries = useState<AdminInquiryItem[]>(
    'hallopedia:admin:inquiries:list',
    () => [],
  )

  const pendingInquiriesCount = computed(() =>
    preTransactionInquiries.value.reduce((sum, item) => {
      const unread = item.unreadByAdminCount ?? 0
      if (unread > 0) return sum + unread
      if (item.status === 'WAITING_ADMIN' && (item.messages?.length ?? 0) === 0) return sum + 1
      return sum
    }, 0),
  )

  function upsertInquiry(inquiry: AdminInquiryItem) {
    const idx = preTransactionInquiries.value.findIndex((item) => item.id === inquiry.id)
    const nextList =
      idx === -1
        ? [inquiry, ...preTransactionInquiries.value]
        : preTransactionInquiries.value.map((item, i) => (i === idx ? inquiry : item))
    preTransactionInquiries.value = sortInquiryThreads(nextList)
  }

  function resetInquiries() {
    preTransactionInquiries.value = []
  }

  async function hydratePreTransactionInquiries(forceReload = false): Promise<AdminInquiryItem[]> {
    if (!import.meta.client || !currentAdmin.value) return []
    clearLegacyInquiryStorage()
    if (adminInquiriesInFlight && !forceReload) return adminInquiriesInFlight

    const adminId = currentAdmin.value.id
    adminInquiriesInFlight = apiFetch<AdminInquiryItem[]>('/admin/inquiries', {
      query: { page: 1, limit: 50 },
    })
      .then((res) => {
        if (currentAdmin.value?.id === adminId) {
          preTransactionInquiries.value = sortInquiryThreads(res.data)
        }
        return preTransactionInquiries.value
      })
      .catch(() => preTransactionInquiries.value)
      .finally(() => { adminInquiriesInFlight = null })

    return adminInquiriesInFlight
  }

  async function sendAdminInquiryMessage(inquiryId: string, text: string) {
    const content = text.trim()
    if (!content) return { ok: false as const, error: 'Tulis isi balasan Admin terlebih dahulu.' }
    try {
      const res = await apiFetch<{ inquiry: AdminInquiryItem; message: InquiryChatMessage }>(
        `/admin/inquiries/${encodeURIComponent(inquiryId)}/messages`,
        { method: 'POST', body: { content } },
      )
      upsertInquiry(res.data.inquiry)
      return { ok: true as const, inquiry: res.data.inquiry, message: res.data.message }
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof ApiClientError ? error.message : 'Gagal mengirim balasan Admin.',
      }
    }
  }

  async function markAdminInquiryRead(inquiryId: string): Promise<void> {
    const target = preTransactionInquiries.value.find((i) => i.id === inquiryId)
    if (target && (target.unreadByAdminCount ?? 0) === 0) return
    try {
      await apiFetch(`/admin/inquiries/${encodeURIComponent(inquiryId)}/read`, {
        method: 'PATCH',
        body: {},
      })
      if (target) {
        upsertInquiry({
          ...target,
          unreadByAdminCount: 0,
          messages: (target.messages ?? []).map((m) =>
            m.senderRole === 'CUSTOMER' ? { ...m, readByAdmin: true } : m,
          ),
        })
      }
    } catch { /* ignore transient network error */ }
  }

  async function replyAndResolveInquiry(
    inquiryId: string,
    replyText?: string,
    status: 'RESOLVED' | 'WAITING_ADMIN' = 'RESOLVED',
  ) {
    try {
      const res = await apiFetch<AdminInquiryItem>(
        `/admin/inquiries/${encodeURIComponent(inquiryId)}`,
        {
          method: 'PATCH',
          body: {
            status,
            ...(replyText?.trim() ? { adminReply: replyText.trim() } : {}),
          },
        },
      )
      upsertInquiry(res.data)
      return { ok: true as const, inquiry: res.data }
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof ApiClientError ? error.message : 'Gagal memperbarui status percakapan.',
      }
    }
  }

  function applyAdminRealtimeInquiry(payload: RealtimeInquiryPayload) {
    upsertInquiry(payload.inquiry)
  }

  function applyAdminRealtimeInquiryMessage(payload: RealtimeInquiryMessagePayload) {
    if (payload.message.senderRole === 'CUSTOMER') {
      clearRemoteTyping(inquiryTypingKey(payload.inquiry.id))
    }
    upsertInquiry(payload.inquiry)
  }

  function applyAdminRealtimeInquiryRead(payload: RealtimeInquiryReadPayload) {
    const existing = preTransactionInquiries.value.find((i) => i.id === payload.inquiryId)
    if (!existing) return
    if (payload.readerRole === 'CUSTOMER') {
      upsertInquiry({
        ...existing,
        unreadByCustomerCount: 0,
        messages: (existing.messages ?? []).map((m) =>
          m.senderRole === 'ADMIN' ? { ...m, readByCustomer: true } : m,
        ),
      })
      return
    }
    upsertInquiry({
      ...existing,
      unreadByAdminCount: 0,
      messages: (existing.messages ?? []).map((m) =>
        m.senderRole === 'CUSTOMER' ? { ...m, readByAdmin: true } : m,
      ),
    })
  }

  return {
    preTransactionInquiries,
    pendingInquiriesCount,
    hydratePreTransactionInquiries,
    sendAdminInquiryMessage,
    markAdminInquiryRead,
    replyAndResolveInquiry,
    applyAdminRealtimeInquiry,
    applyAdminRealtimeInquiryMessage,
    applyAdminRealtimeInquiryRead,
    resetInquiries,
  }
}
