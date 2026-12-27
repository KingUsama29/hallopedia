import { Prisma } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { OFFICIAL_MEDIA_ACCOUNTS, OFFICIAL_PACKAGES } from '../../prisma/seed-data.js'
import { AppError } from '../../src/domain/errors.js'
import {
  canTransitionOrderStatus,
  ORDER_TRANSITIONS,
} from '../../src/domain/order-state-machine.js'
import {
  calculatePayNowDecimal,
  priceOrderFromCatalog,
  type PricableMediaAccount,
  type PricablePackage,
} from '../../src/services/order-pricing.service.js'

function buildFixtureCatalog() {
  const accountsById = new Map<string, PricableMediaAccount>()
  const idBySlug = new Map<string, string>()

  OFFICIAL_MEDIA_ACCOUNTS.forEach((acc, index) => {
    const id = `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
    idBySlug.set(acc.slug, id)
    accountsById.set(id, {
      id,
      name: acc.name,
      handle: acc.handle,
      regionLabel: acc.regionLabel,
      monogram: acc.monogram,
      logoPath: acc.logoPath ?? null,
      isActive: acc.isActive,
      isSellable: acc.isSellable,
      feedReelsPriceIdr:
        acc.feedReelsPriceIdr !== null ? new Prisma.Decimal(acc.feedReelsPriceIdr) : null,
      instastoryPriceIdr:
        acc.instastoryPriceIdr !== null ? new Prisma.Decimal(acc.instastoryPriceIdr) : null,
    })
  })

  const packagesById = new Map<string, PricablePackage>()
  const pkgIdBySku = new Map<string, string>()

  OFFICIAL_PACKAGES.forEach((pkg, index) => {
    const id = `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
    pkgIdBySku.set(pkg.sku, id)
    const includedAccounts = pkg.includedAccountSlugs
      .map((slug) => {
        const accId = idBySlug.get(slug)
        return accId ? accountsById.get(accId) : undefined
      })
      .filter((acc): acc is PricableMediaAccount => Boolean(acc))

    packagesById.set(id, {
      id,
      sku: pkg.sku,
      name: pkg.name,
      pricingStrategy: pkg.pricingStrategy,
      serviceType: pkg.serviceType,
      contentFormat: pkg.contentFormat,
      requiredAccountCount: pkg.requiredAccountCount,
      allowCustomAccounts: pkg.allowCustomAccounts,
      priceIdr: new Prisma.Decimal(pkg.priceIdr),
      reachHeadline: pkg.reachHeadline ?? null,
      bonusMirroringNote: pkg.bonusMirroringNote ?? null,
      allowedPaymentSchemes: [...pkg.allowedPaymentSchemes],
      isActive: true,
      includedAccounts,
    })
  })

  return { accountsById, idBySlug, packagesById, pkgIdBySku }
}

describe('Stage 4 — OrderPricingService Parity & OrderStateMachine Unit Tests', () => {
  it('matches official frontend golden pricing for multi-item A La Carte (Feed + Story)', () => {
    const { accountsById, idBySlug, packagesById } = buildFixtureCatalog()
    const hsId = idBySlug.get('hallosamarinda')!

    const fullResult = priceOrderFromCatalog(
      [
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          accountIds: [hsId],
        },
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'INSTASTORY',
          publicationStyle: 'SEPARATE',
          accountIds: [hsId],
        },
      ],
      'FULL',
      accountsById,
      packagesById,
    )

    expect(fullResult.serviceType).toBe('DIRECT_POST')
    expect(fullResult.totalIdr).toBe(750_000)
    expect(fullResult.payNowIdr).toBe(750_000)
    expect(fullResult.remainingAfterPayNowIdr).toBe(0)
    expect(fullResult.items).toHaveLength(2)
    expect(fullResult.items[0]!.subtotalIdr).toBe(500_000)
    expect(fullResult.items[1]!.subtotalIdr).toBe(250_000)

    const dpResult = priceOrderFromCatalog(
      [
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          accountIds: [hsId],
        },
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'INSTASTORY',
          publicationStyle: 'SEPARATE',
          accountIds: [hsId],
        },
      ],
      'DP',
      accountsById,
      packagesById,
    )
    expect(dpResult.totalIdr).toBe(750_000)
    expect(dpResult.payNowIdr).toBe(375_000)
    expect(dpResult.remainingAfterPayNowIdr).toBe(375_000)

    const invoiceResult = priceOrderFromCatalog(
      [
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          accountIds: [hsId],
        },
      ],
      'INVOICE',
      accountsById,
      packagesById,
    )
    expect(invoiceResult.totalIdr).toBe(500_000)
    expect(invoiceResult.payNowIdr).toBe(0)
    expect(invoiceResult.remainingAfterPayNowIdr).toBe(500_000)
  })

  it('matches official All In bundles (3, 5, 10 accounts including 10-account COLLAB) and Visit Talent', () => {
    const { accountsById, idBySlug, packagesById, pkgIdBySku } = buildFixtureCatalog()
    const tenSlugs = [
      'hallosamarinda',
      'busamsamarinda',
      'samarindaterkini',
      'samarindamedsos',
      'samarindaku',
      'busamsamarindaku',
      'balikpapanmedsos',
      'infobalikpapanku',
      'kaltimku',
      'hallokalimantan',
    ]
    const tenIds = tenSlugs.map((slug) => idBySlug.get(slug)!)

    // All In 3 Feed (10 accounts) with COLLAB is allowed (Admin splits into 2x5 clusters)
    const allIn10 = priceOrderFromCatalog(
      [
        {
          itemKind: 'ALL_IN_BUNDLE',
          packageId: pkgIdBySku.get('HLP-AIF-03')!,
          publicationStyle: 'COLLAB',
          accountIds: tenIds,
        },
      ],
      'FULL',
      accountsById,
      packagesById,
    )
    expect(allIn10.totalIdr).toBe(2_500_000)
    expect(allIn10.serviceType).toBe('DIRECT_POST')
    expect(allIn10.items[0]!.accounts).toHaveLength(10)

    // All In Story 5 = 700,000
    const allInStory5 = priceOrderFromCatalog(
      [
        {
          itemKind: 'ALL_IN_BUNDLE',
          packageId: pkgIdBySku.get('HLP-AIS-01')!,
          publicationStyle: 'SEPARATE',
          accountIds: tenIds.slice(0, 5),
        },
      ],
      'DP',
      accountsById,
      packagesById,
    )
    expect(allInStory5.totalIdr).toBe(700_000)
    expect(allInStory5.payNowIdr).toBe(350_000)

    // Multi-item combo: All In 1 Feed (1,000,000) + 1 A La Carte @samarindamedsos (400,000) + Visit Talent (2,500,000) = 3,900,000
    const combo = priceOrderFromCatalog(
      [
        {
          itemKind: 'ALL_IN_BUNDLE',
          packageId: pkgIdBySku.get('HLP-AIF-01')!,
          publicationStyle: 'COLLAB',
          accountIds: tenIds.slice(0, 3),
        },
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          accountIds: [idBySlug.get('samarindamedsos')!],
        },
        {
          itemKind: 'VISIT_PACKAGE',
          packageId: pkgIdBySku.get('HLP-VS-01')!,
        },
      ],
      'DP',
      accountsById,
      packagesById,
    )
    expect(combo.serviceType).toBe('VISIT_PRODUCTION')
    expect(combo.totalIdr).toBe(3_900_000)
    expect(combo.payNowIdr).toBe(1_950_000)
    expect(combo.remainingAfterPayNowIdr).toBe(1_950_000)
    expect(combo.items[2]!.accounts).toHaveLength(5)
    expect(combo.items[2]!.bonusMirroringSnapshot).toContain('@hallopedia.id')
  })

  it('matches Math.round DP 50% rounding for odd amounts and supports dynamic @hallopedia.id activation', () => {
    const oddTotal = new Prisma.Decimal('150001.00')
    expect(calculatePayNowDecimal(oddTotal, 'DP').toString()).toBe('75001')
    expect(Math.round(150_001 * 0.5)).toBe(75_001)

    const { accountsById, idBySlug, packagesById } = buildFixtureCatalog()
    const hubId = idBySlug.get('hallopedia')!
    const hub = accountsById.get(hubId)!

    // Default @hallopedia.id is non-sellable -> rejected with 422
    expect(() =>
      priceOrderFromCatalog(
        [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hubId],
          },
        ],
        'FULL',
        accountsById,
        packagesById,
      ),
    ).toThrowError(AppError)

    // Once Admin activates @hallopedia.id with official rate -> priced dynamically
    accountsById.set(hubId, {
      ...hub,
      isSellable: true,
      feedReelsPriceIdr: new Prisma.Decimal('600000.00'),
    })
    const dynamicHub = priceOrderFromCatalog(
      [
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          accountIds: [hubId],
        },
      ],
      'FULL',
      accountsById,
      packagesById,
    )
    expect(dynamicHub.totalIdr).toBe(600_000)
  })

  it('rejects illegal COLLAB, wrong All In account count, and disallowed payment schemes with 422', () => {
    const { accountsById, idBySlug, packagesById, pkgIdBySku } = buildFixtureCatalog()
    const hsId = idBySlug.get('hallosamarinda')!
    const bsId = idBySlug.get('busamsamarinda')!

    const expectAppErrorCode = (fn: () => unknown, expectedCode: string) => {
      try {
        fn()
        expect.unreachable(`Expected AppError(${expectedCode}) to be thrown`)
      } catch (err) {
        expect(err).toBeInstanceOf(AppError)
        expect((err as AppError).statusCode).toBe(422)
        expect((err as AppError).code).toBe(expectedCode)
      }
    }

    // COLLAB with 1 account -> 422 INVALID_COLLAB_COUNT
    expectAppErrorCode(
      () =>
        priceOrderFromCatalog(
          [
            {
              itemKind: 'A_LA_CARTE',
              contentFormat: 'FEED_REELS',
              publicationStyle: 'COLLAB',
              accountIds: [hsId],
            },
          ],
          'FULL',
          accountsById,
          packagesById,
        ),
      'INVALID_COLLAB_COUNT',
    )

    // COLLAB on Instastory -> 422 COLLAB_NOT_SUPPORTED_FOR_INSTASTORY
    expectAppErrorCode(
      () =>
        priceOrderFromCatalog(
          [
            {
              itemKind: 'A_LA_CARTE',
              contentFormat: 'INSTASTORY',
              publicationStyle: 'COLLAB',
              accountIds: [hsId, bsId],
            },
          ],
          'FULL',
          accountsById,
          packagesById,
        ),
      'COLLAB_NOT_SUPPORTED_FOR_INSTASTORY',
    )

    // ALL_IN_BUNDLE with wrong account count (2 instead of 3) -> 422 INVALID_ACCOUNT_COUNT
    expectAppErrorCode(
      () =>
        priceOrderFromCatalog(
          [
            {
              itemKind: 'ALL_IN_BUNDLE',
              packageId: pkgIdBySku.get('HLP-AIF-01')!,
              publicationStyle: 'SEPARATE',
              accountIds: [hsId, bsId],
            },
          ],
          'FULL',
          accountsById,
          packagesById,
        ),
      'INVALID_ACCOUNT_COUNT',
    )

    // Payment scheme intersection enforcement
    const visitId = pkgIdBySku.get('HLP-VS-01')!
    const visitPkg = packagesById.get(visitId)!
    packagesById.set(visitId, { ...visitPkg, allowedPaymentSchemes: ['FULL'] })

    expectAppErrorCode(
      () =>
        priceOrderFromCatalog(
          [{ itemKind: 'VISIT_PACKAGE', packageId: visitId }],
          'DP',
          accountsById,
          packagesById,
        ),
      'PAYMENT_SCHEME_NOT_ALLOWED',
    )

    // M3: ALL_IN_BUNDLE with allowCustomAccounts: false rejects accounts outside includedAccounts
    const allIn1Id = pkgIdBySku.get('HLP-AIF-01')!
    const allIn1Pkg = packagesById.get(allIn1Id)!
    packagesById.set(allIn1Id, { ...allIn1Pkg, allowCustomAccounts: false })
    const nonIncludedId = idBySlug.get('balikpapanmedsos')!
    const includedIds = allIn1Pkg.includedAccounts.map((acc) => acc.id)

    expectAppErrorCode(
      () =>
        priceOrderFromCatalog(
          [
            {
              itemKind: 'ALL_IN_BUNDLE',
              packageId: allIn1Id,
              publicationStyle: 'SEPARATE',
              accountIds: [includedIds[0]!, includedIds[1]!, nonIncludedId],
            },
          ],
          'FULL',
          accountsById,
          packagesById,
        ),
      'INVALID_ACCOUNT_SELECTION',
    )

    const validRestrictedAllIn = priceOrderFromCatalog(
      [
        {
          itemKind: 'ALL_IN_BUNDLE',
          packageId: allIn1Id,
          publicationStyle: 'SEPARATE',
          accountIds: includedIds,
        },
      ],
      'FULL',
      accountsById,
      packagesById,
    )
    expect(validRestrictedAllIn.totalIdr).toBe(1_000_000)

    // L1-R2: Guard against exceeding PostgreSQL Decimal(12,2) ceiling (9,999,999,999)
    const hugePkgId = pkgIdBySku.get('HLP-VS-01')!
    const hugePkg = packagesById.get(hugePkgId)!
    packagesById.set(hugePkgId, {
      ...hugePkg,
      priceIdr: new Prisma.Decimal('6000000000.00'),
      allowedPaymentSchemes: ['FULL'],
    })
    expectAppErrorCode(
      () =>
        priceOrderFromCatalog(
          [
            { itemKind: 'VISIT_PACKAGE', packageId: hugePkgId },
            { itemKind: 'VISIT_PACKAGE', packageId: hugePkgId },
          ],
          'FULL',
          accountsById,
          packagesById,
        ),
      'ORDER_TOTAL_LIMIT_EXCEEDED',
    )
  })

  it('enforces canonical OrderStateMachine transitions and terminal states', () => {
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'DP_PAID')).toBe(true)
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'PAID')).toBe(true)
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'EXPIRED')).toBe(true)
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'CANCELLED')).toBe(true)
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'PUBLISHED')).toBe(false)
    expect(canTransitionOrderStatus('WAITING_INVOICE_APPROVAL', 'INVOICE_APPROVED')).toBe(true)
    expect(canTransitionOrderStatus('WAITING_INVOICE_APPROVAL', 'EXPIRED')).toBe(false)

    // Terminal statuses have zero outgoing transitions
    expect(ORDER_TRANSITIONS.PUBLISHED).toEqual([])
    expect(ORDER_TRANSITIONS.EXPIRED).toEqual([])
    expect(ORDER_TRANSITIONS.CANCELLED).toEqual([])
    expect(canTransitionOrderStatus('EXPIRED', 'PENDING_PAYMENT')).toBe(false)
    expect(canTransitionOrderStatus('CANCELLED', 'PAID')).toBe(false)
    expect(canTransitionOrderStatus('PUBLISHED', 'SCHEDULED')).toBe(false)
  })
})
