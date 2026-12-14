import type {
  CatalogPackage,
  DirectContentFormat,
  MediaAccount,
  PublicationStyle,
} from './catalog.ts'
import {
  CONTENT_FORMAT_LABELS,
  getAccountFormatPrice,
  resolveNotaLineItems,
  type OrderLineItem,
} from './catalog-pricing.ts'

export type SmartSavingsSuggestion =
  | {
      id: string
      direction: 'UPGRADE_TO_ALL_IN'
      contentFormat: DirectContentFormat
      targetPackageId: string
      targetPackageSku: string
      targetPackageName: string
      requiredAccountCount: number
      currentAccountIds: string[]
      bundleAccountIds: string[]
      remainderAccountIds: string[]
      missingSlotsCount: number
      currentPriceIdr: number
      targetPriceIdr: number
      savingsIdr: number
      affectedItemIds: string[]
      headline: string
      detail: string
      ctaLabel: string
    }
  | {
      id: string
      direction: 'SWITCH_TO_ALA_CARTE'
      contentFormat: DirectContentFormat
      sourceItemId: string
      sourcePackageName: string
      selectedAccountIds: string[]
      publicationStyle: PublicationStyle
      currentPriceIdr: number
      targetPriceIdr: number
      savingsIdr: number
      headline: string
      detail: string
      ctaLabel: string
    }

function formatRupiahInline(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function evaluateBundleVsAlaCarte(
  pkg: CatalogPackage,
  selectedAccountIds: readonly string[],
  accounts: readonly MediaAccount[],
): { alaCartePriceIdr: number; savingsVsBundleIdr: number; isAlaCarteCheaper: boolean } {
  const format: DirectContentFormat = pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS'
  const accountMap = new Map(accounts.map((a) => [a.id, a]))
  let alaCartePriceIdr = 0
  for (const id of new Set(selectedAccountIds)) {
    const acc = accountMap.get(id)
    if (!acc) continue
    const price = getAccountFormatPrice(acc, format)
    if (price !== null) alaCartePriceIdr += price
  }
  const savingsVsBundleIdr = pkg.priceIdr - alaCartePriceIdr
  return {
    alaCartePriceIdr,
    savingsVsBundleIdr,
    isAlaCarteCheaper: alaCartePriceIdr > 0 && savingsVsBundleIdr > 0,
  }
}

export function applySwitchItemsToAlaCarte(
  items: readonly OrderLineItem[],
  params: {
    contentFormat: DirectContentFormat
    selectedAccountIds: readonly string[]
    publicationStyle: PublicationStyle
    removeItemIds?: readonly string[]
    newItemId?: string
  },
): OrderLineItem[] {
  const removeSet = new Set((params.removeItemIds ?? []).filter(Boolean))
  const baseItems: OrderLineItem[] = items
    .filter((item) => !removeSet.has(item.id))
    .map((item) => ({ ...item, selectedAccountIds: [...item.selectedAccountIds] }))

  const uniqueNewIds = Array.from(new Set(params.selectedAccountIds))
  if (uniqueNewIds.length === 0) return baseItems

  const effectiveStyle: PublicationStyle =
    params.contentFormat === 'INSTASTORY' ? 'SEPARATE' : params.publicationStyle

  const existingIdx = baseItems.findIndex(
    (item) => item.itemKind === 'A_LA_CARTE' && item.contentFormat === params.contentFormat,
  )
  if (existingIdx !== -1) {
    const existing = baseItems[existingIdx]!
    if (existing.itemKind === 'A_LA_CARTE') {
      baseItems[existingIdx] = {
        ...existing,
        publicationStyle: effectiveStyle,
        selectedAccountIds: Array.from(new Set([...existing.selectedAccountIds, ...uniqueNewIds])),
      }
    }
    return baseItems
  }

  baseItems.push({
    id: params.newItemId ?? `alacarte-${params.contentFormat.toLowerCase()}-${Date.now().toString(36)}`,
    itemKind: 'A_LA_CARTE',
    contentFormat: params.contentFormat,
    publicationStyle: effectiveStyle,
    selectedAccountIds: uniqueNewIds,
  })
  return baseItems
}

export function evaluateSmartSavings(
  items: readonly OrderLineItem[],
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): SmartSavingsSuggestion[] {
  const resolved = resolveNotaLineItems(items, accounts, packages)
  const accountMap = new Map(accounts.filter((a) => a.isActive).map((a) => [a.id, a]))
  const suggestions: SmartSavingsSuggestion[] = []

  // Arah 1: Eceran lebih mahal daripada Paket Hemat All In (termasuk 4 akun -> All In 5 & 11–15 akun -> All In 10 + sisa termurah)
  for (const format of ['FEED_REELS', 'INSTASTORY'] as const) {
    const formatLines = resolved.filter(
      (line) => line.itemKind === 'A_LA_CARTE' && line.contentFormat === format,
    )
    if (formatLines.length === 0) continue

    const accountIds = Array.from(
      new Set(formatLines.flatMap((line) => line.accounts.map((entry) => entry.account.id))),
    )
    const currentPriceIdr = formatLines.reduce((sum, line) => sum + line.subtotalIdr, 0)
    const sortedByPriceDesc = [...accountIds].sort((a, b) => {
      const pa = accountMap.get(a) ? (getAccountFormatPrice(accountMap.get(a)!, format) ?? 0) : 0
      const pb = accountMap.get(b) ? (getAccountFormatPrice(accountMap.get(b)!, format) ?? 0) : 0
      return pb - pa
    })

    const formatBundles = packages.filter(
      (pkg) => pkg.pricingStrategy === 'PICK_N_BUNDLE' && pkg.contentFormat === format,
    )

    let bestCandidate: {
      pkg: CatalogPackage
      bundleIds: string[]
      remainderIds: string[]
      targetPriceIdr: number
      savingsIdr: number
      missingSlotsCount: number
    } | null = null

    for (const pkg of formatBundles) {
      let bundleIds: string[]
      let remainderIds: string[]
      let targetPriceIdr: number
      let missingSlotsCount: number

      if (accountIds.length <= pkg.requiredAccountCount) {
        bundleIds = [...accountIds]
        remainderIds = []
        targetPriceIdr = pkg.priceIdr
        missingSlotsCount = pkg.requiredAccountCount - accountIds.length
      } else {
        bundleIds = sortedByPriceDesc.slice(0, pkg.requiredAccountCount)
        remainderIds = sortedByPriceDesc.slice(pkg.requiredAccountCount)
        const remainderSum = remainderIds.reduce((sum, id) => {
          const acc = accountMap.get(id)
          return sum + (acc ? (getAccountFormatPrice(acc, format) ?? 0) : 0)
        }, 0)
        targetPriceIdr = pkg.priceIdr + remainderSum
        missingSlotsCount = 0
      }

      const savingsIdr = currentPriceIdr - targetPriceIdr
      if (savingsIdr <= 0) continue

      const isBetterTie =
        bestCandidate !== null &&
        savingsIdr === bestCandidate.savingsIdr &&
        (remainderIds.length < bestCandidate.remainderIds.length ||
          (remainderIds.length === bestCandidate.remainderIds.length &&
            missingSlotsCount < bestCandidate.missingSlotsCount))

      if (!bestCandidate || savingsIdr > bestCandidate.savingsIdr || isBetterTie) {
        bestCandidate = { pkg, bundleIds, remainderIds, targetPriceIdr, savingsIdr, missingSlotsCount }
      }
    }

    if (bestCandidate) {
      const { pkg, bundleIds, remainderIds, targetPriceIdr, savingsIdr, missingSlotsCount } = bestCandidate
      const formatText = CONTENT_FORMAT_LABELS[format]
      const remainderSum = targetPriceIdr - pkg.priceIdr

      const headline =
        remainderIds.length > 0
          ? `Hemat ${formatRupiahInline(savingsIdr)} (${pkg.badgeLabel} + ${remainderIds.length} Satuan)`
          : missingSlotsCount > 0
            ? `Hemat ${formatRupiahInline(savingsIdr)} + Bonus ${missingSlotsCount} Slot Akun`
            : `Hemat ${formatRupiahInline(savingsIdr)} dengan ${pkg.badgeLabel}`

      const detail =
        remainderIds.length > 0
          ? `${accountIds.length} akun ${formatText} satuan Anda total ${formatRupiahInline(currentPriceIdr)}. Masukkan ${pkg.requiredAccountCount} akun termahal ke ${pkg.name} (${formatRupiahInline(pkg.priceIdr)}) + ${remainderIds.length} akun sisa satuan (${formatRupiahInline(remainderSum)}) = ${formatRupiahInline(targetPriceIdr)}.`
          : missingSlotsCount > 0
            ? `${accountIds.length} akun ${formatText} satuan Anda total ${formatRupiahInline(currentPriceIdr)} — lebih mahal dari ${pkg.name} (${formatRupiahInline(pkg.priceIdr)}). Tambah ${missingSlotsCount} akun lagi dan bayar lebih murah.`
            : `${accountIds.length} akun ${formatText} satuan Anda total ${formatRupiahInline(currentPriceIdr)}. Ubah ke ${pkg.name} seharga ${formatRupiahInline(pkg.priceIdr)}.`

      const ctaLabel =
        remainderIds.length > 0
          ? 'OPTIMALKAN NOTA & HEMAT'
          : missingSlotsCount > 0
            ? `PILIH +${missingSlotsCount} AKUN & HEMAT`
            : 'BERALIH KE PAKET ALL IN'

      suggestions.push({
        id: `sav-upgrade-${format.toLowerCase()}-${pkg.id}`,
        direction: 'UPGRADE_TO_ALL_IN',
        contentFormat: format,
        targetPackageId: pkg.id,
        targetPackageSku: pkg.sku,
        targetPackageName: pkg.name,
        requiredAccountCount: pkg.requiredAccountCount,
        currentAccountIds: accountIds,
        bundleAccountIds: bundleIds,
        remainderAccountIds: remainderIds,
        missingSlotsCount,
        currentPriceIdr,
        targetPriceIdr,
        savingsIdr,
        affectedItemIds: formatLines.map((line) => line.id),
        headline,
        detail,
        ctaLabel,
      })
    }
  }

  // Arah 2: Paket All In ternyata lebih mahal daripada tarif satuan akun pilihannya
  for (const line of resolved) {
    if (line.itemKind !== 'ALL_IN_BUNDLE' || !line.packageId) continue
    const pkg = packages.find((p) => p.id === line.packageId || p.sku === line.packageSku)
    if (!pkg) continue
    const ids = line.accounts.map((entry) => entry.account.id)
    const comparison = evaluateBundleVsAlaCarte(pkg, ids, accounts)
    if (!comparison.isAlaCarteCheaper) continue

    suggestions.push({
      id: `sav-downgrade-${line.id}`,
      direction: 'SWITCH_TO_ALA_CARTE',
      contentFormat: pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
      sourceItemId: line.id,
      sourcePackageName: pkg.name,
      selectedAccountIds: ids,
      publicationStyle: line.publicationStyle ?? 'SEPARATE',
      currentPriceIdr: pkg.priceIdr,
      targetPriceIdr: comparison.alaCartePriceIdr,
      savingsIdr: comparison.savingsVsBundleIdr,
      headline: `Tarif Satuan Lebih Hemat ${formatRupiahInline(comparison.savingsVsBundleIdr)}`,
      detail: `${ids.length} akun pilihan Anda jika dihitung eceran hanya ${formatRupiahInline(comparison.alaCartePriceIdr)}, lebih hemat daripada ${pkg.name} (${formatRupiahInline(pkg.priceIdr)}).`,
      ctaLabel: 'UBAH KE TARIF SATUAN',
    })
  }

  return suggestions
}
