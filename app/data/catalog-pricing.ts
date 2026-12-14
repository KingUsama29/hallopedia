import type {
  CatalogPackage,
  ContentFormat,
  DirectContentFormat,
  MediaAccount,
  PaymentScheme,
  PublicationStyle,
  ServiceType,
} from './catalog.ts'

export type OrderLineItem =
  | {
      id: string
      itemKind: 'A_LA_CARTE'
      contentFormat: DirectContentFormat
      publicationStyle: PublicationStyle
      selectedAccountIds: string[]
    }
  | {
      id: string
      itemKind: 'ALL_IN_BUNDLE'
      packageId: string
      packageSku: string
      contentFormat: DirectContentFormat
      publicationStyle: PublicationStyle
      selectedAccountIds: string[]
    }
  | {
      id: string
      itemKind: 'VISIT_PACKAGE'
      packageId: string
      packageSku: string
      selectedAccountIds: string[]
    }

export interface OrderNotaDraft {
  items: OrderLineItem[]
  paymentScheme: PaymentScheme
  totalPriceIdr: number
  payNowIdr: number
}

export interface ResolvedNotaAccountPrice {
  account: MediaAccount
  unitPriceIdr: number | null
}

export interface ResolvedNotaLineItem {
  id: string
  itemKind: OrderLineItem['itemKind']
  contentFormat: ContentFormat
  publicationStyle: PublicationStyle | null
  packageId: string | null
  packageSku: string | null
  label: string
  sublabel: string
  bonusMirroringNote: string | null
  accounts: ResolvedNotaAccountPrice[]
  subtotalIdr: number
}

export const CONTENT_FORMAT_LABELS: Record<ContentFormat, string> = {
  FEED_REELS: 'Feed / Reels',
  INSTASTORY: 'Instastory',
  VISIT_BUNDLE: 'Visit + Talent (Reels & Story)',
}

export const PUBLICATION_STYLE_LABELS: Record<PublicationStyle, string> = {
  SEPARATE: 'Post Sendiri',
  COLLAB: 'Collab',
}

export function getAccountFormatPrice(
  account: MediaAccount,
  format: DirectContentFormat,
): number | null {
  if (!account.isActive || !account.isSellable) return null
  const price = format === 'FEED_REELS'
    ? account.pricing.feedReelsPriceIdr
    : account.pricing.instastoryPriceIdr
  return typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : null
}

export function isAccountSellableForFormat(
  account: MediaAccount,
  format: DirectContentFormat,
): boolean {
  return getAccountFormatPrice(account, format) !== null
}

export function getSellableAccounts(
  accounts: readonly MediaAccount[],
  format?: DirectContentFormat,
): MediaAccount[] {
  return accounts.filter((acc) => {
    if (!acc.isActive || !acc.isSellable) return false
    if (format) return getAccountFormatPrice(acc, format) !== null
    return getAccountFormatPrice(acc, 'FEED_REELS') !== null || getAccountFormatPrice(acc, 'INSTASTORY') !== null
  })
}

export function calculatePayNowAmount(totalPriceIdr: number, paymentScheme: PaymentScheme): number {
  if (paymentScheme === 'DP') return Math.round(totalPriceIdr * 0.5)
  if (paymentScheme === 'FULL') return totalPriceIdr
  return 0
}

function findPackageByRef(
  packages: readonly CatalogPackage[],
  packageId?: string | null,
  packageSku?: string | null,
): CatalogPackage | null {
  return (
    packages.find(
      (pkg) =>
        (packageId && pkg.id === packageId) ||
        (packageSku && pkg.sku === packageSku),
    ) ?? null
  )
}

export function resolveNotaLineItems(
  items: readonly OrderLineItem[],
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): ResolvedNotaLineItem[] {
  const accountMap = new Map(accounts.filter((a) => a.isActive).map((a) => [a.id, a]))
  const resolved: ResolvedNotaLineItem[] = []

  for (const item of items) {
    if (item.itemKind === 'A_LA_CARTE') {
      const uniqueIds = Array.from(new Set(item.selectedAccountIds))
      const matched: ResolvedNotaAccountPrice[] = []
      let subtotal = 0
      for (const id of uniqueIds) {
        const acc = accountMap.get(id)
        if (!acc) continue
        const price = getAccountFormatPrice(acc, item.contentFormat)
        if (price === null) continue
        matched.push({ account: acc, unitPriceIdr: price })
        subtotal += price
      }
      if (matched.length === 0) continue

      const formatLabel = CONTENT_FORMAT_LABELS[item.contentFormat]
      const styleLabel = matched.length > 1 ? ` · ${PUBLICATION_STYLE_LABELS[item.publicationStyle]}` : ''
      resolved.push({
        id: item.id,
        itemKind: 'A_LA_CARTE',
        contentFormat: item.contentFormat,
        publicationStyle: item.publicationStyle,
        packageId: null,
        packageSku: null,
        label: matched.length === 1
          ? `1x ${formatLabel} — ${matched[0]!.account.handle}`
          : `${formatLabel} Satuan (${matched.length} Akun)`,
        sublabel: `Tarif Satuan${styleLabel}`,
        bonusMirroringNote: null,
        accounts: matched,
        subtotalIdr: subtotal,
      })
      continue
    }

    if (item.itemKind === 'ALL_IN_BUNDLE') {
      const pkg = findPackageByRef(packages, item.packageId, item.packageSku)
      if (!pkg || pkg.pricingStrategy !== 'PICK_N_BUNDLE') continue
      const format = pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS'
      const uniqueIds = Array.from(new Set(item.selectedAccountIds))
      const matched: ResolvedNotaAccountPrice[] = []
      for (const id of uniqueIds) {
        const acc = accountMap.get(id)
        if (!acc || !isAccountSellableForFormat(acc, format)) continue
        matched.push({ account: acc, unitPriceIdr: null })
      }
      if (matched.length !== pkg.requiredAccountCount) continue

      resolved.push({
        id: item.id,
        itemKind: 'ALL_IN_BUNDLE',
        contentFormat: format,
        publicationStyle: item.publicationStyle,
        packageId: pkg.id,
        packageSku: pkg.sku,
        label: pkg.name,
        sublabel: `Bundel ${pkg.requiredAccountCount} Akun · ${PUBLICATION_STYLE_LABELS[item.publicationStyle]}`,
        bonusMirroringNote: pkg.bonusMirroringNote ?? null,
        accounts: matched,
        subtotalIdr: pkg.priceIdr,
      })
      continue
    }

    const pkg = findPackageByRef(packages, item.packageId, item.packageSku)
    if (!pkg || pkg.serviceType !== 'VISIT_PRODUCTION') continue
    const targetIds = pkg.allowCustomAccounts
      ? Array.from(new Set(item.selectedAccountIds))
      : pkg.includedAccountIds
    const matched: ResolvedNotaAccountPrice[] = []
    for (const id of targetIds) {
      const acc = accountMap.get(id)
      if (!acc) continue
      matched.push({ account: acc, unitPriceIdr: null })
    }
    if (matched.length === 0) continue

    resolved.push({
      id: item.id,
      itemKind: 'VISIT_PACKAGE',
      contentFormat: 'VISIT_BUNDLE',
      publicationStyle: null,
      packageId: pkg.id,
      packageSku: pkg.sku,
      label: pkg.name,
      sublabel: pkg.reachHeadline ?? `${matched.length} Akun Resmi`,
      bonusMirroringNote: pkg.bonusMirroringNote ?? null,
      accounts: matched,
      subtotalIdr: pkg.priceIdr,
    })
  }

  return resolved
}

export function normalizeNotaDraft(
  draft: Pick<OrderNotaDraft, 'items' | 'paymentScheme'>,
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): OrderNotaDraft {
  const paymentScheme: PaymentScheme =
    draft.paymentScheme === 'FULL' || draft.paymentScheme === 'DP' || draft.paymentScheme === 'INVOICE'
      ? draft.paymentScheme
      : 'FULL'

  const resolved = resolveNotaLineItems(draft.items, accounts, packages)
  const normalizedItems: OrderLineItem[] = resolved.map((line) => {
    const ids = line.accounts.map((entry) => entry.account.id)
    if (line.itemKind === 'A_LA_CARTE') {
      return {
        id: line.id,
        itemKind: 'A_LA_CARTE',
        contentFormat: line.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
        publicationStyle: line.publicationStyle ?? 'SEPARATE',
        selectedAccountIds: ids,
      }
    }
    if (line.itemKind === 'ALL_IN_BUNDLE') {
      return {
        id: line.id,
        itemKind: 'ALL_IN_BUNDLE',
        packageId: line.packageId!,
        packageSku: line.packageSku!,
        contentFormat: line.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
        publicationStyle: line.publicationStyle ?? 'SEPARATE',
        selectedAccountIds: ids,
      }
    }
    return {
      id: line.id,
      itemKind: 'VISIT_PACKAGE',
      packageId: line.packageId!,
      packageSku: line.packageSku!,
      selectedAccountIds: ids,
    }
  })

  const totalPriceIdr = resolved.reduce((sum, line) => sum + line.subtotalIdr, 0)
  return {
    items: normalizedItems,
    paymentScheme,
    totalPriceIdr,
    payNowIdr: calculatePayNowAmount(totalPriceIdr, paymentScheme),
  }
}

export function isValidOrderNotaDraft(
  value: unknown,
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): value is OrderNotaDraft {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  const validScheme =
    candidate.paymentScheme === 'FULL' ||
    candidate.paymentScheme === 'DP' ||
    candidate.paymentScheme === 'INVOICE'
  if (!validScheme || !Array.isArray(candidate.items) || candidate.items.length === 0) return false

  for (const rawItem of candidate.items) {
    if (!rawItem || typeof rawItem !== 'object') return false
    const item = rawItem as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id.trim()) return false
    if (!Array.isArray(item.selectedAccountIds) || item.selectedAccountIds.length === 0) return false
    if (item.selectedAccountIds.some((id) => typeof id !== 'string')) return false
    if (
      item.itemKind !== 'A_LA_CARTE' &&
      item.itemKind !== 'ALL_IN_BUNDLE' &&
      item.itemKind !== 'VISIT_PACKAGE'
    ) {
      return false
    }
  }

  const normalized = normalizeNotaDraft(
    {
      items: candidate.items as OrderLineItem[],
      paymentScheme: candidate.paymentScheme as PaymentScheme,
    },
    accounts,
    packages,
  )
  return normalized.items.length === candidate.items.length && normalized.totalPriceIdr > 0
}

export function notaHasVisitItem(items: readonly OrderLineItem[]): boolean {
  return items.some((item) => item.itemKind === 'VISIT_PACKAGE')
}

export function deriveNotaServiceType(items: readonly OrderLineItem[]): ServiceType {
  return notaHasVisitItem(items) ? 'VISIT_PRODUCTION' : 'DIRECT_POST'
}

export function collectNotaUniqueAccountIds(
  items: readonly OrderLineItem[],
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): string[] {
  const resolved = resolveNotaLineItems(items, accounts, packages)
  return Array.from(new Set(resolved.flatMap((line) => line.accounts.map((a) => a.account.id))))
}

export function buildNotaSummaryTitle(
  items: readonly OrderLineItem[],
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): string {
  const resolved = resolveNotaLineItems(items, accounts, packages)
  if (resolved.length === 0) return 'Nota Pesanan Hallopedia'
  if (resolved.length === 1) return resolved[0]!.label
  return `${resolved[0]!.label} + ${resolved.length - 1} Item Lainnya`
}
