import { randomBytes } from 'node:crypto'
import {
  Prisma,
  type ContentFormat,
  type MediaAccount,
  type MediaPlatform,
  type Package,
  type PackagePricingStrategy,
  type PaymentScheme,
  type PrismaClient,
  type ServiceType,
} from '@prisma/client'
import { AppError } from '../domain/errors.js'
import type {
  CreateMediaAccountInput,
  UpdateMediaAccountInput,
  UpdateMediaAccountStatusInput,
  UpdatePackageStatusInput,
  UpsertPackageInput,
} from '../validators/catalog.validator.js'

const REGIONAL_LABELS: Record<string, string> = {
  SAMARINDA: 'Samarinda',
  BALIKPAPAN: 'Balikpapan',
  KALTIM_KALIMANTAN: 'Kaltim & Kalimantan',
  ALL_REGIONS: 'Bebas Pilih Akun',
}

export interface MediaAccountDto {
  id: string
  slug: string
  name: string
  handle: string
  platform: MediaPlatform
  profileUrl: string
  regionCode: string
  regionLabel: string
  monogram: string
  logoPath?: string
  isBuiltIn: boolean
  isActive: boolean
  isSellable: boolean
  brandNote?: string
  pricing: {
    feedReelsPriceIdr: number | null
    instastoryPriceIdr: number | null
  }
  metrics?: {
    followersCount: number | null
    mediaCount: number | null
    syncedAt: string | null
  }
  recentPosts?: unknown[]
}

export interface CatalogPackageDto {
  id: string
  slug: string
  sku: string
  badgeLabel: string
  name: string
  tagline: string
  pricingStrategy: PackagePricingStrategy
  serviceType: ServiceType
  contentFormat: ContentFormat
  regionalScope: string
  regionalLabel: string
  includedAccountIds: string[]
  requiredAccountCount: number
  allowCustomAccounts: boolean
  priceIdr: number
  priceNote: string
  reachHeadline?: string
  bonusMirroringNote?: string
  deliverables: string[]
  spec: Record<string, unknown>
  paymentSchemes: PaymentScheme[]
  featured: boolean
  isBuiltIn: boolean
  isActive: boolean
}

export interface PublicCatalogDto {
  accounts: MediaAccountDto[]
  sellableAccounts: MediaAccountDto[]
  packages: CatalogPackageDto[]
}

type PackageWithAccounts = Package & {
  packageAccounts: Array<{ mediaAccountId: string }>
}

function decimalToIdr(value: Prisma.Decimal | null): number | null {
  if (value === null) return null
  return Math.round(value.toNumber())
}

function deriveMonogram(name: string, explicit?: string): string {
  if (explicit && explicit.length >= 2) return explicit.slice(0, 2)
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return `${words[0]?.[0] ?? 'H'}${words[1]?.[0] ?? 'P'}`.toUpperCase()
  }
  const letters = name.trim().replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase()
  return letters || 'HP'
}

function slugifyBase(raw: string, prefix: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return cleaned ? `${prefix}-${cleaned}` : `${prefix}-${randomBytes(3).toString('hex')}`
}

function toMediaAccountDto(row: MediaAccount): MediaAccountDto {
  const dto: MediaAccountDto = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    handle: row.handle,
    platform: row.platform,
    profileUrl: row.profileUrl,
    regionCode: row.regionCode,
    regionLabel: row.regionLabel,
    monogram: row.monogram,
    isBuiltIn: row.isBuiltIn,
    isActive: row.isActive,
    isSellable: row.isSellable,
    pricing: {
      feedReelsPriceIdr: decimalToIdr(row.feedReelsPriceIdr),
      instastoryPriceIdr: decimalToIdr(row.instastoryPriceIdr),
    },
  }

  if (row.logoPath) {
    dto.logoPath = row.logoPath
  }
  if (row.brandNote) {
    dto.brandNote = row.brandNote
  }
  if (row.followersCount !== null || row.mediaCount !== null || row.metricsSyncedAt !== null) {
    dto.metrics = {
      followersCount: row.followersCount,
      mediaCount: row.mediaCount,
      syncedAt: row.metricsSyncedAt ? row.metricsSyncedAt.toISOString() : null,
    }
  }
  if (Array.isArray(row.recentPosts) && row.recentPosts.length > 0) {
    dto.recentPosts = row.recentPosts
  }

  return dto
}

function toCatalogPackageDto(row: PackageWithAccounts): CatalogPackageDto {
  const deliverables = Array.isArray(row.deliverables)
    ? row.deliverables.filter((item): item is string => typeof item === 'string')
    : []
  const spec =
    row.spec && typeof row.spec === 'object' && !Array.isArray(row.spec)
      ? (row.spec as Record<string, unknown>)
      : {}

  const dto: CatalogPackageDto = {
    id: row.id,
    slug: row.slug,
    sku: row.sku,
    badgeLabel: row.badgeLabel,
    name: row.name,
    tagline: row.tagline,
    pricingStrategy: row.pricingStrategy,
    serviceType: row.serviceType,
    contentFormat: row.contentFormat,
    regionalScope: row.regionalScope,
    regionalLabel: row.regionalLabel,
    includedAccountIds: row.packageAccounts.map((pa) => pa.mediaAccountId),
    requiredAccountCount: row.requiredAccountCount,
    allowCustomAccounts: row.allowCustomAccounts,
    priceIdr: Math.round(row.priceIdr.toNumber()),
    priceNote: row.priceNote,
    deliverables,
    spec,
    paymentSchemes: row.allowedPaymentSchemes,
    featured: row.featured,
    isBuiltIn: row.isBuiltIn,
    isActive: row.isActive,
  }

  if (row.reachHeadline) {
    dto.reachHeadline = row.reachHeadline
  }
  if (row.bonusMirroringNote) {
    dto.bonusMirroringNote = row.bonusMirroringNote
  }

  return dto
}

function isSellableForFormat(
  account: MediaAccountDto,
  format?: 'FEED_REELS' | 'INSTASTORY',
): boolean {
  if (!account.isActive || !account.isSellable) return false
  if (format === 'FEED_REELS') return account.pricing.feedReelsPriceIdr !== null
  if (format === 'INSTASTORY') return account.pricing.instastoryPriceIdr !== null
  return (
    account.pricing.feedReelsPriceIdr !== null || account.pricing.instastoryPriceIdr !== null
  )
}

function buildPackageSpec(input: UpsertPackageInput): Prisma.InputJsonValue {
  if (input.pricingStrategy === 'FIXED_PACKAGE') {
    return {
      serviceType: 'VISIT_PRODUCTION',
      postFormats: ['REELS', 'STORY'],
      visitDurationHours: 3,
      includesScriptAndEditing: true,
    }
  }
  return {
    serviceType: 'DIRECT_POST',
    postFormats: input.contentFormat === 'INSTASTORY' ? ['STORY'] : ['FEED', 'REELS'],
    includesRevision: true,
  }
}

export class CatalogService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly onCatalogChanged?: () => void,
  ) {}

  async getPublicCatalog(): Promise<PublicCatalogDto> {
    const [rawAccounts, rawPackages] = await Promise.all([
      this.prisma.mediaAccount.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.package.findMany({
        where: { isActive: true },
        include: {
          packageAccounts: {
            orderBy: { sortOrder: 'asc' },
            select: { mediaAccountId: true },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    ])

    const accounts = rawAccounts.map(toMediaAccountDto)
    const activeAccountIdSet = new Set(accounts.map((a) => a.id))
    const sellableAccounts = accounts.filter((a) => isSellableForFormat(a))
    const feedSellableCount = accounts.filter((a) => isSellableForFormat(a, 'FEED_REELS')).length
    const storySellableCount = accounts.filter((a) => isSellableForFormat(a, 'INSTASTORY')).length

    const packages = rawPackages
      .map(toCatalogPackageDto)
      .map((pkg) => ({
        ...pkg,
        includedAccountIds: pkg.includedAccountIds.filter((id) => activeAccountIdSet.has(id)),
      }))
      .filter((pkg) => {
        if (pkg.serviceType === 'VISIT_PRODUCTION') {
          return pkg.includedAccountIds.length > 0
        }
        const availableForFormat =
          pkg.contentFormat === 'INSTASTORY' ? storySellableCount : feedSellableCount
        return availableForFormat >= pkg.requiredAccountCount
      })

    return {
      accounts,
      sellableAccounts,
      packages,
    }
  }

  async listAdminMediaAccounts(): Promise<MediaAccountDto[]> {
    const rows = await this.prisma.mediaAccount.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    })
    return rows.map(toMediaAccountDto)
  }

  async createMediaAccount(input: CreateMediaAccountInput): Promise<MediaAccountDto> {
    await this.assertUniqueHandle(input.handle)

    const slug = await this.generateUniqueAccountSlug(input.handle.slice(1))
    const maxSort = await this.prisma.mediaAccount.aggregate({
      _max: { sortOrder: true },
    })

    const feedPrice = input.isSellable ? input.feedReelsPriceIdr : null
    const storyPrice = input.isSellable ? input.instastoryPriceIdr : null
    const regionLabel = input.regionLabel ?? REGIONAL_LABELS[input.regionCode] ?? input.regionCode

    const created = await this.prisma.mediaAccount.create({
      data: {
        slug,
        name: input.name,
        handle: input.handle,
        platform: input.platform,
        profileUrl: input.profileUrl,
        regionCode: input.regionCode,
        regionLabel,
        monogram: deriveMonogram(input.name, input.monogram),
        isBuiltIn: false,
        isActive: input.isActive,
        isSellable: input.isSellable,
        feedReelsPriceIdr: feedPrice !== null ? new Prisma.Decimal(feedPrice) : null,
        instastoryPriceIdr: storyPrice !== null ? new Prisma.Decimal(storyPrice) : null,
        brandNote: input.brandNote?.trim() || null,
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
      },
    })

    this.onCatalogChanged?.()
    return toMediaAccountDto(created)
  }

  async updateMediaAccount(id: string, input: UpdateMediaAccountInput): Promise<MediaAccountDto> {
    const existing = await this.prisma.mediaAccount.findUnique({ where: { id } })
    if (!existing) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Akun media tidak ditemukan.')
    }

    await this.assertUniqueHandle(input.handle, id)

    const feedPrice = input.isSellable ? input.feedReelsPriceIdr : null
    const storyPrice = input.isSellable ? input.instastoryPriceIdr : null
    const regionLabel = input.regionLabel ?? REGIONAL_LABELS[input.regionCode] ?? input.regionCode

    const updated = await this.prisma.mediaAccount.update({
      where: { id },
      data: {
        name: input.name,
        handle: input.handle,
        platform: input.platform,
        profileUrl: input.profileUrl,
        regionCode: input.regionCode,
        regionLabel,
        monogram: deriveMonogram(input.name, input.monogram),
        isActive: input.isActive,
        isSellable: input.isSellable,
        feedReelsPriceIdr: feedPrice !== null ? new Prisma.Decimal(feedPrice) : null,
        instastoryPriceIdr: storyPrice !== null ? new Prisma.Decimal(storyPrice) : null,
        brandNote: input.brandNote !== undefined ? input.brandNote?.trim() || null : existing.brandNote,
      },
    })

    this.onCatalogChanged?.()
    return toMediaAccountDto(updated)
  }

  async updateMediaAccountStatus(
    id: string,
    input: UpdateMediaAccountStatusInput,
  ): Promise<MediaAccountDto> {
    const existing = await this.prisma.mediaAccount.findUnique({ where: { id } })
    if (!existing) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Akun media tidak ditemukan.')
    }

    const nextIsActive = input.isActive ?? existing.isActive
    const nextIsSellable = input.isSellable ?? existing.isSellable

    const existingFeed = decimalToIdr(existing.feedReelsPriceIdr)
    const existingStory = decimalToIdr(existing.instastoryPriceIdr)

    const nextFeed = nextIsSellable
      ? input.feedReelsPriceIdr !== undefined
        ? input.feedReelsPriceIdr
        : existingFeed
      : null
    const nextStory = nextIsSellable
      ? input.instastoryPriceIdr !== undefined
        ? input.instastoryPriceIdr
        : existingStory
      : null

    if (nextIsSellable && nextFeed === null && nextStory === null) {
      throw new AppError(
        422,
        'SELLABLE_PRICE_REQUIRED',
        'Aktivasi akun menjadi Siap Jual wajib menyertakan minimal satu tarif positif (Feed/Reels atau Instastory).',
      )
    }

    const updated = await this.prisma.mediaAccount.update({
      where: { id },
      data: {
        isActive: nextIsActive,
        isSellable: nextIsSellable,
        feedReelsPriceIdr: nextFeed !== null ? new Prisma.Decimal(nextFeed) : null,
        instastoryPriceIdr: nextStory !== null ? new Prisma.Decimal(nextStory) : null,
      },
    })

    this.onCatalogChanged?.()
    return toMediaAccountDto(updated)
  }

  async deleteMediaAccount(id: string): Promise<{ deletedId: string }> {
    const existing = await this.prisma.mediaAccount.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            orderItemAccounts: true,
            publicationSchedules: true,
            packageAccounts: true,
          },
        },
      },
    })

    if (!existing) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Akun media tidak ditemukan.')
    }

    if (existing.isBuiltIn) {
      throw new AppError(
        409,
        'BUILTIN_RESOURCE_PROTECTED',
        'Akun resmi bawaan tidak dapat dihapus permanen. Gunakan fitur Nonaktifkan agar riwayat pesanan tetap aman.',
      )
    }

    if (existing._count.orderItemAccounts > 0 || existing._count.publicationSchedules > 0) {
      throw new AppError(
        409,
        'RESOURCE_IN_USE',
        'Akun media sudah pernah digunakan pada transaksi atau jadwal tayang. Nonaktifkan akun (isActive: false) sebagai pengganti hapus permanen.',
      )
    }

    if (existing._count.packageAccounts > 0) {
      throw new AppError(
        409,
        'RESOURCE_IN_USE',
        'Akun media masih terhubung pada paket katalog. Lepaskan akun dari paket terkait atau nonaktifkan akun terlebih dahulu.',
      )
    }

    await this.prisma.mediaAccount.delete({ where: { id } })
    this.onCatalogChanged?.()
    return { deletedId: id }
  }

  async listAdminPackages(): Promise<CatalogPackageDto[]> {
    const rows = await this.prisma.package.findMany({
      include: {
        packageAccounts: {
          orderBy: { sortOrder: 'asc' },
          select: { mediaAccountId: true },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    })
    return rows.map(toCatalogPackageDto)
  }

  async createPackage(input: UpsertPackageInput): Promise<CatalogPackageDto> {
    await this.assertUniqueSku(input.sku)
    const validatedAccountIds = await this.validatePackageAccounts(input)

    const slug = await this.generateUniquePackageSlug(input.sku)
    const maxSort = await this.prisma.package.aggregate({ _max: { sortOrder: true } })
    const derived = this.derivePackageDefaults(input, validatedAccountIds.length)

    const created = await this.prisma.$transaction(async (tx) => {
      const pkg = await tx.package.create({
        data: {
          slug,
          sku: input.sku,
          badgeLabel: derived.badgeLabel,
          name: input.name,
          tagline: input.tagline,
          pricingStrategy: input.pricingStrategy,
          serviceType: input.serviceType,
          contentFormat: input.contentFormat,
          regionalScope: input.regionalScope,
          regionalLabel: derived.regionalLabel,
          requiredAccountCount: input.requiredAccountCount,
          allowCustomAccounts: input.allowCustomAccounts,
          priceIdr: new Prisma.Decimal(input.priceIdr),
          priceNote: derived.priceNote,
          reachHeadline: input.reachHeadline?.trim() || null,
          bonusMirroringNote: input.bonusMirroringNote?.trim() || null,
          deliverables: input.deliverables,
          spec: buildPackageSpec(input),
          allowedPaymentSchemes: input.paymentSchemes,
          featured: input.featured,
          isBuiltIn: false,
          isActive: input.isActive,
          sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
        },
      })

      await tx.packageAccount.createMany({
        data: validatedAccountIds.map((mediaAccountId, index) => ({
          packageId: pkg.id,
          mediaAccountId,
          sortOrder: index + 1,
        })),
      })

      return tx.package.findUniqueOrThrow({
        where: { id: pkg.id },
        include: {
          packageAccounts: {
            orderBy: { sortOrder: 'asc' },
            select: { mediaAccountId: true },
          },
        },
      })
    })

    this.onCatalogChanged?.()
    return toCatalogPackageDto(created)
  }

  async updatePackage(id: string, input: UpsertPackageInput): Promise<CatalogPackageDto> {
    const existing = await this.prisma.package.findUnique({ where: { id } })
    if (!existing) {
      throw new AppError(404, 'PACKAGE_NOT_FOUND', 'Paket layanan tidak ditemukan.')
    }

    await this.assertUniqueSku(input.sku, id)
    const validatedAccountIds = await this.validatePackageAccounts(input)
    const derived = this.derivePackageDefaults(input, validatedAccountIds.length)

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.package.update({
        where: { id },
        data: {
          sku: input.sku,
          badgeLabel: derived.badgeLabel,
          name: input.name,
          tagline: input.tagline,
          pricingStrategy: input.pricingStrategy,
          serviceType: input.serviceType,
          contentFormat: input.contentFormat,
          regionalScope: input.regionalScope,
          regionalLabel: derived.regionalLabel,
          requiredAccountCount: input.requiredAccountCount,
          allowCustomAccounts: input.allowCustomAccounts,
          priceIdr: new Prisma.Decimal(input.priceIdr),
          priceNote: derived.priceNote,
          reachHeadline: input.reachHeadline?.trim() || null,
          bonusMirroringNote: input.bonusMirroringNote?.trim() || null,
          deliverables: input.deliverables,
          spec: buildPackageSpec(input),
          allowedPaymentSchemes: input.paymentSchemes,
          featured: input.featured,
          isActive: input.isActive,
        },
      })

      await tx.packageAccount.deleteMany({ where: { packageId: id } })
      await tx.packageAccount.createMany({
        data: validatedAccountIds.map((mediaAccountId, index) => ({
          packageId: id,
          mediaAccountId,
          sortOrder: index + 1,
        })),
      })

      return tx.package.findUniqueOrThrow({
        where: { id },
        include: {
          packageAccounts: {
            orderBy: { sortOrder: 'asc' },
            select: { mediaAccountId: true },
          },
        },
      })
    })

    this.onCatalogChanged?.()
    return toCatalogPackageDto(updated)
  }

  async updatePackageStatus(
    id: string,
    input: UpdatePackageStatusInput,
  ): Promise<CatalogPackageDto> {
    const existing = await this.prisma.package.findUnique({ where: { id } })
    if (!existing) {
      throw new AppError(404, 'PACKAGE_NOT_FOUND', 'Paket layanan tidak ditemukan.')
    }

    const updated = await this.prisma.package.update({
      where: { id },
      data: { isActive: input.isActive },
      include: {
        packageAccounts: {
          orderBy: { sortOrder: 'asc' },
          select: { mediaAccountId: true },
        },
      },
    })

    this.onCatalogChanged?.()
    return toCatalogPackageDto(updated)
  }

  async deletePackage(id: string): Promise<{ deletedId: string }> {
    const existing = await this.prisma.package.findUnique({
      where: { id },
      include: {
        _count: {
          select: { orderItems: true },
        },
      },
    })

    if (!existing) {
      throw new AppError(404, 'PACKAGE_NOT_FOUND', 'Paket layanan tidak ditemukan.')
    }

    if (existing.isBuiltIn) {
      throw new AppError(
        409,
        'BUILTIN_RESOURCE_PROTECTED',
        'Paket resmi bawaan tidak dapat dihapus permanen. Gunakan fitur Arsipkan agar riwayat pesanan tetap utuh.',
      )
    }

    if (existing._count.orderItems > 0) {
      throw new AppError(
        409,
        'RESOURCE_IN_USE',
        'Paket sudah pernah dipesan pelanggan dan tidak dapat dihapus permanen. Nonaktifkan paket (isActive: false) agar riwayat nota tetap terjaga.',
      )
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.packageAccount.deleteMany({ where: { packageId: id } })
      await tx.package.delete({ where: { id } })
    })

    this.onCatalogChanged?.()
    return { deletedId: id }
  }

  private async assertUniqueHandle(handle: string, excludeId?: string): Promise<void> {
    const existing = await this.prisma.mediaAccount.findFirst({
      where: {
        handle: { equals: handle, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    })

    if (existing) {
      throw new AppError(
        409,
        'HANDLE_ALREADY_EXISTS',
        `Handle ${handle} sudah terdaftar di katalog Hallopedia.`,
      )
    }
  }

  private async assertUniqueSku(sku: string, excludeId?: string): Promise<void> {
    const existing = await this.prisma.package.findFirst({
      where: {
        sku: { equals: sku, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    })

    if (existing) {
      throw new AppError(409, 'SKU_ALREADY_EXISTS', `SKU ${sku} sudah digunakan paket lain.`)
    }
  }

  private async generateUniqueAccountSlug(rawSeed: string): Promise<string> {
    const base = slugifyBase(rawSeed, 'acc')
    const exists = await this.prisma.mediaAccount.findUnique({
      where: { slug: base },
      select: { id: true },
    })
    return exists ? `${base.slice(0, 56)}-${randomBytes(3).toString('hex')}` : base
  }

  private async generateUniquePackageSlug(rawSku: string): Promise<string> {
    const base = slugifyBase(rawSku, 'pkg')
    const exists = await this.prisma.package.findUnique({
      where: { slug: base },
      select: { id: true },
    })
    return exists ? `${base.slice(0, 56)}-${randomBytes(3).toString('hex')}` : base
  }

  private async validatePackageAccounts(input: UpsertPackageInput): Promise<string[]> {
    const allRequestedIds = input.includedAccountIds

    const foundAccounts = await this.prisma.mediaAccount.findMany({
      where: { id: { in: allRequestedIds } },
      select: {
        id: true,
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: true,
        instastoryPriceIdr: true,
      },
    })

    if (foundAccounts.length !== allRequestedIds.length) {
      throw new AppError(
        422,
        'INVALID_ACCOUNT_SELECTION',
        'Satu atau lebih akun media yang dipilih tidak ditemukan di database.',
      )
    }

    if (input.pricingStrategy === 'FIXED_PACKAGE') {
      const inactive = foundAccounts.find((a) => !a.isActive)
      if (inactive) {
        throw new AppError(
          422,
          'INVALID_ACCOUNT_SELECTION',
          'Seluruh akun pada Paket Visit wajib berstatus aktif.',
        )
      }
      return allRequestedIds
    }

    const incompatible = foundAccounts.find((a) => {
      if (!a.isActive || !a.isSellable) return true
      return input.contentFormat === 'INSTASTORY'
        ? a.instastoryPriceIdr === null
        : a.feedReelsPriceIdr === null
    })

    if (incompatible) {
      throw new AppError(
        422,
        'INVALID_ACCOUNT_SELECTION',
        'Seluruh akun rekomendasi pada paket All In wajib berstatus aktif, siap jual, dan memiliki tarif untuk format konten terkait.',
      )
    }

    const totalEligibleForFormat = await this.prisma.mediaAccount.count({
      where: {
        isActive: true,
        isSellable: true,
        ...(input.contentFormat === 'INSTASTORY'
          ? { instastoryPriceIdr: { not: null } }
          : { feedReelsPriceIdr: { not: null } }),
      },
    })

    if (input.requiredAccountCount > totalEligibleForFormat) {
      throw new AppError(
        422,
        'INVALID_ACCOUNT_SELECTION',
        `Kuota akun wajib (${input.requiredAccountCount}) melebihi jumlah akun siap jual format ini (${totalEligibleForFormat}).`,
      )
    }

    return allRequestedIds.slice(0, input.requiredAccountCount)
  }

  private derivePackageDefaults(input: UpsertPackageInput, accountCount: number) {
    const isVisit = input.pricingStrategy === 'FIXED_PACKAGE'
    const badgeLabel =
      input.badgeLabel?.trim().toUpperCase() ||
      (isVisit
        ? 'VISIT + TALENT / MODEL'
        : `ALL IN · ${input.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED / REELS'}`)

    const regionalLabel =
      input.regionalLabel?.trim() ||
      (isVisit
        ? input.reachHeadline?.trim() || `${accountCount} Akun Utama`
        : `Bebas Pilih ${input.requiredAccountCount} Akun`)

    const priceNote =
      input.priceNote?.trim() ||
      (isVisit
        ? `Sudah termasuk kunjungan produksi, editing & distribusi ${accountCount} akun`
        : `Harga bundel tetap untuk ${input.requiredAccountCount} akun pilihan`)

    return { badgeLabel, regionalLabel, priceNote }
  }
}
