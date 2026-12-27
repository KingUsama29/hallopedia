import {
  CATALOG_PACKAGES,
  COLLAB_MAX_ACCOUNTS,
  COLLAB_MIN_ACCOUNTS,
  IG_COLLAB_MAX_ACCOUNTS,
  MEDIA_ACCOUNTS,
} from './catalog-fixtures.ts'
import {
  CONTENT_FORMAT_LABELS,
  PUBLICATION_STYLE_LABELS,
  buildNotaSummaryTitle,
  calculatePayNowAmount,
  collectNotaUniqueAccountIds,
  deriveNotaServiceType,
  getAccountFormatPrice,
  getSellableAccounts,
  isAccountSellableForFormat,
  isValidOrderNotaDraft,
  normalizeNotaDraft,
  notaHasVisitItem,
  resolveNotaLineItems,
  type OrderLineItem,
  type OrderNotaDraft,
  type ResolvedNotaAccountPrice,
  type ResolvedNotaLineItem,
} from './catalog-pricing.ts'
import {
  applySwitchItemsToAlaCarte,
  evaluateBundleVsAlaCarte,
  evaluateSmartSavings,
  type SmartSavingsSuggestion,
} from './catalog-savings.ts'

export {
  CATALOG_PACKAGES,
  COLLAB_MAX_ACCOUNTS,
  COLLAB_MIN_ACCOUNTS,
  CONTENT_FORMAT_LABELS,
  IG_COLLAB_MAX_ACCOUNTS,
  MEDIA_ACCOUNTS,
  PUBLICATION_STYLE_LABELS,
  applySwitchItemsToAlaCarte,
  buildNotaSummaryTitle,
  calculatePayNowAmount,
  collectNotaUniqueAccountIds,
  deriveNotaServiceType,
  evaluateBundleVsAlaCarte,
  evaluateSmartSavings,
  getAccountFormatPrice,
  getSellableAccounts,
  isAccountSellableForFormat,
  isValidOrderNotaDraft,
  normalizeNotaDraft,
  notaHasVisitItem,
  resolveNotaLineItems,
  type OrderLineItem,
  type OrderNotaDraft,
  type ResolvedNotaAccountPrice,
  type ResolvedNotaLineItem,
  type SmartSavingsSuggestion,
}

export type ServiceType = 'DIRECT_POST' | 'VISIT_PRODUCTION'
export type DirectContentFormat = 'FEED_REELS' | 'INSTASTORY'
export type ContentFormat = DirectContentFormat | 'VISIT_BUNDLE'
export type PublicationStyle = 'SEPARATE' | 'COLLAB'
export type DistributionMode = 'SINGLE_ACCOUNT' | 'COLLAB_POST' | 'SEPARATE_POSTS'
export type RegionalScope = string
export type PaymentScheme = 'FULL' | 'DP' | 'INVOICE'
export type PackagePricingStrategy = 'PICK_N_BUNDLE' | 'FIXED_PACKAGE' | 'CUSTOM_PER_ACCOUNT'
export type MediaPlatform = 'INSTAGRAM' | 'TIKTOK' | 'YOUTUBE'

export interface MediaAccountPricing {
  feedReelsPriceIdr: number | null
  instastoryPriceIdr: number | null
}

export interface MediaRecentPost {
  id: string
  permalink: string
  thumbnailUrl?: string | null
  mediaType: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'
  captionExcerpt?: string
  publishedAt: string
}

export interface MediaAccountMetrics {
  followersCount: number | null
  mediaCount: number | null
  syncedAt: string | null
}

export interface MediaAccount {
  id: string
  slug?: string
  name: string
  handle: string
  platform?: MediaPlatform
  profileUrl: string
  regionCode: string
  regionLabel: string
  monogram: string
  logoPath?: string
  isBuiltIn?: boolean
  isActive: boolean
  isSellable: boolean
  brandNote?: string
  pricing: MediaAccountPricing
  metrics?: MediaAccountMetrics
  recentPosts?: readonly MediaRecentPost[]
}

export interface RegionGroup {
  code: string
  label: string
  accountIds: string[]
}

export type PackageDeliverableSpec =
  | { serviceType: 'DIRECT_POST'; postFormats: ('FEED' | 'REELS' | 'STORY' | 'CAROUSEL')[]; includesRevision: boolean }
  | { serviceType: 'VISIT_PRODUCTION'; postFormats: ('REELS' | 'STORY' | 'FEED')[]; visitDurationHours: number; includesScriptAndEditing: true }

export interface CatalogPackage {
  id: string
  slug?: string
  sku: string
  badgeLabel: string
  name: string
  tagline: string
  pricingStrategy: 'PICK_N_BUNDLE' | 'FIXED_PACKAGE'
  serviceType: ServiceType
  contentFormat: ContentFormat
  regionalScope: RegionalScope
  regionalLabel: string
  includedAccountIds: string[]
  requiredAccountCount: number
  allowCustomAccounts: boolean
  priceIdr: number
  priceNote: string
  reachHeadline?: string
  bonusMirroringNote?: string
  deliverables: string[]
  spec: PackageDeliverableSpec
  paymentSchemes: PaymentScheme[]
  featured?: boolean
  isBuiltIn?: boolean
  isActive?: boolean
}

export const ALL_PAYMENT_SCHEMES: readonly PaymentScheme[] = ['FULL', 'DP', 'INVOICE']

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  DIRECT_POST: 'Publikasi Langsung',
  VISIT_PRODUCTION: 'Kunjungan Produksi (Visit)',
}

export const DISTRIBUTION_MODE_LABELS: Record<DistributionMode, string> = {
  SINGLE_ACCOUNT: 'Satuan',
  COLLAB_POST: 'Collab',
  SEPARATE_POSTS: 'Post Sendiri',
}

export const REGIONAL_SCOPE_LABELS: Record<string, string> = {
  SAMARINDA: 'Samarinda',
  BALIKPAPAN: 'Balikpapan',
  KALTIM_KALIMANTAN: 'Kaltim & Kalimantan',
  ALL_REGIONS: 'Bebas Pilih Akun',
}

export const PAYMENT_SCHEME_LABELS: Record<PaymentScheme, string> = {
  FULL: 'Penuh',
  DP: 'DP 50%',
  INVOICE: 'Invoice',
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatCompactIdr(amount: number): string {
  if (amount >= 1_000_000) {
    const jt = (amount / 1_000_000).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')
    return `${jt} jt`
  }
  if (amount >= 1_000) {
    return `${Math.round(amount / 1_000)}K`
  }
  return formatIdr(amount)
}

export function formatPaymentSchemes(schemes: readonly PaymentScheme[]): string {
  return schemes.map((scheme) => PAYMENT_SCHEME_LABELS[scheme]).join(' · ')
}

const ALLOWED_THUMBNAIL_HOST_SUFFIXES = [
  '.cdninstagram.com',
  '.fbcdn.net',
  '.supabase.co',
  '.supabase.in',
] as const

export function sanitizeExternalProfileUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim())
    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export function sanitizeInstagramPermalink(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim())
    const isIgHost = parsed.hostname === 'www.instagram.com' || parsed.hostname === 'instagram.com'
    return parsed.protocol === 'https:' && isIgHost ? parsed.toString() : null
  } catch {
    return null
  }
}

export function sanitizeMediaThumbnailUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (trimmed.startsWith('/images/') && !trimmed.startsWith('//')) return trimmed
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    const host = parsed.hostname.toLowerCase()
    const isTrustedCdn = ALLOWED_THUMBNAIL_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
    return isTrustedCdn ? parsed.toString() : null
  } catch {
    return null
  }
}

export function resolveAccountPlatformLabel(account: Pick<MediaAccount, 'platform'>): string {
  return account.platform ?? 'INSTAGRAM'
}

export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} jt`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} rb`
  return String(Math.round(value))
}

export function formatSyncedTimestamp(isoDate: string): string | null {
  const ts = Date.parse(isoDate)
  if (Number.isNaN(ts)) return null
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts))
}

export function getAccountsByIds(
  accountIds: readonly string[],
  accounts: readonly MediaAccount[] = MEDIA_ACCOUNTS,
): MediaAccount[] {
  const accountMap = new Map(accounts.map((account) => [account.id, account]))
  const resolved: MediaAccount[] = []
  for (const id of accountIds) {
    const found = accountMap.get(id)
    if (found) resolved.push(found)
  }
  return resolved
}

export function buildRegionGroups(
  accounts: readonly MediaAccount[] = MEDIA_ACCOUNTS,
  options: { sellableOnly?: boolean } = {},
): RegionGroup[] {
  const groupMap = new Map<string, RegionGroup>()
  for (const account of accounts) {
    if (!account.isActive) continue
    if (options.sellableOnly && !account.isSellable) continue
    const existing = groupMap.get(account.regionCode)
    if (existing) {
      existing.accountIds.push(account.id)
      continue
    }
    groupMap.set(account.regionCode, {
      code: account.regionCode,
      label: account.regionLabel || REGIONAL_SCOPE_LABELS[account.regionCode] || account.regionCode,
      accountIds: [account.id],
    })
  }
  return Array.from(groupMap.values())
}
