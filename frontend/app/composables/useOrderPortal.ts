import { computed, watch } from 'vue'
import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { orderTypingKey, useChatTyping } from '~/composables/useChatTyping'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'
import type {
  RealtimeChatMessagePayload,
  RealtimeChatReadPayload,
} from '~/composables/useRealtimeEvents'
import type { CatalogPackage, MediaAccount, OrderNotaDraft, PaymentScheme } from '~/data/catalog'
import {
  buildBriefApiPayload,
  buildCreateOrderRequestBody,
  toZeroTrustOrderItems,
  type ServerOrderQuote,
  type ServerRecreatedDraftPayload,
} from '~/data/order-api-payload'
import { appendDedupedChatMessage, applyChatReadReceipt } from '~/data/order-chat-sync'
import {
  applyPaymentExpiryIfDue,
  type CheckoutOrderInput,
  type CheckoutOrderResult,
  type OrderBriefSpec,
  type OrderChatMessage,
  type OrderRecord,
  type RecreateDraftResult,
} from '~/data/orders'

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
  const { clearRemoteTyping } = useChatTyping()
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

  function mutateOrderMessages(orderId: string, updater: (order: OrderRecord) => OrderRecord) {
    const cachedDetail = orderDetailsById.value[orderId]
    if (cachedDetail) {
      orderDetailsById.value = { ...orderDetailsById.value, [orderId]: updater(cachedDetail) }
    }
    const idx = allOrders.value.findIndex((item) => item.id === orderId)
    if (idx !== -1) {
      const nextList = [...allOrders.value]
      nextList[idx] = updater(nextList[idx]!)
      allOrders.value = nextList
    }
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

    if (ordersHydrationInFlight && !forceReload) return ordersHydrationInFlight

    ordersHydrationInFlight = apiFetch<OrderRecord[]>('/orders', { query: { page: 1, limit: 50 } })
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

  async function fetchOrderQuote(draft: OrderNotaDraft, paymentScheme: PaymentScheme): Promise<ServerOrderQuote | null> {
    if (!import.meta.client || draft.items.length === 0) return null
    try {
      const res = await apiFetch<ServerOrderQuote>('/orders/quotes', {
        method: 'POST',
        body: { items: toZeroTrustOrderItems(draft.items), paymentScheme },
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
      const res = await apiFetch<OrderRecord>('/orders', { method: 'POST', body: built.body })
      upsertOrderDetail(res.data)
      activeHydratedCustomerId = res.data.customerId
      isOrdersHydrated.value = true
      clearOrderDraft()
      return { ok: true, order: res.data }
    } catch (error) {
      return { ok: false, error: toErrorMessage(error, 'Gagal membuat pesanan. Silakan periksa data Anda dan coba lagi.') }
    }
  }

  async function cancelCustomerOrder(orderId: string, reason?: string) {
    try {
      const res = await apiFetch<OrderRecord>(`/orders/${encodeURIComponent(orderId)}/cancellation`, {
        method: 'POST',
        body: { reason: (reason ?? '').trim() },
      })
      upsertOrderDetail(res.data)
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toErrorMessage(error, 'Gagal membatalkan pesanan saat ini.') }
    }
  }

  async function recreateDraftFromOrder(
    orderId: string,
    activeAccounts: readonly MediaAccount[],
    activePackages: readonly CatalogPackage[],
  ): Promise<RecreateDraftResult> {
    try {
      const res = await apiFetch<ServerRecreatedDraftPayload>(`/orders/${encodeURIComponent(orderId)}/recreations`, {
        method: 'POST',
        body: {},
      })
      const data = res.data
      saveOrderDraft({ items: data.draft.items, paymentScheme: data.draft.paymentScheme }, activeAccounts, activePackages)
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
      return { ok: false, error: toErrorMessage(error, 'Gagal memuat ulang nota pesanan kedaluwarsa.') }
    }
  }

  async function saveOrderBrief(orderId: string, brief: OrderBriefSpec) {
    try {
      const res = await apiFetch<OrderRecord>(`/orders/${encodeURIComponent(orderId)}/brief`, {
        method: 'PUT',
        body: buildBriefApiPayload(brief),
      })
      upsertOrderDetail(res.data)
      return { ok: true as const, order: res.data }
    } catch (error) {
      return { ok: false as const, error: toErrorMessage(error, 'Gagal menyimpan brief pesanan.') }
    }
  }

  async function sendOrderChatMessage(orderId: string, text: string) {
    const content = text.trim()
    if (!content) return { ok: false as const, error: 'Tulis isi pesan terlebih dahulu.' }
    try {
      const res = await apiFetch<{ conversationId: string; orderId: string; message: OrderChatMessage }>(
        `/orders/${encodeURIComponent(orderId)}/messages`,
        { method: 'POST', body: { content } },
      )
      mutateOrderMessages(orderId, (target) => appendDedupedChatMessage(target, res.data.message))
      return { ok: true as const, message: res.data.message }
    } catch (error) {
      return { ok: false as const, error: toErrorMessage(error, 'Gagal mengirim pesan ke Admin.') }
    }
  }

  async function markOrderMessagesAsRead(orderId: string): Promise<void> {
    const target = getCustomerOrderById(orderId)
    if (!target) return
    const hasUnread = target.messages.some((m) => m.senderRole === 'ADMIN' && !m.readByCustomer)
    if (!hasUnread) return
    try {
      await apiFetch(`/orders/${encodeURIComponent(orderId)}/messages/read`, {
        method: 'PATCH',
        body: {},
      })
      mutateOrderMessages(orderId, (order) => applyChatReadReceipt(order, 'CUSTOMER'))
    } catch {
      // Abaikan gangguan jaringan sementara pada mark-read
    }
  }

  async function sendOrderTyping(orderId: string, isTyping: boolean): Promise<void> {
    if (!import.meta.client || !orderId) return
    try {
      await apiFetch(`/orders/${encodeURIComponent(orderId)}/typing`, {
        method: 'POST',
        body: { isTyping },
        retryOn401: false,
      })
    } catch { /* ignore ephemeral typing failure */ }
  }

  function applyIncomingChatMessage(payload: RealtimeChatMessagePayload) {
    if (payload.message.senderRole === 'ADMIN') {
      clearRemoteTyping(orderTypingKey(payload.orderId))
    }
    const hasOrder = Boolean(orderDetailsById.value[payload.orderId]) || allOrders.value.some((o) => o.id === payload.orderId)
    if (!hasOrder) {
      void hydrateOrders(true)
      return
    }
    mutateOrderMessages(payload.orderId, (target) => appendDedupedChatMessage(target, payload.message))
  }

  function applyIncomingChatRead(payload: RealtimeChatReadPayload) {
    mutateOrderMessages(payload.orderId, (order) => applyChatReadReceipt(order, payload.readerRole))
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
    saveOrderBrief,
    sendOrderChatMessage,
    sendOrderTyping,
    markOrderMessagesAsRead,
    applyIncomingChatMessage,
    applyIncomingChatRead,
    cancelCustomerOrder,
    recreateDraftFromOrder,
  }
}
