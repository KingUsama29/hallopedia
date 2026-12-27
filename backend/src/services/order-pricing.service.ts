import {
  Prisma,
  type ContentFormat,
  type OrderItemKind,
  type PackagePricingStrategy,
  type PaymentScheme,
  type PrismaClient,
  type PublicationStyle,
  type ServiceType,
} from '@prisma/client'
import { AppError } from '../domain/errors.js'
import type { OrderItemInput } from '../validators/order.validator.js'

export const COLLAB_MIN_ACCOUNTS = 2
export const MAX_ORDER_TOTAL_IDR = new Prisma.Decimal('9999999999')

const CONTENT_FORMAT_LABELS: Record<ContentFormat, string> = {
  FEED_REELS: 'Feed / Reels',
  INSTASTORY: 'Instastory',
  VISIT_BUNDLE: 'Visit + Talent (Reels & Story)',
}

const PUBLICATION_STYLE_LABELS: Record<PublicationStyle, string> = {
  SEPARATE: 'Post Sendiri',
  COLLAB: 'Collab',
}

export interface PricableMediaAccount {
  id: string
  name: string
  handle: string
  regionLabel: string
  monogram: string
  logoPath: string | null
  isActive: boolean
  isSellable: boolean
  feedReelsPriceIdr: Prisma.Decimal | null
  instastoryPriceIdr: Prisma.Decimal | null
}

export interface PricablePackage {
  id: string
  sku: string
  name: string
  pricingStrategy: PackagePricingStrategy
  serviceType: ServiceType
  contentFormat: ContentFormat
  requiredAccountCount: number
  allowCustomAccounts: boolean
  priceIdr: Prisma.Decimal
  reachHeadline: string | null
  bonusMirroringNote: string | null
  allowedPaymentSchemes: PaymentScheme[]
  isActive: boolean
  includedAccounts: PricableMediaAccount[]
}

export interface PricedOrderItemAccount {
  mediaAccountId: string
  accountNameSnapshot: string
  accountHandleSnapshot: string
  regionLabelSnapshot: string
  monogram: string
  logoPath: string | null
  appliedUnitPrice: Prisma.Decimal | null
  appliedUnitPriceIdr: number | null
}

export interface PricedOrderLineItem {
  itemKind: OrderItemKind
  packageId: string | null
  packageSku: string | null
  contentFormat: ContentFormat
  publicationStyle: PublicationStyle | null
  labelSnapshot: string
  sublabelSnapshot: string
  bonusMirroringSnapshot: string | null
  subtotalAmount: Prisma.Decimal
  subtotalIdr: number
  accounts: PricedOrderItemAccount[]
}

export interface PricedOrderResult {
  items: PricedOrderLineItem[]
  serviceType: ServiceType
  sourceName: string
  paymentScheme: PaymentScheme
  allowedPaymentSchemes: PaymentScheme[]
  totalAmount: Prisma.Decimal
  payNowAmount: Prisma.Decimal
  remainingAfterPayNowAmount: Prisma.Decimal
  totalIdr: number
  payNowIdr: number
  remainingAfterPayNowIdr: number
}

function decimalToIdr(value: Prisma.Decimal): number {
  return Math.round(value.toNumber())
}

function getPositiveFormatPrice(
  account: PricableMediaAccount,
  format: 'FEED_REELS' | 'INSTASTORY',
): Prisma.Decimal | null {
  if (!account.isActive || !account.isSellable) return null
  const price = format === 'FEED_REELS' ? account.feedReelsPriceIdr : account.instastoryPriceIdr
  if (price === null || price.lte(0)) return null
  return price
}

function assertValidCollabRule(
  contentFormat: 'FEED_REELS' | 'INSTASTORY',
  publicationStyle: PublicationStyle,
  accountCount: number,
): void {
  if (publicationStyle !== 'COLLAB') return
  if (contentFormat === 'INSTASTORY') {
    throw new AppError(
      422,
      'COLLAB_NOT_SUPPORTED_FOR_INSTASTORY',
      'Format Instastory tidak mendukung mode publikasi Collab.',
    )
  }
  if (accountCount < COLLAB_MIN_ACCOUNTS) {
    throw new AppError(
      422,
      'INVALID_COLLAB_COUNT',
      `Mode publikasi Collab membutuhkan minimal ${COLLAB_MIN_ACCOUNTS} akun media.`,
    )
  }
}

export function calculatePayNowDecimal(
  totalAmount: Prisma.Decimal,
  paymentScheme: PaymentScheme,
): Prisma.Decimal {
  if (paymentScheme === 'DP') {
    return totalAmount.mul('0.5').toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
  }
  if (paymentScheme === 'FULL') {
    return totalAmount
  }
  return new Prisma.Decimal(0)
}

export function priceOrderFromCatalog(
  items: readonly OrderItemInput[],
  requestedScheme: PaymentScheme,
  accountsById: ReadonlyMap<string, PricableMediaAccount>,
  packagesById: ReadonlyMap<string, PricablePackage>,
): PricedOrderResult {
  if (items.length === 0) {
    throw new AppError(422, 'EMPTY_ORDER_ITEMS', 'Nota pesanan tidak boleh kosong.')
  }

  const pricedItems: PricedOrderLineItem[] = []
  let allowedSchemes: PaymentScheme[] = ['FULL', 'DP', 'INVOICE']
  let totalAmount = new Prisma.Decimal(0)
  let hasVisitItem = false

  for (const item of items) {
    if (item.itemKind === 'A_LA_CARTE') {
      assertValidCollabRule(item.contentFormat, item.publicationStyle, item.accountIds.length)

      const accounts: PricedOrderItemAccount[] = []
      let subtotalAmount = new Prisma.Decimal(0)

      for (const accountId of item.accountIds) {
        const account = accountsById.get(accountId)
        if (!account) {
          throw new AppError(
            422,
            'INVALID_ORDER_ITEM',
            'Satu atau lebih akun media yang dipilih tidak ditemukan di katalog aktif.',
          )
        }
        const unitPrice = getPositiveFormatPrice(account, item.contentFormat)
        if (!unitPrice) {
          throw new AppError(
            422,
            'ACCOUNT_NOT_SELLABLE',
            `Akun ${account.handle} belum tersedia untuk dijual pada format ${CONTENT_FORMAT_LABELS[item.contentFormat]}.`,
          )
        }
        subtotalAmount = subtotalAmount.plus(unitPrice)
        accounts.push({
          mediaAccountId: account.id,
          accountNameSnapshot: account.name,
          accountHandleSnapshot: account.handle,
          regionLabelSnapshot: account.regionLabel,
          monogram: account.monogram,
          logoPath: account.logoPath,
          appliedUnitPrice: unitPrice,
          appliedUnitPriceIdr: decimalToIdr(unitPrice),
        })
      }

      const formatLabel = CONTENT_FORMAT_LABELS[item.contentFormat]
      const styleLabel =
        accounts.length > 1 ? ` · ${PUBLICATION_STYLE_LABELS[item.publicationStyle]}` : ''
      const labelSnapshot =
        accounts.length === 1
          ? `1x ${formatLabel} — ${accounts[0]!.accountHandleSnapshot}`
          : `${formatLabel} Satuan (${accounts.length} Akun)`

      totalAmount = totalAmount.plus(subtotalAmount)
      pricedItems.push({
        itemKind: 'A_LA_CARTE',
        packageId: null,
        packageSku: null,
        contentFormat: item.contentFormat,
        publicationStyle: item.publicationStyle,
        labelSnapshot,
        sublabelSnapshot: `Tarif Satuan${styleLabel}`,
        bonusMirroringSnapshot: null,
        subtotalAmount,
        subtotalIdr: decimalToIdr(subtotalAmount),
        accounts,
      })
      continue
    }

    if (item.itemKind === 'ALL_IN_BUNDLE') {
      const pkg = packagesById.get(item.packageId)
      if (
        !pkg ||
        !pkg.isActive ||
        pkg.pricingStrategy !== 'PICK_N_BUNDLE' ||
        pkg.serviceType !== 'DIRECT_POST'
      ) {
        throw new AppError(
          422,
          'PACKAGE_UNAVAILABLE',
          'Paket All In yang dipilih tidak ditemukan atau sedang tidak aktif.',
        )
      }

      const format: 'FEED_REELS' | 'INSTASTORY' =
        pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS'
      assertValidCollabRule(format, item.publicationStyle, item.accountIds.length)

      if (item.accountIds.length !== pkg.requiredAccountCount) {
        throw new AppError(
          422,
          'INVALID_ACCOUNT_COUNT',
          `Paket ${pkg.name} wajib memilih tepat ${pkg.requiredAccountCount} akun media.`,
        )
      }

      const allowedIncludedIds = !pkg.allowCustomAccounts
        ? new Set(pkg.includedAccounts.filter((acc) => acc.isActive).map((acc) => acc.id))
        : null

      const accounts: PricedOrderItemAccount[] = []
      for (const accountId of item.accountIds) {
        if (allowedIncludedIds && !allowedIncludedIds.has(accountId)) {
          throw new AppError(
            422,
            'INVALID_ACCOUNT_SELECTION',
            `Paket ${pkg.name} hanya mendukung akun media yang terdaftar pada paket.`,
          )
        }
        const account = accountsById.get(accountId)
        if (!account || !getPositiveFormatPrice(account, format)) {
          throw new AppError(
            422,
            'ACCOUNT_NOT_SELLABLE',
            'Satu atau lebih akun pada paket All In tidak aktif atau tidak mendukung format konten paket.',
          )
        }
        accounts.push({
          mediaAccountId: account.id,
          accountNameSnapshot: account.name,
          accountHandleSnapshot: account.handle,
          regionLabelSnapshot: account.regionLabel,
          monogram: account.monogram,
          logoPath: account.logoPath,
          appliedUnitPrice: null,
          appliedUnitPriceIdr: null,
        })
      }

      allowedSchemes = allowedSchemes.filter((s) => pkg.allowedPaymentSchemes.includes(s))
      totalAmount = totalAmount.plus(pkg.priceIdr)
      pricedItems.push({
        itemKind: 'ALL_IN_BUNDLE',
        packageId: pkg.id,
        packageSku: pkg.sku,
        contentFormat: format,
        publicationStyle: item.publicationStyle,
        labelSnapshot: pkg.name,
        sublabelSnapshot: `Bundel ${pkg.requiredAccountCount} Akun · ${PUBLICATION_STYLE_LABELS[item.publicationStyle]}`,
        bonusMirroringSnapshot: pkg.bonusMirroringNote,
        subtotalAmount: pkg.priceIdr,
        subtotalIdr: decimalToIdr(pkg.priceIdr),
        accounts,
      })
      continue
    }

    // VISIT_PACKAGE
    const pkg = packagesById.get(item.packageId)
    if (
      !pkg ||
      !pkg.isActive ||
      pkg.pricingStrategy !== 'FIXED_PACKAGE' ||
      pkg.serviceType !== 'VISIT_PRODUCTION'
    ) {
      throw new AppError(
        422,
        'PACKAGE_UNAVAILABLE',
        'Paket Visit yang dipilih tidak ditemukan atau sedang tidak aktif.',
      )
    }

    const activeIncluded = pkg.includedAccounts.filter((acc) => acc.isActive)
    if (activeIncluded.length === 0) {
      throw new AppError(
        422,
        'PACKAGE_UNAVAILABLE',
        `Paket ${pkg.name} saat ini belum memiliki akun media aktif.`,
      )
    }

    hasVisitItem = true
    allowedSchemes = allowedSchemes.filter((s) => pkg.allowedPaymentSchemes.includes(s))
    totalAmount = totalAmount.plus(pkg.priceIdr)

    pricedItems.push({
      itemKind: 'VISIT_PACKAGE',
      packageId: pkg.id,
      packageSku: pkg.sku,
      contentFormat: 'VISIT_BUNDLE',
      publicationStyle: null,
      labelSnapshot: pkg.name,
      sublabelSnapshot: pkg.reachHeadline ?? `${activeIncluded.length} Akun Resmi`,
      bonusMirroringSnapshot: pkg.bonusMirroringNote,
      subtotalAmount: pkg.priceIdr,
      subtotalIdr: decimalToIdr(pkg.priceIdr),
      accounts: activeIncluded.map((account) => ({
        mediaAccountId: account.id,
        accountNameSnapshot: account.name,
        accountHandleSnapshot: account.handle,
        regionLabelSnapshot: account.regionLabel,
        monogram: account.monogram,
        logoPath: account.logoPath,
        appliedUnitPrice: null,
        appliedUnitPriceIdr: null,
      })),
    })
  }

  if (totalAmount.gt(MAX_ORDER_TOTAL_IDR)) {
    throw new AppError(
      422,
      'ORDER_TOTAL_LIMIT_EXCEEDED',
      'Total nilai pesanan melebihi batas maksimal transaksi yang didukung sistem.',
    )
  }

  if (!allowedSchemes.includes(requestedScheme)) {
    throw new AppError(
      422,
      'PAYMENT_SCHEME_NOT_ALLOWED',
      `Skema pembayaran ${requestedScheme} tidak tersedia untuk kombinasi paket yang dipilih.`,
    )
  }

  const payNowAmount = calculatePayNowDecimal(totalAmount, requestedScheme)
  const remainingAfterPayNowAmount =
    requestedScheme === 'FULL'
      ? new Prisma.Decimal(0)
      : requestedScheme === 'DP'
        ? totalAmount.minus(payNowAmount)
        : totalAmount

  const firstLabel = pricedItems[0]!.labelSnapshot
  const sourceName =
    pricedItems.length === 1
      ? firstLabel
      : `${firstLabel} + ${pricedItems.length - 1} Item Lainnya`

  return {
    items: pricedItems,
    serviceType: hasVisitItem ? 'VISIT_PRODUCTION' : 'DIRECT_POST',
    sourceName,
    paymentScheme: requestedScheme,
    allowedPaymentSchemes: allowedSchemes,
    totalAmount,
    payNowAmount,
    remainingAfterPayNowAmount,
    totalIdr: decimalToIdr(totalAmount),
    payNowIdr: decimalToIdr(payNowAmount),
    remainingAfterPayNowIdr: decimalToIdr(remainingAfterPayNowAmount),
  }
}

export class OrderPricingService {
  constructor(private readonly prisma: PrismaClient) {}

  async loadCatalogMaps(items: readonly OrderItemInput[]): Promise<{
    accountsById: Map<string, PricableMediaAccount>
    packagesById: Map<string, PricablePackage>
  }> {
    const accountIdSet = new Set<string>()
    const packageIdSet = new Set<string>()

    for (const item of items) {
      if (item.itemKind === 'A_LA_CARTE') {
        for (const id of item.accountIds) accountIdSet.add(id)
      } else if (item.itemKind === 'ALL_IN_BUNDLE') {
        packageIdSet.add(item.packageId)
        for (const id of item.accountIds) accountIdSet.add(id)
      } else {
        packageIdSet.add(item.packageId)
      }
    }

    const [accountRows, packageRows] = await Promise.all([
      accountIdSet.size > 0
        ? this.prisma.mediaAccount.findMany({
            where: { id: { in: Array.from(accountIdSet) } },
            select: {
              id: true,
              name: true,
              handle: true,
              regionLabel: true,
              monogram: true,
              logoPath: true,
              isActive: true,
              isSellable: true,
              feedReelsPriceIdr: true,
              instastoryPriceIdr: true,
            },
          })
        : Promise.resolve([]),
      packageIdSet.size > 0
        ? this.prisma.package.findMany({
            where: { id: { in: Array.from(packageIdSet) } },
            include: {
              packageAccounts: {
                orderBy: { sortOrder: 'asc' },
                include: {
                  mediaAccount: {
                    select: {
                      id: true,
                      name: true,
                      handle: true,
                      regionLabel: true,
                      monogram: true,
                      logoPath: true,
                      isActive: true,
                      isSellable: true,
                      feedReelsPriceIdr: true,
                      instastoryPriceIdr: true,
                    },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
    ])

    const accountsById = new Map<string, PricableMediaAccount>(
      accountRows.map((row) => [row.id, row]),
    )
    const packagesById = new Map<string, PricablePackage>(
      packageRows.map((row) => [
        row.id,
        {
          id: row.id,
          sku: row.sku,
          name: row.name,
          pricingStrategy: row.pricingStrategy,
          serviceType: row.serviceType,
          contentFormat: row.contentFormat,
          requiredAccountCount: row.requiredAccountCount,
          allowCustomAccounts: row.allowCustomAccounts,
          priceIdr: row.priceIdr,
          reachHeadline: row.reachHeadline,
          bonusMirroringNote: row.bonusMirroringNote,
          allowedPaymentSchemes: row.allowedPaymentSchemes,
          isActive: row.isActive,
          includedAccounts: row.packageAccounts.map((pa) => pa.mediaAccount),
        },
      ]),
    )

    return { accountsById, packagesById }
  }

  async price(
    items: readonly OrderItemInput[],
    paymentScheme: PaymentScheme,
  ): Promise<PricedOrderResult> {
    const { accountsById, packagesById } = await this.loadCatalogMaps(items)
    return priceOrderFromCatalog(items, paymentScheme, accountsById, packagesById)
  }
}
