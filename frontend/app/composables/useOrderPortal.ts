import { computed, watch } from 'vue'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'
import type { CatalogPackage, MediaAccount, OrderNotaDraft, PaymentScheme } from '~/data/catalog'
import {
  buildCreateOrderRequestBody,
  toZeroTrustOrderItems,
  type ServerOrderQuote,
  type ServerRecreatedDraftPayload,
} from '~/data/order-api-payload'
import {
  applyPreviewAdminAction,
  appendCustomerChatMessage,
  markAdminMessagesRead,
  type AdminPreviewAction,
} from '~/data/order-chat-preview'
import { applyPreviewInvoiceAction, type InvoicePreviewAction } from '~/data/order-dashboard'
import {
  applyPaymentExpiryIfDue,
  applySimulatedMidtransPayment,
  type CheckoutOrderInput,
  type CheckoutOrderResult,
  type OrderBriefSpec,
  type OrderMaterialItem,
  type OrderRecord,
  type PaymentChannel,
  type RecreateDraftResult,
} from '~/data/orders'
import { applyOrderBriefSubmission } from '~/data/order-workspace'

export type { ServerOrderQuote }

const LEGACY_ORDERS_STORAGE_KEY = 'hallopedia:customer-orders:v1'

let ordersHydrationInFlight: Promise<OrderRecord[]> | null = null
let activeHydratedCustomerId: string | null = null
let legacyStorageCleaned = false

function toErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback
}

function clearLegacyOrdersLocalStorage() {
  if (!import.meta.client || legacyStorageCleaned) return
  legacyStorageCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_ORDERS_STORAGE_KEY)
  } catch {
    // Abaikan jika browser membatasi akses storage
  }
}

export function useOrderPortal() {
  const { apiFetch } = useApiClient()
  const allOrders = useState<OrderRecord[]>('hallopedia:orders:list', () => [])
  const orderDetailsById = useState<Record<string, OrderRecord>>('hallopedia:orders:details', () => ({}))
  const isOrdersHydrated = useState<boolean>('hallopedia:orders:hydrated', () => false)

  const { currentCustomer } = useCustomerAuth()
  const { saveOrderDraft, clearOrderDraft, setRecreateNotice } = useOrderDraft()

  watch(
    () => currentCustomer.value?.id ?? null,
    (nextId) => {
      if (nextId !== activeHydratedCustomerId) {
        allOrders.value = []
        orderDetailsById.value = {}
        isOrdersHydrated.value = nextId === null
        activeHydratedCustomerId = nextId
      }
    },
  )

  const customerOrders = computed<OrderRecord[]>(() => {
    const customerId = currentCustomer.value?.id
    if (!customerId) return []
    return allOrders.value.filter((order) => order.customerId === customerId)
  })

  const totalUnreadMessages = computed(() =>
    customerOrders.value.reduce(
      (sum, order) =>
        sum + order.messages.filter((m) => m.senderRole === 'ADMIN' && !m.readByCustomer).length,
      0,
    ),
  )

  function upsertOrderInState(order: OrderRecord) {
    const idx = allOrders.value.findIndex((item) => item.id === order.id)
    if (idx === -1) {
      allOrders.value = [order, ...allOrders.value]
      return
    }
    const nextList = [...allOrders.value]
    nextList[idx] = order
    allOrders.value = nextList
  }

  function upsertOrderDetail(order: OrderRecord) {
    orderDetailsById.value = { ...orderDetailsById.value, [order.id]: order }
    upsertOrderInState(order)
  }

  function syncExpiredOrders(): boolean {
    let changed = false
    if (allOrders.value.length > 0) {
      const nextList = allOrders.value.map((order) => {
        const evaluated = applyPaymentExpiryIfDue(order)
        if (evaluated !== order) changed = true
        return evaluated
      })
      if (changed) allOrders.value = nextList
    }
    const detailEntries = Object.entries(orderDetailsById.value)
    if (detailEntries.length > 0) {
      let detailChanged = false
      const nextDetails: Record<string, OrderRecord> = {}
      for (const [id, order] of detailEntries) {
        const evaluated = applyPaymentExpiryIfDue(order)
        if (evaluated !== order) detailChanged = true
        nextDetails[id] = evaluated
      }
      if (detailChanged) {
        orderDetailsById.value = nextDetails
        changed = true
      }
    }
    return changed
  }

  async function hydrateOrders(forceReload = false): Promise<OrderRecord[]> {
    if (!import.meta.client) return []
    clearLegacyOrdersLocalStorage()

    const customerId = currentCustomer.value?.id ?? null
    if (!customerId) {
      allOrders.value = []
      orderDetailsById.value = {}
      isOrdersHydrated.value = true
      activeHydratedCustomerId = null
      return []
    }

    if (isOrdersHydrated.value && activeHydratedCustomerId === customerId && !forceReload) {
      syncExpiredOrders()
      return customerOrders.value
    }

    if (ordersHydrationInFlight && !forceReload) {
      return ordersHydrationInFlight
    }

    ordersHydrationInFlight = apiFetch<OrderRecord[]>('/orders', {
      query: { page: 1, limit: 50 },
    })
      .then((res) => {
        if (currentCustomer.value?.id === customerId) {
          allOrders.value = res.data
          activeHydratedCustomerId = customerId
          const nextDetails = { ...orderDetailsById.value }
          let evicted = false
          for (const row of res.data) {
            const cached = nextDetails[row.id]
            if (!cached) continue
            const cachedUnread = cached.messages.filter((m) => m.senderRole === 'ADMIN' && !m.readByCustomer).length
            if (Date.parse(row.updatedAt) > Date.parse(cached.updatedAt) || row.status !== cached.status || row.messages.length !== cachedUnread) {
              delete nextDetails[row.id]
              evicted = true
            }
          }
          if (evicted) orderDetailsById.value = nextDetails
        }
        return allOrders.value
      })
      .catch(() => allOrders.value)
      .finally(() => {
        isOrdersHydrated.value = true
        ordersHydrationInFlight = null
      })

    return ordersHydrationInFlight
  }

  async function fetchOrderById(orderId: string): Promise<OrderRecord | null> {
    if (!import.meta.client || !orderId || !currentCustomer.value) return null
    clearLegacyOrdersLocalStorage()
    try {
      const res = await apiFetch<OrderRecord>(`/orders/${encodeURIComponent(orderId)}`)
      upsertOrderDetail(res.data)
      activeHydratedCustomerId = currentCustomer.value.id
      isOrdersHydrated.value = true
      return res.data
    } catch {
      isOrdersHydrated.value = true
      return null
    }
  }

  function getCustomerOrderById(orderId: string): OrderRecord | null {
    const customerId = currentCustomer.value?.id
    if (!customerId) return null
    const cachedDetail = orderDetailsById.value[orderId]
    if (cachedDetail && cachedDetail.customerId === customerId) return cachedDetail
    return allOrders.value.find((order) => order.id === orderId && order.customerId === customerId) ?? null
  }

  async function fetchOrderQuote(
    draft: OrderNotaDraft,
    paymentScheme: PaymentScheme,
  ): Promise<ServerOrderQuote | null> {
    if (!import.meta.client || draft.items.length === 0) return null
    try {
      const res = await apiFetch<ServerOrderQuote>('/orders/quotes', {
        method: 'POST',
        body: {
          items: toZeroTrustOrderItems(draft.items),
          paymentScheme,
        },
        retryOn401: false,
      })
      return res.data
    } catch {
      return null
    }
  }

  async function submitCheckoutOrder(
    input: CheckoutOrderInput,
    activeAccounts: readonly MediaAccount[],
    activePackages: readonly CatalogPackage[],
  ): Promise<CheckoutOrderResult> {
    const built = buildCreateOrderRequestBody(input, activeAccounts, activePackages)
    if (!built.ok) return built

    try {
      const res = await apiFetch<OrderRecord>('/orders', {
        method: 'POST',
        body: built.body,
      })
      upsertOrderDetail(res.data)
      activeHydratedCustomerId = res.data.customerId
      isOrdersHydrated.value = true
      clearOrderDraft()
      return { ok: true, order: res.data }
    } catch (error) {
      return {
        ok: false,
        error: toErrorMessage(error, 'Gagal membuat pesanan. Silakan periksa data Anda dan coba lagi.'),
      }
    }
  }

  async function cancelCustomerOrder(
    orderId: string,
    reason?: string,
  ): Promise<{ ok: true; order: OrderRecord } | { ok: false; error: string }> {
    try {
      const res = await apiFetch<OrderRecord>(`/orders/${encodeURIComponent(orderId)}/cancellation`, {
        method: 'POST',
        body: { reason: (reason ?? '').trim() },
      })
      upsertOrderDetail(res.data)
      return { ok: true, order: res.data }
    } catch (error) {
      return { ok: false, error: toErrorMessage(error, 'Gagal membatalkan pesanan saat ini.') }
    }
  }

  async function recreateDraftFromOrder(
    orderId: string,
    activeAccounts: readonly MediaAccount[],
    activePackages: readonly CatalogPackage[],
  ): Promise<RecreateDraftResult> {
    try {
      const res = await apiFetch<ServerRecreatedDraftPayload>(
        `/orders/${encodeURIComponent(orderId)}/recreations`,
        { method: 'POST', body: {} },
      )
      const data = res.data
      saveOrderDraft(
        { items: data.draft.items, paymentScheme: data.draft.paymentScheme },
        activeAccounts,
        activePackages,
      )
      setRecreateNotice({
        sourceOrderCode: data.sourceOrderCode,
        priceChanged: data.priceChanged,
        previousTotalIdr: data.previousTotalIdr,
        nextTotalIdr: data.nextTotalIdr,
        droppedItemsCount: data.droppedItemsCount,
      })
      return {
        ok: true,
        draft: data.draft,
        priceChanged: data.priceChanged,
        previousTotalIdr: data.previousTotalIdr,
        droppedItemsCount: data.droppedItemsCount,
      }
    } catch (error) {
      return {
        ok: false,
        error: toErrorMessage(error, 'Gagal memuat ulang nota pesanan kedaluwarsa.'),
      }
    }
  }

  // Stage 5-7 transitional in-memory UI preview helpers (replaced in Stages 5, 6, 7A)
  function applyLocalOrderResult(
    orderId: string,
    fn: (target: OrderRecord) => { ok: true; order: OrderRecord } | { ok: false; error: string },
  ) {
    const target = getCustomerOrderById(orderId)
    if (!target) return { ok: false as const, error: 'Pesanan tidak ditemukan pada akun aktif.' }
    const result = fn(target)
    if (result.ok) upsertOrderDetail(result.order)
    return result
  }

  function finalizePaymentPreview(
    orderId: string,
    channel: Exclude<PaymentChannel, 'INVOICE'>,
    outcome: 'SUCCESS' | 'PENDING',
  ): OrderRecord | null {
    const target = getCustomerOrderById(orderId)
    if (!target) return null
    const nextOrder = applySimulatedMidtransPayment(target, channel, outcome)
    if (nextOrder !== target) upsertOrderDetail(nextOrder)
    return nextOrder
  }

  function saveOrderBrief(
    orderId: string,
    payload: { brief: OrderBriefSpec; materials: readonly OrderMaterialItem[] },
  ) {
    return applyLocalOrderResult(orderId, (target) => applyOrderBriefSubmission(target, payload))
  }

  function sendOrderChatMessage(orderId: string, text: string) {
    return applyLocalOrderResult(orderId, (target) => appendCustomerChatMessage(target, text))
  }

  function markOrderMessagesAsRead(orderId: string): OrderRecord | null {
    const target = getCustomerOrderById(orderId)
    if (!target) return null
    const nextOrder = markAdminMessagesRead(target)
    if (nextOrder !== target) upsertOrderDetail(nextOrder)
    return nextOrder
  }

  function triggerPreviewAdminUpdate(orderId: string, action: AdminPreviewAction) {
    return applyLocalOrderResult(orderId, (target) => applyPreviewAdminAction(target, action))
  }

  function triggerPreviewInvoiceUpdate(orderId: string, action: InvoicePreviewAction) {
    return applyLocalOrderResult(orderId, (target) => applyPreviewInvoiceAction(target, action))
  }

  function triggerPreviewOrderExpiry(orderId: string) {
    return applyLocalOrderResult(orderId, (target) => {
      const expired = applyPaymentExpiryIfDue(target, Date.now(), { force: true })
      if (expired === target) {
        return {
          ok: false,
          error: 'Hanya pesanan Midtrans yang belum dibayar yang dapat kedaluwarsa otomatis.',
        }
      }
      return { ok: true, order: expired }
    })
  }

  return {
    customerOrders,
    isOrdersHydrated,
    totalUnreadMessages,
    hydrateOrders,
    fetchOrderById,
    fetchOrderQuote,
    upsertOrderDetail,
    syncExpiredOrders,
    getCustomerOrderById,
    submitCheckoutOrder,
    finalizePaymentPreview,
    saveOrderBrief,
    sendOrderChatMessage,
    markOrderMessagesAsRead,
    triggerPreviewAdminUpdate,
    cancelCustomerOrder,
    triggerPreviewInvoiceUpdate,
    triggerPreviewOrderExpiry,
    recreateDraftFromOrder,
  }
}
