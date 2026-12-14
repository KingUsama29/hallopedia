import {
  CATALOG_PACKAGES,
  MEDIA_ACCOUNTS,
  isValidOrderNotaDraft,
  normalizeNotaDraft,
  type CatalogPackage,
  type MediaAccount,
  type OrderNotaDraft,
} from '~/data/catalog'

export interface DraftRecreateNotice {
  sourceOrderCode: string
  priceChanged: boolean
  previousTotalIdr: number
  nextTotalIdr: number
  droppedItemsCount: number
}

const STORAGE_KEY = 'hallopedia:order-draft:v2'
const LEGACY_STORAGE_KEY = 'hallopedia:order-draft:v1'

export function useOrderDraft() {
  const orderDraft = useState<OrderNotaDraft | null>(
    'hallopedia:order-draft',
    () => null,
  )
  const recreateNotice = useState<DraftRecreateNotice | null>(
    'hallopedia:order-draft:recreate-notice',
    () => null,
  )

  function setRecreateNotice(notice: DraftRecreateNotice | null) {
    recreateNotice.value = notice
  }

  function clearRecreateNotice() {
    recreateNotice.value = null
  }

  function hydrateOrderDraft(
    activeAccounts: readonly MediaAccount[] = MEDIA_ACCOUNTS,
    activePackages: readonly CatalogPackage[] = CATALOG_PACKAGES,
  ) {
    if (!import.meta.client) return
    try {
      window.sessionStorage.removeItem(LEGACY_STORAGE_KEY)
      const raw = window.sessionStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed: unknown = JSON.parse(raw)
      if (!isValidOrderNotaDraft(parsed, activeAccounts, activePackages)) {
        window.sessionStorage.removeItem(STORAGE_KEY)
        orderDraft.value = null
        return
      }
      orderDraft.value = normalizeNotaDraft(parsed, activeAccounts, activePackages)
    } catch {
      window.sessionStorage.removeItem(STORAGE_KEY)
      orderDraft.value = null
    }
  }

  function saveOrderDraft(
    draft: Pick<OrderNotaDraft, 'items' | 'paymentScheme'>,
    activeAccounts: readonly MediaAccount[] = MEDIA_ACCOUNTS,
    activePackages: readonly CatalogPackage[] = CATALOG_PACKAGES,
  ) {
    const normalized = normalizeNotaDraft(draft, activeAccounts, activePackages)
    if (normalized.items.length === 0 || normalized.totalPriceIdr <= 0) {
      clearOrderDraft()
      return
    }
    orderDraft.value = normalized
    if (!import.meta.client) return
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // Abaikan batasan kuota/mode privasi secara aman
    }
  }

  function clearOrderDraft() {
    orderDraft.value = null
    recreateNotice.value = null
    if (!import.meta.client) return
    try {
      window.sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      // Abaikan error akses storage
    }
  }

  return {
    orderDraft,
    recreateNotice,
    setRecreateNotice,
    clearRecreateNotice,
    hydrateOrderDraft,
    saveOrderDraft,
    clearOrderDraft,
  }
}
