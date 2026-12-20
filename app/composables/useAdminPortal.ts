import { computed } from 'vue'
import {
  buildAdminConversationThreads,
  buildPreviewSeedOrders,
  computeAdminAnalytics,
  countOrderUnreadByAdmin,
} from '~/data/admin-analytics'
import {
  formatCurrentClock,
  loadStoredAdminInquiries,
  persistAdminInquiries,
  type AdminInquiryItem,
} from '~/data/assistant-widget'
import { applyPreviewAdminAction, type AdminPreviewAction } from '~/data/order-chat-preview'
import { applyOrderCancellation, applyPreviewInvoiceAction } from '~/data/order-dashboard'
import { applyPaymentExpiryIfDue, type OrderRecord } from '~/data/orders'
import { normalizeStoredOrderRecord } from '~/data/order-workspace'
import type { CatalogPackage, MediaAccount } from '~/data/catalog'

const ORDERS_STORAGE_KEY = 'hallopedia:customer-orders:v1'

function isValidOrderRecord(value: unknown): value is OrderRecord {
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  return (
    typeof c.id === 'string' &&
    typeof c.orderCode === 'string' &&
    typeof c.customerId === 'string' &&
    typeof c.sourceName === 'string' &&
    (c.serviceType === 'DIRECT_POST' || c.serviceType === 'VISIT_PRODUCTION') &&
    typeof c.status === 'string' &&
    Array.isArray(c.accountsSnapshot) &&
    !!c.paymentSummary &&
    typeof c.paymentSummary === 'object'
  )
}

export function useAdminPortal() {
  const allOrders = useState<OrderRecord[]>('hallopedia:orders:list', () => [])
  const isOrdersHydrated = useState<boolean>('hallopedia:orders:hydrated', () => false)
  const preTransactionInquiries = useState<AdminInquiryItem[]>('hallopedia:assistant:inquiries', () => [])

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
  const globalAnalytics = computed(() => computeAdminAnalytics(allOrders.value))

  function persistOrders() {
    if (!import.meta.client) return
    try {
      window.localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(allOrders.value))
    } catch {
      // Abaikan jika browser membatasi localStorage
    }
  }

  function hydratePreTransactionInquiries() {
    if (!import.meta.client) return
    preTransactionInquiries.value = loadStoredAdminInquiries()
  }

  function syncExpiredOrders(): boolean {
    if (allOrders.value.length === 0) return false
    let changed = false
    const nextList = allOrders.value.map((order) => {
      const evaluated = applyPaymentExpiryIfDue(order)
      if (evaluated !== order) changed = true
      return evaluated
    })
    if (changed) {
      allOrders.value = nextList
      persistOrders()
    }
    return changed
  }

  function hydrateAdminOrders(forceReload: boolean = false) {
    if (!import.meta.client) return
    hydratePreTransactionInquiries()
    if (isOrdersHydrated.value && !forceReload) {
      syncExpiredOrders()
      return
    }
    try {
      const raw = window.localStorage.getItem(ORDERS_STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(isValidOrderRecord)
          const normalized = valid.map(normalizeStoredOrderRecord)
          allOrders.value = normalized
          if (normalized.some((item, i) => item.status !== valid[i]?.status)) {
            persistOrders()
          }
        }
      }
    } catch {
      allOrders.value = []
    } finally {
      isOrdersHydrated.value = true
    }
  }

  function getOrderById(orderId: string): OrderRecord | null {
    hydrateAdminOrders()
    return allOrders.value.find((order) => order.id === orderId) ?? null
  }

  function replaceOrder(orderId: string, nextOrder: OrderRecord): OrderRecord {
    const idx = allOrders.value.findIndex((o) => o.id === orderId)
    if (idx === -1) return nextOrder
    const nextList = [...allOrders.value]
    nextList[idx] = nextOrder
    allOrders.value = nextList
    persistOrders()
    return nextOrder
  }

  function runOrderAdminAction(
    orderId: string,
    action: AdminPreviewAction,
  ): { ok: true; order: OrderRecord } | { ok: false; error: string } {
    const target = getOrderById(orderId)
    if (!target) return { ok: false, error: 'Pesanan tidak ditemukan.' }
    const res = applyPreviewAdminAction(target, action)
    if (!res.ok) return res
    replaceOrder(orderId, res.order)
    return res
  }

  function approveOrderInvoice(
    orderId: string,
    dueDateIso?: string | null,
  ): { ok: true; order: OrderRecord } | { ok: false; error: string } {
    const target = getOrderById(orderId)
    if (!target) return { ok: false, error: 'Pesanan tidak ditemukan.' }
    const res = applyPreviewInvoiceAction(target, 'APPROVE', { dueDateIso })
    if (!res.ok) return res
    replaceOrder(orderId, res.order)
    return res
  }

  function settleOrderInvoice(
    orderId: string,
  ): { ok: true; order: OrderRecord } | { ok: false; error: string } {
    const target = getOrderById(orderId)
    if (!target) return { ok: false, error: 'Pesanan tidak ditemukan.' }
    const res = applyPreviewInvoiceAction(target, 'SETTLE')
    if (!res.ok) return res
    replaceOrder(orderId, res.order)
    return res
  }

  function rejectOrCancelOrder(
    orderId: string,
    reason?: string,
  ): { ok: true; order: OrderRecord } | { ok: false; error: string } {
    const target = getOrderById(orderId)
    if (!target) return { ok: false, error: 'Pesanan tidak ditemukan.' }
    const res = applyOrderCancellation(target, reason, { actor: 'ADMIN' })
    if (!res.ok) return res
    replaceOrder(orderId, res.order)
    return res
  }

  function replyToOrderChat(orderId: string, text: string) {
    const trimmed = text.trim()
    if (!trimmed) return { ok: false as const, error: 'Tulis isi balasan Admin terlebih dahulu.' }
    return runOrderAdminAction(orderId, { type: 'REPLY_CHAT', text: trimmed })
  }

  function markOrderCustomerMessagesRead(orderId: string) {
    return runOrderAdminAction(orderId, { type: 'MARK_CUSTOMER_MESSAGES_READ' })
  }

  function confirmOrderSchedule(
    orderId: string,
    payload: { date?: string; timeWita?: string },
  ) {
    return runOrderAdminAction(orderId, {
      type: 'CONFIRM_SCHEDULE',
      date: payload.date,
      timeWita: payload.timeWita,
    })
  }

  function markOrderPublished(orderId: string, instagramUrl: string) {
    return runOrderAdminAction(orderId, {
      type: 'MARK_PUBLISHED',
      instagramUrl,
    })
  }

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

  function loadPreviewSeedOrders(
    accounts: readonly MediaAccount[],
    packages: readonly CatalogPackage[],
  ): number {
    hydrateAdminOrders()
    const seeded = buildPreviewSeedOrders(accounts, packages)
    if (seeded.length === 0) return 0
    allOrders.value = [...seeded, ...allOrders.value]
    persistOrders()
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
