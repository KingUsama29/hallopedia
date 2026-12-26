import {
  CATALOG_PACKAGES,
  MEDIA_ACCOUNTS,
  REGIONAL_SCOPE_LABELS,
  getSellableAccounts,
  sanitizeExternalProfileUrl,
  type CatalogPackage,
  type ContentFormat,
  type MediaAccount,
  type PaymentScheme,
} from './catalog.ts'

export interface ManagedAccountFormInput {
  name: string
  handle: string
  profileUrl: string
  regionCode: string
  regionLabel?: string
  monogram?: string
  isActive: boolean
  isSellable: boolean
  feedReelsPriceIdr: number | null
  instastoryPriceIdr: number | null
  brandNote?: string
}

export interface ManagedPackageFormInput {
  sku: string
  badgeLabel: string
  name: string
  tagline: string
  contentFormat: ContentFormat
  priceIdr: number
  priceNote: string
  requiredAccountCount: number
  includedAccountIds: string[]
  paymentSchemes: PaymentScheme[]
  deliverables: string[]
  reachHeadline?: string
  bonusMirroringNote?: string
  featured: boolean
  isActive: boolean
}

export interface CatalogOverridesPayload {
  accounts: MediaAccount[]
  packages: CatalogPackage[]
  updatedAt: string
}

export const MIN_CATALOG_PRICE_IDR = 50_000

const BUILTIN_ACCOUNT_IDS = new Set(MEDIA_ACCOUNTS.map((a) => a.id))
const BUILTIN_PACKAGE_IDS = new Set(CATALOG_PACKAGES.map((p) => p.id))

export const ADMIN_REGION_OPTIONS: readonly { code: string; label: string }[] = [
  { code: 'SAMARINDA', label: 'Samarinda' },
  { code: 'BALIKPAPAN', label: 'Balikpapan' },
  { code: 'KALTIM_KALIMANTAN', label: 'Kaltim & Kalimantan' },
]

export function isBuiltInAccountId(accountId: string): boolean {
  return BUILTIN_ACCOUNT_IDS.has(accountId)
}

export function isBuiltInPackageId(packageId: string): boolean {
  return BUILTIN_PACKAGE_IDS.has(packageId)
}

export function slugifyCatalogId(raw: string, prefix: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return base ? `${prefix}-${base}` : `${prefix}-${Date.now()}`
}

function normalizeHandle(raw: string): string {
  const cleaned = raw.trim().replace(/^@+/, '').replace(/\s+/g, '')
  return cleaned ? `@${cleaned}` : ''
}

function deriveMonogram(name: string, rawMonogram?: string): string {
  const cleaned = (rawMonogram ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2)
  if (cleaned.length === 2) return cleaned
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return `${words[0]![0] ?? 'H'}${words[1]![0] ?? 'P'}`.toUpperCase()
  return name.trim().replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'HP'
}

function sanitizeOptionalPrice(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined || Number.isNaN(raw)) return null
  const rounded = Math.round(raw)
  return rounded > 0 ? rounded : null
}

export function validateManagedAccountInput(
  input: ManagedAccountFormInput,
  existingAccounts: readonly MediaAccount[],
  editingAccountId?: string | null,
): { ok: true; account: MediaAccount } | { ok: false; error: string } {
  const name = input.name.trim()
  if (name.length < 2 || name.length > 60) {
    return { ok: false, error: 'Nama akun media wajib diisi (2–60 karakter).' }
  }

  const handle = normalizeHandle(input.handle)
  if (!/^@[a-zA-Z0-9._]{2,40}$/.test(handle)) {
    return { ok: false, error: 'Handle Instagram tidak valid (contoh: @hallopedia.id).' }
  }

  const duplicateHandle = existingAccounts.some(
    (a) => a.id !== editingAccountId && a.handle.toLowerCase() === handle.toLowerCase(),
  )
  if (duplicateHandle) {
    return { ok: false, error: `Handle ${handle} sudah terdaftar di katalog Hallopedia.` }
  }

  const safeUrl = sanitizeExternalProfileUrl(input.profileUrl)
  if (!safeUrl) {
    return { ok: false, error: 'URL profil akun wajib menggunakan tautan https:// yang valid.' }
  }

  const regionCode = input.regionCode.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '')
  if (!regionCode) {
    return { ok: false, error: 'Pilih wilayah cakupan akun media.' }
  }
  const regionLabel =
    input.regionLabel?.trim() ||
    REGIONAL_SCOPE_LABELS[regionCode] ||
    regionCode

  const feedPrice = input.isSellable ? sanitizeOptionalPrice(input.feedReelsPriceIdr) : null
  const storyPrice = input.isSellable ? sanitizeOptionalPrice(input.instastoryPriceIdr) : null

  if (input.isSellable) {
    if (feedPrice === null && storyPrice === null) {
      return {
        ok: false,
        error: 'Akun berstatus Siap Jual wajib memiliki minimal satu tarif (Feed/Reels atau Instastory).',
      }
    }
    if (
      (feedPrice !== null && feedPrice < MIN_CATALOG_PRICE_IDR) ||
      (storyPrice !== null && storyPrice < MIN_CATALOG_PRICE_IDR)
    ) {
      return {
        ok: false,
        error: `Tarif per format minimal Rp ${MIN_CATALOG_PRICE_IDR.toLocaleString('id-ID')}.`,
      }
    }
  }

  const existing = editingAccountId
    ? existingAccounts.find((a) => a.id === editingAccountId) ?? null
    : null
  const id = existing?.id ?? slugifyCatalogId(handle.slice(1), 'acc')
  const safeId =
    !existing && existingAccounts.some((a) => a.id === id)
      ? `${id}-${Date.now().toString(36).slice(-3)}`
      : id

  const account: MediaAccount = {
    ...(existing ?? {}),
    id: safeId,
    name,
    handle,
    platform: existing?.platform ?? 'INSTAGRAM',
    profileUrl: safeUrl,
    regionCode,
    regionLabel,
    monogram: deriveMonogram(name, input.monogram),
    isActive: input.isActive,
    isSellable: input.isSellable,
    brandNote: input.brandNote?.trim() || undefined,
    pricing: {
      feedReelsPriceIdr: feedPrice,
      instastoryPriceIdr: storyPrice,
    },
  }

  return { ok: true, account }
}

export function validateManagedPackageInput(
  input: ManagedPackageFormInput,
  availableAccounts: readonly MediaAccount[],
  existingPackages: readonly CatalogPackage[],
  editingPackageId?: string | null,
): { ok: true; pkg: CatalogPackage } | { ok: false; error: string } {
  const sku = input.sku.trim().toUpperCase()
  if (!/^[A-Z0-9-]{4,24}$/.test(sku)) {
    return { ok: false, error: 'Kode SKU wajib 4–24 karakter huruf/angka/tanda hubung (contoh: HLP-AIF-04).' }
  }

  const duplicateSku = existingPackages.some(
    (p) => p.id !== editingPackageId && p.sku.toUpperCase() === sku,
  )
  if (duplicateSku) {
    return { ok: false, error: `SKU ${sku} sudah digunakan paket lain.` }
  }

  const name = input.name.trim()
  if (name.length < 4 || name.length > 100) {
    return { ok: false, error: 'Nama paket wajib diisi (4–100 karakter).' }
  }

  const tagline = input.tagline.trim()
  if (tagline.length < 8) {
    return { ok: false, error: 'Deskripsi singkat paket minimal 8 karakter.' }
  }

  const priceIdr = Math.round(Number(input.priceIdr))
  if (!Number.isFinite(priceIdr) || priceIdr < MIN_CATALOG_PRICE_IDR) {
    return {
      ok: false,
      error: `Harga paket minimal Rp ${MIN_CATALOG_PRICE_IDR.toLocaleString('id-ID')}.`,
    }
  }

  const isVisit = input.contentFormat === 'VISIT_BUNDLE'
  const eligibleAccounts = isVisit
    ? availableAccounts.filter((a) => a.isActive)
    : getSellableAccounts(
        availableAccounts,
        input.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
      )
  const validAccountIds = new Set(eligibleAccounts.map((a) => a.id))
  const includedAccountIds = Array.from(new Set(input.includedAccountIds)).filter((id) =>
    validAccountIds.has(id),
  )

  const requiredAccountCount = isVisit
    ? includedAccountIds.length
    : Math.max(1, Math.round(Number(input.requiredAccountCount) || 0))

  if (isVisit && includedAccountIds.length === 0) {
    return { ok: false, error: 'Paket Visit wajib memilih minimal 1 akun media aktif.' }
  }
  if (!isVisit && validAccountIds.size === 0) {
    return { ok: false, error: 'Belum ada akun aktif siap jual untuk format konten ini.' }
  }
  if (!isVisit && requiredAccountCount > validAccountIds.size) {
    return {
      ok: false,
      error: `Jumlah akun wajib (${requiredAccountCount}) melebihi akun siap jual format ini (${validAccountIds.size}).`,
    }
  }
  if (!isVisit && includedAccountIds.length < requiredAccountCount) {
    return {
      ok: false,
      error: `Pilih minimal ${requiredAccountCount} akun siap jual yang kompatibel sebagai rekomendasi paket.`,
    }
  }

  const paymentSchemes = Array.from(new Set(input.paymentSchemes))
  if (paymentSchemes.length === 0) {
    return { ok: false, error: 'Pilih minimal 1 skema pembayaran (Penuh, DP 50%, atau Invoice).' }
  }

  const deliverables = input.deliverables.map((d) => d.trim()).filter(Boolean)
  if (deliverables.length === 0) {
    return { ok: false, error: 'Tambahkan minimal 1 rincian deliverables paket.' }
  }

  const existing = editingPackageId
    ? existingPackages.find((p) => p.id === editingPackageId) ?? null
    : null
  const id = existing?.id ?? slugifyCatalogId(sku, 'pkg')
  const safeId =
    !existing && existingPackages.some((p) => p.id === id)
      ? `${id}-${Date.now().toString(36).slice(-3)}`
      : id

  const pkg: CatalogPackage = {
    id: safeId,
    sku,
    badgeLabel:
      input.badgeLabel.trim().toUpperCase() ||
      (isVisit ? 'VISIT + TALENT / MODEL' : `ALL IN · ${input.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED / REELS'}`),
    name,
    tagline,
    pricingStrategy: isVisit ? 'FIXED_PACKAGE' : 'PICK_N_BUNDLE',
    serviceType: isVisit ? 'VISIT_PRODUCTION' : 'DIRECT_POST',
    contentFormat: input.contentFormat,
    regionalScope: isVisit ? 'SAMARINDA' : 'ALL_REGIONS',
    regionalLabel: isVisit
      ? input.reachHeadline?.trim() || `${includedAccountIds.length} Akun Utama`
      : `Bebas Pilih ${requiredAccountCount} Akun`,
    includedAccountIds: isVisit ? includedAccountIds : includedAccountIds.slice(0, requiredAccountCount),
    requiredAccountCount,
    allowCustomAccounts: !isVisit,
    priceIdr,
    priceNote:
      input.priceNote.trim() ||
      (isVisit
        ? `Sudah termasuk kunjungan produksi, editing & distribusi ${includedAccountIds.length} akun`
        : `Harga bundel tetap untuk ${requiredAccountCount} akun pilihan`),
    reachHeadline: input.reachHeadline?.trim() || undefined,
    bonusMirroringNote: input.bonusMirroringNote?.trim() || undefined,
    deliverables,
    spec: isVisit
      ? { serviceType: 'VISIT_PRODUCTION', postFormats: ['REELS', 'STORY'], visitDurationHours: 3, includesScriptAndEditing: true }
      : {
          serviceType: 'DIRECT_POST',
          postFormats: input.contentFormat === 'INSTASTORY' ? ['STORY'] : ['FEED', 'REELS'],
          includesRevision: true,
        },
    paymentSchemes,
    featured: input.featured,
    isActive: input.isActive,
  }

  return { ok: true, pkg }
}

export function getPackageAvailabilityIssue(
  pkg: CatalogPackage,
  accounts: readonly MediaAccount[],
): string | null {
  const activeAccounts = accounts.filter((a) => a.isActive)
  const activeIds = new Set(activeAccounts.map((a) => a.id))
  if (pkg.serviceType === 'VISIT_PRODUCTION') {
    const activeIncluded = pkg.includedAccountIds.filter((id) => activeIds.has(id))
    return activeIncluded.length === 0
      ? 'Tersembunyi di Storefront: seluruh akun tayang paket ini sedang nonaktif.'
      : null
  }
  const format = pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS'
  const sellableCount = getSellableAccounts(activeAccounts, format).length
  if (sellableCount < pkg.requiredAccountCount) {
    return `Tersembunyi di Storefront: butuh ${pkg.requiredAccountCount} akun siap jual (${sellableCount} tersedia).`
  }
  return null
}

export function filterEligiblePublicPackages(
  rawAccounts: readonly MediaAccount[],
  rawPackages: readonly CatalogPackage[],
): CatalogPackage[] {
  const activeAccounts = rawAccounts.filter((a) => a.isActive)
  const activeIds = new Set(activeAccounts.map((a) => a.id))
  return rawPackages
    .filter((pkg) => pkg.isActive !== false && !getPackageAvailabilityIssue(pkg, activeAccounts))
    .map((pkg) => ({
      ...pkg,
      includedAccountIds: pkg.includedAccountIds.filter((id) => activeIds.has(id)),
    }))
}

export function isValidStoredAccount(value: unknown): value is MediaAccount {
  if (!value || typeof value !== 'object') return false
  const a = value as Record<string, unknown>
  return (
    typeof a.id === 'string' && typeof a.name === 'string' && typeof a.handle === 'string' &&
    typeof a.profileUrl === 'string' && sanitizeExternalProfileUrl(a.profileUrl) !== null &&
    typeof a.regionCode === 'string' && typeof a.regionLabel === 'string' && typeof a.monogram === 'string' &&
    typeof a.isActive === 'boolean' && typeof a.isSellable === 'boolean' &&
    !!a.pricing && typeof a.pricing === 'object'
  )
}

export function isValidStoredPackage(value: unknown): value is CatalogPackage {
  if (!value || typeof value !== 'object') return false
  const p = value as Record<string, unknown>
  const validFormat = p.contentFormat === 'FEED_REELS' || p.contentFormat === 'INSTASTORY' || p.contentFormat === 'VISIT_BUNDLE'
  const validStrategy = p.pricingStrategy === 'PICK_N_BUNDLE' || p.pricingStrategy === 'FIXED_PACKAGE'
  const validService = p.serviceType === 'DIRECT_POST' || p.serviceType === 'VISIT_PRODUCTION'
  return (
    typeof p.id === 'string' && typeof p.sku === 'string' && typeof p.name === 'string' && typeof p.badgeLabel === 'string' &&
    validFormat && validStrategy && validService &&
    typeof p.requiredAccountCount === 'number' && Number.isFinite(p.requiredAccountCount) && p.requiredAccountCount >= 1 &&
    typeof p.priceIdr === 'number' && Number.isFinite(p.priceIdr) && p.priceIdr >= MIN_CATALOG_PRICE_IDR &&
    Array.isArray(p.includedAccountIds) && Array.isArray(p.paymentSchemes) && Array.isArray(p.deliverables)
  )
}

export function sanitizeStoredCatalogOverrides(raw: unknown): CatalogOverridesPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.accounts) || !Array.isArray(obj.packages)) return null
  const accounts = obj.accounts.filter(isValidStoredAccount)
  const packages = obj.packages.filter(isValidStoredPackage)
  if (accounts.length === 0 || packages.length === 0) return null
  return {
    accounts,
    packages,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  }
}

