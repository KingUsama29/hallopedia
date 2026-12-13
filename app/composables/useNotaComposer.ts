import { computed, type Ref } from 'vue'
import {
  applySwitchItemsToAlaCarte,
  evaluateSmartSavings,
  isAccountSellableForFormat,
  resolveNotaLineItems,
  type CatalogPackage,
  type DirectContentFormat,
  type MediaAccount,
  type OrderLineItem,
  type PaymentScheme,
  type PublicationStyle,
  type SmartSavingsSuggestion,
} from '~/data/catalog'
import { useOrderDraft } from '~/composables/useOrderDraft'

function makeItemId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function useNotaComposer(options: {
  accounts: Ref<readonly MediaAccount[]>
  packages: Ref<readonly CatalogPackage[]>
}) {
  const { orderDraft, hydrateOrderDraft, saveOrderDraft, clearOrderDraft } = useOrderDraft()

  const items = computed<readonly OrderLineItem[]>(() => orderDraft.value?.items ?? [])
  const paymentScheme = computed<PaymentScheme>(() => orderDraft.value?.paymentScheme ?? 'FULL')

  const resolvedLines = computed(() =>
    resolveNotaLineItems(items.value, options.accounts.value, options.packages.value),
  )

  const savingsSuggestions = computed(() =>
    evaluateSmartSavings(items.value, options.accounts.value, options.packages.value),
  )

  const totalPriceIdr = computed(() => orderDraft.value?.totalPriceIdr ?? 0)
  const payNowIdr = computed(() => orderDraft.value?.payNowIdr ?? 0)
  const itemCount = computed(() => resolvedLines.value.length)

  function commit(nextItems: OrderLineItem[], nextScheme: PaymentScheme = paymentScheme.value) {
    if (nextItems.length === 0) {
      clearOrderDraft()
      return
    }
    saveOrderDraft(
      { items: nextItems, paymentScheme: nextScheme },
      options.accounts.value,
      options.packages.value,
    )
  }

  function isAlaCarteSelected(accountId: string, format: DirectContentFormat): boolean {
    return items.value.some(
      (item) =>
        item.itemKind === 'A_LA_CARTE' &&
        item.contentFormat === format &&
        item.selectedAccountIds.includes(accountId),
    )
  }

  function hasVisitPackageInNota(packageId: string): boolean {
    return items.value.some(
      (item) => item.itemKind === 'VISIT_PACKAGE' && item.packageId === packageId,
    )
  }

  function toggleAlaCarteAccount(accountId: string, format: DirectContentFormat) {
    const targetAcc = options.accounts.value.find((acc) => acc.id === accountId)
    if (!targetAcc || !isAccountSellableForFormat(targetAcc, format)) return

    const nextItems: OrderLineItem[] = items.value.map((item) => ({ ...item, selectedAccountIds: [...item.selectedAccountIds] }))
    const existingIdx = nextItems.findIndex(
      (item) => item.itemKind === 'A_LA_CARTE' && item.contentFormat === format,
    )

    if (existingIdx === -1) {
      nextItems.push({
        id: makeItemId(`alacarte-${format.toLowerCase()}`),
        itemKind: 'A_LA_CARTE',
        contentFormat: format,
        publicationStyle: 'SEPARATE',
        selectedAccountIds: [accountId],
      })
      commit(nextItems)
      return
    }

    const existing = nextItems[existingIdx]!
    if (existing.itemKind !== 'A_LA_CARTE') return
    const already = existing.selectedAccountIds.includes(accountId)
    const updatedIds = already
      ? existing.selectedAccountIds.filter((id) => id !== accountId)
      : [...existing.selectedAccountIds, accountId]

    if (updatedIds.length === 0) {
      nextItems.splice(existingIdx, 1)
    } else {
      nextItems[existingIdx] = { ...existing, selectedAccountIds: updatedIds }
    }
    commit(nextItems)
  }

  function upsertAllInBundle(params: {
    pkg: CatalogPackage
    selectedAccountIds: string[]
    publicationStyle: PublicationStyle
    editingItemId?: string | null
    replaceItemIds?: readonly string[]
  }) {
    const format: DirectContentFormat = params.pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS'
    const replaceSet = new Set(params.replaceItemIds ?? [])
    const baseItems = items.value
      .filter((item) => !replaceSet.has(item.id))
      .map((item) => ({ ...item, selectedAccountIds: [...item.selectedAccountIds] }))

    const newItem: OrderLineItem = {
      id: params.editingItemId || makeItemId(`allin-${params.pkg.sku.toLowerCase()}`),
      itemKind: 'ALL_IN_BUNDLE',
      packageId: params.pkg.id,
      packageSku: params.pkg.sku,
      contentFormat: format,
      publicationStyle: format === 'INSTASTORY' ? 'SEPARATE' : params.publicationStyle,
      selectedAccountIds: Array.from(new Set(params.selectedAccountIds)),
    }

    const editIdx = params.editingItemId
      ? baseItems.findIndex((item) => item.id === params.editingItemId)
      : -1

    if (editIdx !== -1) {
      baseItems[editIdx] = newItem
    } else {
      baseItems.push(newItem)
    }
    commit(baseItems)
  }

  function toggleVisitPackage(pkg: CatalogPackage) {
    if (pkg.serviceType !== 'VISIT_PRODUCTION') return
    const exists = items.value.some(
      (item) => item.itemKind === 'VISIT_PACKAGE' && item.packageId === pkg.id,
    )
    if (exists) {
      commit(items.value.filter((item) => !(item.itemKind === 'VISIT_PACKAGE' && item.packageId === pkg.id)))
      return
    }
    const nextItems: OrderLineItem[] = [
      ...items.value.map((item) => ({ ...item, selectedAccountIds: [...item.selectedAccountIds] })),
      {
        id: makeItemId(`visit-${pkg.sku.toLowerCase()}`),
        itemKind: 'VISIT_PACKAGE',
        packageId: pkg.id,
        packageSku: pkg.sku,
        selectedAccountIds: [...pkg.includedAccountIds],
      },
    ]
    commit(nextItems)
  }

  function removeLineItem(itemId: string) {
    commit(items.value.filter((item) => item.id !== itemId))
  }

  function removeAccountFromAlaCarte(itemId: string, accountId: string) {
    const nextItems: OrderLineItem[] = []
    for (const item of items.value) {
      if (item.id !== itemId || item.itemKind !== 'A_LA_CARTE') {
        nextItems.push({ ...item, selectedAccountIds: [...item.selectedAccountIds] })
        continue
      }
      const remaining = item.selectedAccountIds.filter((id) => id !== accountId)
      if (remaining.length > 0) {
        nextItems.push({ ...item, selectedAccountIds: remaining })
      }
    }
    commit(nextItems)
  }

  function setItemPublicationStyle(itemId: string, style: PublicationStyle) {
    const nextItems = items.value.map((item) => {
      if (item.id !== itemId || item.itemKind === 'VISIT_PACKAGE') {
        return { ...item, selectedAccountIds: [...item.selectedAccountIds] }
      }
      const nextStyle: PublicationStyle = item.contentFormat === 'INSTASTORY' ? 'SEPARATE' : style
      return { ...item, publicationStyle: nextStyle, selectedAccountIds: [...item.selectedAccountIds] }
    })
    commit(nextItems)
  }

  function setPaymentScheme(scheme: PaymentScheme) {
    if (items.value.length === 0) return
    commit(
      items.value.map((item) => ({ ...item, selectedAccountIds: [...item.selectedAccountIds] })),
      scheme,
    )
  }

  function replaceItemsWithAlaCarte(params: {
    contentFormat: DirectContentFormat
    selectedAccountIds: readonly string[]
    publicationStyle: PublicationStyle
    removeItemIds?: readonly string[]
  }) {
    const nextItems = applySwitchItemsToAlaCarte(items.value, {
      ...params,
      newItemId: makeItemId(`alacarte-${params.contentFormat.toLowerCase()}`),
    })
    commit(nextItems)
  }

  function applyDirectSavingsConversion(suggestion: SmartSavingsSuggestion): boolean {
    if (suggestion.direction === 'UPGRADE_TO_ALL_IN') {
      if (suggestion.missingSlotsCount > 0) return false
      const targetPkg = options.packages.value.find((p) => p.id === suggestion.targetPackageId)
      if (!targetPkg) return false
      const affectedFirst = items.value.find((item) => suggestion.affectedItemIds.includes(item.id))
      const style: PublicationStyle =
        suggestion.contentFormat === 'INSTASTORY'
          ? 'SEPARATE'
          : affectedFirst && affectedFirst.itemKind === 'A_LA_CARTE'
            ? affectedFirst.publicationStyle
            : 'SEPARATE'

      const replaceSet = new Set(suggestion.affectedItemIds)
      const nextItems: OrderLineItem[] = items.value
        .filter((item) => !replaceSet.has(item.id))
        .map((item) => ({ ...item, selectedAccountIds: [...item.selectedAccountIds] }))

      nextItems.push({
        id: makeItemId(`allin-${targetPkg.sku.toLowerCase()}`),
        itemKind: 'ALL_IN_BUNDLE',
        packageId: targetPkg.id,
        packageSku: targetPkg.sku,
        contentFormat: suggestion.contentFormat,
        publicationStyle: style,
        selectedAccountIds: [...suggestion.bundleAccountIds],
      })

      if (suggestion.remainderAccountIds.length > 0) {
        nextItems.push({
          id: makeItemId(`alacarte-${suggestion.contentFormat.toLowerCase()}`),
          itemKind: 'A_LA_CARTE',
          contentFormat: suggestion.contentFormat,
          publicationStyle: style,
          selectedAccountIds: [...suggestion.remainderAccountIds],
        })
      }

      commit(nextItems)
      return true
    }

    replaceItemsWithAlaCarte({
      contentFormat: suggestion.contentFormat,
      selectedAccountIds: suggestion.selectedAccountIds,
      publicationStyle: suggestion.publicationStyle,
      removeItemIds: [suggestion.sourceItemId],
    })
    return true
  }

  return {
    orderDraft,
    items,
    paymentScheme,
    resolvedLines,
    savingsSuggestions,
    totalPriceIdr,
    payNowIdr,
    itemCount,
    hydrateOrderDraft,
    clearOrderDraft,
    isAlaCarteSelected,
    hasVisitPackageInNota,
    toggleAlaCarteAccount,
    upsertAllInBundle,
    toggleVisitPackage,
    removeLineItem,
    removeAccountFromAlaCarte,
    setItemPublicationStyle,
    setPaymentScheme,
    replaceItemsWithAlaCarte,
    applyDirectSavingsConversion,
  }
}

