import { computed } from 'vue'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useAdminAuth } from '~/composables/useAdminAuth'
import type { RealtimeInquiryPayload } from '~/composables/useRealtimeEvents'
import type { AdminInquiryItem } from '~/data/assistant-widget'

const LEGACY_INQUIRIES_STORAGE_KEY = 'hallopedia:admin-inquiries:v1'
let adminInquiriesInFlight: Promise<AdminInquiryItem[]> | null = null
let legacyCleaned = false

function clearLegacyInquiryStorage() {
  if (!import.meta.client || legacyCleaned) return
  legacyCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_INQUIRIES_STORAGE_KEY)
    window.sessionStorage.removeItem(LEGACY_INQUIRIES_STORAGE_KEY)
  } catch {
    // Abaikan jika browser membatasi akses storage
  }
}

export function useAdminInquiries() {
  const { apiFetch } = useApiClient()
  const { currentAdmin } = useAdminAuth()
  const preTransactionInquiries = useState<AdminInquiryItem[]>(
    'hallopedia:admin:inquiries:list',
    () => [],
  )

  const pendingInquiriesCount = computed(
    () => preTransactionInquiries.value.filter((item) => item.status === 'WAITING_ADMIN').length,
  )

  function upsertInquiry(inquiry: AdminInquiryItem) {
    const idx = preTransactionInquiries.value.findIndex((item) => item.id === inquiry.id)
    if (idx === -1) {
      preTransactionInquiries.value = [inquiry, ...preTransactionInquiries.value]
      return
    }
    const nextList = [...preTransactionInquiries.value]
    nextList[idx] = inquiry
    preTransactionInquiries.value = nextList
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
          preTransactionInquiries.value = res.data
        }
        return preTransactionInquiries.value
      })
      .catch(() => preTransactionInquiries.value)
      .finally(() => {
        adminInquiriesInFlight = null
      })

    return adminInquiriesInFlight
  }

  async function replyAndResolveInquiry(inquiryId: string, replyText?: string) {
    try {
      const res = await apiFetch<AdminInquiryItem>(
        `/admin/inquiries/${encodeURIComponent(inquiryId)}`,
        {
          method: 'PATCH',
          body: replyText?.trim() ? { adminReply: replyText.trim() } : {},
        },
      )
      upsertInquiry(res.data)
      return { ok: true as const, inquiry: res.data }
    } catch (error) {
      return {
        ok: false as const,
        error:
          error instanceof ApiClientError
            ? error.message
            : 'Gagal memperbarui status pertanyaan.',
      }
    }
  }

  function applyAdminRealtimeInquiry(payload: RealtimeInquiryPayload) {
    upsertInquiry(payload.inquiry)
  }

  return {
    preTransactionInquiries,
    pendingInquiriesCount,
    hydratePreTransactionInquiries,
    replyAndResolveInquiry,
    applyAdminRealtimeInquiry,
    resetInquiries,
  }
}
