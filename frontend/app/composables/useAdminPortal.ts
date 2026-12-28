import { computed, watch } from 'vue'
import { ApiClientError, useApiClient, type ApiFieldError } from '~/composables/useApiClient'
import { useAdminAuth } from '~/composables/useAdminAuth'
import {
  buildAdminConversationThreads,
  buildPreviewSeedOrders,
  computeAdminAnalytics,
  countOrderUnreadByAdmin,
  type AdminAnalyticsSummary,
} from '~/data/admin-analytics'
import {
  formatCurrentClock,
  loadStoredAdminInquiries,
  persistAdminInquiries,
  type AdminInquiryItem,
} from '~/data/assistant-widget'
import { applyPreviewAdminAction, type AdminPreviewAction } from '~/data/order-chat-preview'
import { applyPaymentExpiryIfDue, type OrderRecord } from '~/data/orders'
import type { CatalogPackage, MediaAccount } from '~/data/catalog'

export type AdminAnalyticsRange = 'ALL' | 'TODAY' | '7D' | '30D' | '90D'

const LEGACY_ORDERS_STORAGE_KEY = 'hallopedia:customer-orders:v1'

let adminOrdersInFlight: Promise<OrderRecord[]> | null = null
let activeAdminHydratedId: string | null = null
let legacyAdminStorageCleaned = false

function toAdminErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback
}

function clearLegacyAdminOrdersStorage() {
  if (!import.meta.client || legacyAdminStorageCleaned) return
  legacyAdminStorageCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_ORDERS_STORAGE_KEY)
  } catch {
    // Abaikan jika browser membatasi akses storage
  }
}

export function useAdminPortal() {
  const { apiFetch } = useApiClient()
  const { currentAdmin } = useAdminAuth()
  const allOrders = useState<OrderRecord[]>('hallopedia:admin:orders:list', () => [])
  const isOrdersHydrated = useState<boolean>('hallopedia:admin:orders:hydrated', () => false)
  const serverGlobalAnalytics = useState<AdminAnalyticsSummary | null>('hallopedia:admin:analytics:all', () => null)
  const preTransactionInquiries = useState<AdminInquiryItem[]>('hallopedia:assistant:inquiries', () => [])

  watch(
    () => currentAdmin.value?.id ?? null,
    (nextAdminId) => {
      if (nextAdminId !== activeAdminHydratedId) {
        allOrders.value = []
        serverGlobalAnalytics.value = null
        isOrdersHydrated.value = nextAdminId === null
        activeAdminHydratedId = nextAdminId
      }
    },
  )

  const totalUnreadCustomerMessages = computed(() =>
    allOrders.value.reduce((sum, order) => sum + countOrderUnreadByAdmin(order), 0),
  )

  const pendingInquiriesCount = computed(
    () => preTransactionInquiries.value.filter((item) => item.status === 'WAITING_ADMIN').length,
  )

  const totalInboxAttentionCount = computed(
    () => totalUnreadCustomerMessages.value + pendingInquiriesCount.value,
  )

  const conversationThreads = computed(() => buildAdminConversationThreads(allOrders.value))
  const globalAnalytics = computed(
    () => serverGlobalAnalytics.value ?? computeAdminAnalytics(allOrders.value),
  )

  function hydratePreTransactionInquiries() {
    if (!import.meta.client) return
    preTransactionInquiries.value = loadStoredAdminInquiries()
  }

  function upsertOrder(nextOrder: OrderRecord): OrderRecord {
    const idx = allOrders.value.findIndex((o) => o.id === nextOrder.id)
    if (idx === -1) {
      allOrders.value = [nextOrder, ...allOrders.value]
      return nextOrder
    }
    const nextList = [...allOrders.value]
    nextList[idx] = nextOrder
    allOrders.value = nextList
    return nextOrder
  }

  function syncExpiredOrders(): boolean {
    if (allOrders.value.length === 0) return false
    let changed = false
    const nextList = allOrders.value.map((order) => {
      const evaluated = applyPaymentExpiryIfDue(order)
      if (evaluated !== order) changed = true
      return evaluated
    })
    if (changed) allOrders.value = nextList
    return changed
  }

  async function fetchAdminAnalytics(
    range: AdminAnalyticsRange = 'ALL',
  ): Promise<AdminAnalyticsSummary | null> {
    if (!import.meta.client || !currentAdmin.value) return null
    try {
      const res = await apiFetch<AdminAnalyticsSummary>('/admin/analytics', {
        query: { range },
      })
      if (range === 'ALL') serverGlobalAnalytics.value = res.data
      return res.data
    } catch {
      return null
    }
  }

  async function hydrateAdminOrders(forceReload: boolean = false): Promise<OrderRecord[]> {
    if (!import.meta.client) return []
    clearLegacyAdminOrdersStorage()
    hydratePreTransactionInquiries()

    const adminId = currentAdmin.value?.id ?? null
    if (!adminId) {
      allOrders.value = []
      serverGlobalAnalytics.value = null
      isOrdersHydrated.value = true
      activeAdminHydratedId = null
      return []
    }

    if (isOrdersHydrated.value && activeAdminHydratedId === adminId && !forceReload) {
      syncExpiredOrders()
      return allOrders.value
    }

    if (adminOrdersInFlight && !forceReload) return adminOrdersInFlight

    adminOrdersInFlight = apiFetch<OrderRecord[]>('/admin/orders', {
      query: { page: 1, limit: 50 },
    })
      .then((res) => {
        if (currentAdmin.value?.id === adminId) {
          allOrders.value = res.data
          activeAdminHydratedId = adminId
        }
        return allOrders.value
      })
      .catch(() => allOrders.value)
      .finally(() => {
        isOrdersHydrated.value = true
        adminOrdersInFlight = null
      })

    return adminOrdersInFlight
  }

  async function fetchAdminOrderById(orderId: string): Promise<OrderRecord | null> {
    if (!import.meta.client || !orderId || !currentAdmin.value) return null
    clearLegacyAdminOrdersStorage()
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}`)
      upsertOrder(res.data)
      activeAdminHydratedId = currentAdmin.value.id
      isOrdersHydrated.value = true
      return res.data
    } catch {
      isOrdersHydrated.value = true
      return null
    }
  }

  function getOrderById(orderId: string): OrderRecord | null {
    return allOrders.value.find((order) => order.id === orderId) ?? null
  }

  async function approveOrderInvoice(orderId: string, dueDateIso?: string | null) {
    try {
      const trimmedDue = dueDateIso?.trim() || null
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/invoice`, {
        method: 'PATCH',
        body: { action: 'APPROVE', dueAt: trimmedDue },
      })
      upsertOrder(res.data)
      void fetchAdminAnalytics('ALL')
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal menyetujui Invoice pesanan.') }
    }
  }

  async function settleOrderInvoice(orderId: string) {
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/invoice`, {
        method: 'PATCH',
        body: { action: 'SETTLE' },
      })
      upsertOrder(res.data)
      void fetchAdminAnalytics('ALL')
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal menandai pelunasan Invoice.') }
    }
  }

  async function rejectOrCancelOrder(orderId: string, reason?: string) {
    const target = getOrderById(orderId)
    const trimmedReason = (reason ?? '').trim()
    if (trimmedReason.length < 10) {
      return { ok: false as const, error: 'Alasan penolakan / pembatalan Admin wajib minimal 10 karakter.' }
    }

    const isInvoiceReview =
      target?.paymentSummary.scheme === 'INVOICE' && target.status === 'WAITING_INVOICE_APPROVAL'

    try {
      const res = isInvoiceReview
        ? await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/invoice`, {
            method: 'PATCH',
            body: { action: 'REJECT', reason: trimmedReason },
          })
        : await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/cancellation`, {
            method: 'POST',
            body: { reason: trimmedReason },
          })
      upsertOrder(res.data)
      void fetchAdminAnalytics('ALL')
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal membatalkan pesanan.') }
    }
  }

  async function confirmOrderSchedule(
    orderId: string,
    payload: { date?: string; timeWita?: string; force?: boolean; forceReason?: string },
  ): Promise<
    | { ok: true; order: OrderRecord }
    | { ok: false; error: string; isConflict?: boolean; conflicts?: ApiFieldError[] }
  > {
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/schedules`, {
        method: 'PATCH',
        body: {
          date: (payload.date ?? '').trim(),
          timeWita: (payload.timeWita ?? '').trim(),
          ...(payload.force ? { force: true, forceReason: (payload.forceReason ?? '').trim() } : {}),
        },
      })
      upsertOrder(res.data)
      void fetchAdminAnalytics('ALL')
      return { ok: true, order: res.data }
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'SCHEDULE_CONFLICT') {
        return {
          ok: false,
          error: error.message,
          isConflict: true,
          conflicts: error.errors,
        }
      }
      return { ok: false, error: toAdminErrorMessage(error, 'Gagal mengonfirmasi jadwal WITA.') }
    }
  }

  async function markOrderPublished(orderId: string, instagramUrl: string) {
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/publication`, {
        method: 'PATCH',
        body: { instagramUrl: instagramUrl.trim() },
      })
      upsertOrder(res.data)
      void fetchAdminAnalytics('ALL')
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal menandai pesanan sudah tayang.') }
    }
  }

  // Stage 7A transitional in-memory Live Chat / Pre-Inquiry helpers
  function runOrderAdminAction(orderId: string, action: AdminPreviewAction) {
    const target = getOrderById(orderId)
    if (!target) return { ok: false as const, error: 'Pesanan tidak ditemukan.' }
    const res = applyPreviewAdminAction(target, action)
    if (!res.ok) return res
    upsertOrder(res.order)
    return res
  }

  function replyToOrderChat(orderId: string, text: string) {
    const trimmed = text.trim()
    if (!trimmed) return { ok: false as const, error: 'Tulis isi balasan Admin terlebih dahulu.' }
    return runOrderAdminAction(orderId, { type: 'REPLY_CHAT', text: trimmed })
  }

  const markOrderCustomerMessagesRead = (orderId: string) =>
    runOrderAdminAction(orderId, { type: 'MARK_CUSTOMER_MESSAGES_READ' })

  function replyAndResolveInquiry(inquiryId: string, replyText?: string): boolean {
    hydratePreTransactionInquiries()
    const idx = preTransactionInquiries.value.findIndex((item) => item.id === inquiryId)
    if (idx === -1) return false
    const nextList = [...preTransactionInquiries.value]
    const current = nextList[idx]!
    nextList[idx] = {
      ...current,
      status: 'RESOLVED',
      adminReply: replyText?.trim() || current.adminReply || 'Sudah ditindaklanjuti oleh Admin Hallopedia.',
      resolvedAtLabel: formatCurrentClock(),
    }
    preTransactionInquiries.value = nextList
    persistAdminInquiries(nextList)
    return true
  }

  function loadPreviewSeedOrders(accounts: readonly MediaAccount[], packages: readonly CatalogPackage[]): number {
    const seeded = buildPreviewSeedOrders(accounts, packages)
    if (seeded.length === 0) return 0
    allOrders.value = [...seeded, ...allOrders.value]
    isOrdersHydrated.value = true
    return seeded.length
  }

  return {
    allOrders,
    isOrdersHydrated,
    preTransactionInquiries,
    pendingInquiriesCount,
    totalUnreadCustomerMessages,
    totalInboxAttentionCount,
    conversationThreads,
    globalAnalytics,
    hydrateAdminOrders,
    fetchAdminOrderById,
    fetchAdminAnalytics,
    hydratePreTransactionInquiries,
    syncExpiredOrders,
    getOrderById,
    approveOrderInvoice,
    settleOrderInvoice,
    rejectOrCancelOrder,
    replyToOrderChat,
    markOrderCustomerMessagesRead,
    confirmOrderSchedule,
    markOrderPublished,
    replyAndResolveInquiry,
    loadPreviewSeedOrders,
  }
}
