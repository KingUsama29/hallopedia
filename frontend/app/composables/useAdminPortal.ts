import { computed, watch } from 'vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { useAdminInquiries } from '~/composables/useAdminInquiries'
import { ApiClientError, useApiClient, type ApiFieldError } from '~/composables/useApiClient'
import { orderTypingKey, useChatTyping } from '~/composables/useChatTyping'
import type {
  RealtimeChatMessagePayload,
  RealtimeChatReadPayload,
} from '~/composables/useRealtimeEvents'
import {
  buildAdminConversationThreads,
  computeAdminAnalytics,
  countOrderUnreadByAdmin,
  type AdminAnalyticsSummary,
} from '~/data/admin-analytics'
import { appendDedupedChatMessage, applyChatReadReceipt } from '~/data/order-chat-sync'
import { applyPaymentExpiryIfDue, type OrderChatMessage, type OrderRecord } from '~/data/orders'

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
  const { clearRemoteTyping } = useChatTyping()
  const {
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
  } = useAdminInquiries()

  const allOrders = useState<OrderRecord[]>('hallopedia:admin:orders:list', () => [])
  const isOrdersHydrated = useState<boolean>('hallopedia:admin:orders:hydrated', () => false)
  const serverGlobalAnalytics = useState<AdminAnalyticsSummary | null>('hallopedia:admin:analytics:all', () => null)

  watch(
    () => currentAdmin.value?.id ?? null,
    (nextAdminId) => {
      if (nextAdminId !== activeAdminHydratedId) {
        allOrders.value = []
        serverGlobalAnalytics.value = null
        resetInquiries()
        isOrdersHydrated.value = nextAdminId === null
        activeAdminHydratedId = nextAdminId
      }
    },
  )

  const totalUnreadCustomerMessages = computed(() =>
    allOrders.value.reduce((sum, order) => sum + countOrderUnreadByAdmin(order), 0),
  )

  const totalInboxAttentionCount = computed(
    () => totalUnreadCustomerMessages.value + pendingInquiriesCount.value,
  )

  const conversationThreads = computed(() => buildAdminConversationThreads(allOrders.value))
  const globalAnalytics = computed(
    () => serverGlobalAnalytics.value ?? computeAdminAnalytics(allOrders.value),
  )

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

  function mutateOrderById(orderId: string, updater: (order: OrderRecord) => OrderRecord) {
    const idx = allOrders.value.findIndex((o) => o.id === orderId)
    if (idx === -1) return
    const nextList = [...allOrders.value]
    nextList[idx] = updater(nextList[idx]!)
    allOrders.value = nextList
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

  async function fetchAdminAnalytics(range: AdminAnalyticsRange = 'ALL'): Promise<AdminAnalyticsSummary | null> {
    if (!import.meta.client || !currentAdmin.value) return null
    try {
      const res = await apiFetch<AdminAnalyticsSummary>('/admin/analytics', { query: { range } })
      if (range === 'ALL') serverGlobalAnalytics.value = res.data
      return res.data
    } catch {
      return null
    }
  }

  async function hydrateAdminOrders(forceReload = false): Promise<OrderRecord[]> {
    if (!import.meta.client) return []
    clearLegacyAdminOrdersStorage()

    const adminId = currentAdmin.value?.id ?? null
    if (!adminId) {
      allOrders.value = []
      serverGlobalAnalytics.value = null
      resetInquiries()
      isOrdersHydrated.value = true
      activeAdminHydratedId = null
      return []
    }

    void hydratePreTransactionInquiries(forceReload)

    if (isOrdersHydrated.value && activeAdminHydratedId === adminId && !forceReload) {
      syncExpiredOrders()
      return allOrders.value
    }

    if (adminOrdersInFlight && !forceReload) return adminOrdersInFlight

    adminOrdersInFlight = apiFetch<OrderRecord[]>('/admin/orders', { query: { page: 1, limit: 50 } })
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

  async function resolveConversationIdForOrder(orderId: string): Promise<string | null> {
    const cached = getOrderById(orderId)
    if (cached?.conversationId) return cached.conversationId
    const refreshed = await fetchAdminOrderById(orderId)
    return refreshed?.conversationId ?? null
  }

  async function approveOrderInvoice(orderId: string, dueDateIso?: string | null) {
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/invoice`, {
        method: 'PATCH',
        body: { action: 'APPROVE', dueAt: dueDateIso?.trim() || null },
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

  async function sendOrderInvoiceReminder(orderId: string, note?: string) {
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/invoice/reminder`, {
        method: 'POST',
        body: note?.trim() ? { note: note.trim() } : {},
      })
      upsertOrder(res.data)
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal mengirim pengingat jatuh tempo Invoice.') }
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
        return { ok: false, error: error.message, isConflict: true, conflicts: error.errors }
      }
      return { ok: false, error: toAdminErrorMessage(error, 'Gagal mengonfirmasi jadwal WITA.') }
    }
  }

  async function markOrderPublished(
    orderId: string,
    payload:
      | string
      | {
          instagramUrl?: string
          slotPermalinks?: Array<{ scheduleId: string; instagramUrl: string }>
        },
  ) {
    const body =
      typeof payload === 'string'
        ? { instagramUrl: payload.trim() }
        : {
            ...(payload.instagramUrl?.trim() ? { instagramUrl: payload.instagramUrl.trim() } : {}),
            ...(payload.slotPermalinks?.length
              ? {
                  slotPermalinks: payload.slotPermalinks.map((entry) => ({
                    scheduleId: entry.scheduleId,
                    instagramUrl: entry.instagramUrl.trim(),
                  })),
                }
              : {}),
          }
    try {
      const res = await apiFetch<OrderRecord>(`/admin/orders/${encodeURIComponent(orderId)}/publication`, {
        method: 'PATCH',
        body,
      })
      upsertOrder(res.data)
      void fetchAdminAnalytics('ALL')
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal menandai pesanan sudah tayang.') }
    }
  }

  async function replyToOrderChat(orderId: string, text: string) {
    const content = text.trim()
    if (!content) return { ok: false as const, error: 'Tulis isi balasan Admin terlebih dahulu.' }
    const conversationId = await resolveConversationIdForOrder(orderId)
    if (!conversationId) return { ok: false as const, error: 'Utas percakapan pesanan tidak ditemukan.' }
    try {
      const res = await apiFetch<{ conversationId: string; orderId: string; message: OrderChatMessage }>(
        `/admin/conversations/${encodeURIComponent(conversationId)}/messages`,
        { method: 'POST', body: { content } },
      )
      mutateOrderById(orderId, (target) => appendDedupedChatMessage(target, res.data.message))
      return { ok: true as const, message: res.data.message }
    } catch (error) {
      return { ok: false as const, error: toAdminErrorMessage(error, 'Gagal mengirim balasan Admin.') }
    }
  }

  async function markOrderCustomerMessagesRead(orderId: string): Promise<void> {
    const target = getOrderById(orderId)
    if (target && countOrderUnreadByAdmin(target) === 0) return
    const conversationId = await resolveConversationIdForOrder(orderId)
    if (!conversationId) return
    try {
      await apiFetch(`/admin/conversations/${encodeURIComponent(conversationId)}/read`, {
        method: 'PATCH',
        body: {},
      })
      mutateOrderById(orderId, (order) => applyChatReadReceipt(order, 'ADMIN'))
    } catch {
      // Abaikan gangguan jaringan sementara pada mark-read
    }
  }

  async function sendAdminConversationTyping(conversationId: string, isTyping: boolean): Promise<void> {
    if (!import.meta.client || !conversationId) return
    try {
      await apiFetch(`/admin/conversations/${encodeURIComponent(conversationId)}/typing`, {
        method: 'POST',
        body: { isTyping },
        retryOn401: false,
      })
    } catch { /* ignore ephemeral typing failure */ }
  }

  async function sendOrderAdminTyping(orderId: string, isTyping: boolean): Promise<void> {
    const convId = getOrderById(orderId)?.conversationId
    if (!convId) return
    await sendAdminConversationTyping(convId, isTyping)
  }

  function applyAdminRealtimeChatMessage(payload: RealtimeChatMessagePayload) {
    if (payload.message.senderRole === 'CUSTOMER') clearRemoteTyping(orderTypingKey(payload.orderId))
    if (!getOrderById(payload.orderId)) { void fetchAdminOrderById(payload.orderId); return }
    mutateOrderById(payload.orderId, (target) => appendDedupedChatMessage(target, payload.message))
  }

  function applyAdminRealtimeChatRead(payload: RealtimeChatReadPayload) {
    mutateOrderById(payload.orderId, (order) => applyChatReadReceipt(order, payload.readerRole))
  }

  return {
    allOrders, isOrdersHydrated, preTransactionInquiries, pendingInquiriesCount,
    totalUnreadCustomerMessages, totalInboxAttentionCount, conversationThreads, globalAnalytics,
    hydrateAdminOrders, fetchAdminOrderById, fetchAdminAnalytics, hydratePreTransactionInquiries,
    syncExpiredOrders, getOrderById, approveOrderInvoice, settleOrderInvoice, sendOrderInvoiceReminder, rejectOrCancelOrder,
    replyToOrderChat, markOrderCustomerMessagesRead, sendOrderAdminTyping, sendAdminConversationTyping,
    confirmOrderSchedule, markOrderPublished, sendAdminInquiryMessage, markAdminInquiryRead,
    replyAndResolveInquiry, applyAdminRealtimeChatMessage, applyAdminRealtimeChatRead,
    applyAdminRealtimeInquiry, applyAdminRealtimeInquiryMessage, applyAdminRealtimeInquiryRead,
  }
}
