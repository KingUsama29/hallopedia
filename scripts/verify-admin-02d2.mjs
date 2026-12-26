import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildPreviewSeedOrders } from '../app/data/admin-analytics.ts'
import {
  filterEligiblePublicPackages,
  getPackageAvailabilityIssue,
  isBuiltInAccountId,
  isBuiltInPackageId,
  MIN_CATALOG_PRICE_IDR,
  sanitizeStoredCatalogOverrides,
  validateManagedAccountInput,
  validateManagedPackageInput,
} from '../app/data/admin-catalog.ts'
import {
  attachScheduleConflicts,
  buildAdminScheduleEntries,
  buildWitaMonthCalendar,
  computeScheduleKpis,
  filterAdminScheduleEntries,
  groupScheduleEntriesByDate,
} from '../app/data/admin-schedules.ts'
import {
  CATALOG_PACKAGES,
  evaluateSmartSavings,
  getSellableAccounts,
  MEDIA_ACCOUNTS,
  normalizeNotaDraft,
} from '../app/data/catalog.ts'
import { applyPreviewAdminAction } from '../app/data/order-chat-preview.ts'
import { applyOrderCancellation, applyPreviewInvoiceAction } from '../app/data/order-dashboard.ts'
import {
  applyPaymentExpiryIfDue,
  buildRepricedDraftFromOrder,
  createOrderRecordFromCheckout,
} from '../app/data/orders.ts'

const rootDir = resolve(process.cwd())
let passed = 0

function test(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`  [PASS] ${name}`)
  } catch (error) {
    console.error(`  [FAIL] ${name}`)
    throw error
  }
}

console.log('Running Hallopedia Admin 02D.2 verification (Schedules WITA & Dynamic Catalog)...')

function futureIsoDate(daysAhead) {
  const target = new Date(Date.now() + daysAhead * 86_400_000)
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), 12))
    .toISOString()
    .slice(0, 10)
}

function makeDirectOrder(orderCode, accountIds, dateIso, timeWita, status = 'SCHEDULED') {
  const draft = normalizeNotaDraft(
    {
      items: [
        {
          id: `item-${orderCode}`,
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          selectedAccountIds: accountIds,
        },
      ],
      paymentScheme: 'FULL',
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  const created = createOrderRecordFromCheckout(
    {
      customer: {
        id: `cust-${orderCode}`,
        fullName: `Klien ${orderCode}`,
        brandName: `Brand ${orderCode}`,
        whatsappNumber: '081234567890',
        email: 'klien@example.com',
        createdAt: '2026-12-20T04:00:00.000Z',
      },
      draft,
      brandName: `Brand ${orderCode}`,
      contactWhatsapp: '081234567890',
      paymentScheme: 'FULL',
      invoiceCompanyName: '',
      invoicePoNumber: '',
      targetPublishDate: dateIso,
      targetPublishTimeWita: timeWita,
      initialNotes: '',
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  if (!created.ok) throw new Error(created.error)
  let order = { ...created.order, id: `ord-${orderCode}`, orderCode }
  if (status === 'SCHEDULED' || status === 'PUBLISHED') {
    order = {
      ...order,
      status: 'BRIEF_SUBMITTED',
      paymentSummary: {
        ...order.paymentSummary,
        paidIdr: order.paymentSummary.totalIdr,
        remainingIdr: 0,
      },
    }
    const confirmed = applyPreviewAdminAction(order, {
      type: 'CONFIRM_SCHEDULE',
      date: dateIso,
      timeWita,
    })
    if (!confirmed.ok) throw new Error(confirmed.error)
    order = confirmed.order
  }
  if (status === 'PUBLISHED') {
    const published = applyPreviewAdminAction(order, {
      type: 'MARK_PUBLISHED',
      instagramUrl: 'https://www.instagram.com/reel/HallopediaTest02D2/',
    })
    if (!published.ok) throw new Error(published.error)
    order = published.order
  }
  return order
}

function makeVisitOrder(orderCode, dateIso, timeWita) {
  const draft = normalizeNotaDraft(
    {
      items: [
        {
          id: `visit-${orderCode}`,
          itemKind: 'PACKAGE',
          packageId: 'pkg-visit-talent-5',
          contentFormat: 'VISIT_BUNDLE',
          publicationStyle: 'SEPARATE',
          selectedAccountIds: [
            'hallosamarinda',
            'busamsamarinda',
            'samarindaterkini',
            'samarindaku',
            'kaltimku',
          ],
        },
      ],
      paymentScheme: 'INVOICE',
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  const created = createOrderRecordFromCheckout(
    {
      customer: {
        id: `cust-${orderCode}`,
        fullName: `PIC ${orderCode}`,
        brandName: `Brand Visit ${orderCode}`,
        whatsappNumber: '081255667788',
        email: 'visit@example.com',
        createdAt: '2026-12-20T04:00:00.000Z',
      },
      draft,
      brandName: `Brand Visit ${orderCode}`,
      contactWhatsapp: '081255667788',
      paymentScheme: 'INVOICE',
      invoiceCompanyName: `PT ${orderCode} Nusantara`,
      invoicePoNumber: 'PO-02D2',
      targetPublishDate: dateIso,
      targetPublishTimeWita: timeWita,
      visitLocation: 'Jl. Pangeran Antasari Samarinda',
      initialNotes: '',
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  if (!created.ok) throw new Error(created.error)
  const baseOrder = { ...created.order, id: `ord-${orderCode}`, orderCode }
  const approved = applyPreviewInvoiceAction(baseOrder, 'APPROVE_INVOICE')
  if (!approved.ok) throw new Error(approved.error)
  const confirmed = applyPreviewAdminAction(approved.order, {
    type: 'CONFIRM_SCHEDULE',
    date: dateIso,
    timeWita,
  })
  if (!confirmed.ok) throw new Error(confirmed.error)
  return confirmed.order
}

test('buildAdminScheduleEntries excludes CANCELLED, EXPIRED, PENDING_PAYMENT, and WAITING_INVOICE_APPROVAL', () => {
  const seeded = buildPreviewSeedOrders(MEDIA_ACCOUNTS, CATALOG_PACKAGES)
  // seeded[0] = BRIEF_SUBMITTED (included), seeded[1] = WAITING_INVOICE_APPROVAL (excluded)
  const pendingOrder = makeDirectOrder('HLP-2026-P01', ['hallosamarinda'], futureIsoDate(12), '10:00', 'PENDING_PAYMENT')
  const expiredOrder = applyPaymentExpiryIfDue(pendingOrder, Date.now(), { force: true })
  const cancelRes = applyOrderCancellation(pendingOrder, 'Batal uji', 'ADMIN')
  assert.equal(cancelRes.ok, true)

  const entries = buildAdminScheduleEntries([
    ...seeded,
    pendingOrder,
    expiredOrder,
    cancelRes.order,
  ])
  assert.equal(entries.length, 1, 'Only BRIEF_SUBMITTED seed order should enter active schedule')
  assert.equal(entries[0]?.orderCode, seeded[0]?.orderCode)
  assert.equal(entries[0]?.status, 'NEEDS_CONFIRMATION')
  assert.equal(entries[0]?.hasUnsettledDp, true)
})

test('attachScheduleConflicts detects VISIT_TIME_CLASH & ACCOUNT_SLOT_CLASH and ignores PUBLISHED orders', () => {
  const clashDate = futureIsoDate(14)
  const visitA = makeVisitOrder('HLP-2026-V01', clashDate, '14:00')
  const visitB = makeVisitOrder('HLP-2026-V02', clashDate, '14:00')
  const directA = makeDirectOrder('HLP-2026-D01', ['hallosamarinda', 'samarindaku'], clashDate, '19:00', 'SCHEDULED')
  const directB = makeDirectOrder('HLP-2026-D02', ['hallosamarinda'], clashDate, '19:00', 'SCHEDULED')
  const directPublished = makeDirectOrder('HLP-2026-D03', ['hallosamarinda'], clashDate, '19:00', 'PUBLISHED')
  const directDifferentSlot = makeDirectOrder('HLP-2026-D04', ['hallosamarinda'], clashDate, '20:00', 'SCHEDULED')

  const entries = buildAdminScheduleEntries([
    visitA,
    visitB,
    directA,
    directB,
    directPublished,
    directDifferentSlot,
  ])

  const eVisitA = entries.find((e) => e.orderCode === 'HLP-2026-V01')
  const eVisitB = entries.find((e) => e.orderCode === 'HLP-2026-V02')
  const eDirectA = entries.find((e) => e.orderCode === 'HLP-2026-D01')
  const eDirectB = entries.find((e) => e.orderCode === 'HLP-2026-D02')
  const ePublished = entries.find((e) => e.orderCode === 'HLP-2026-D03')
  const eDiff = entries.find((e) => e.orderCode === 'HLP-2026-D04')

  assert.equal(eVisitA?.conflicts[0]?.kind, 'VISIT_TIME_CLASH')
  assert.deepEqual(eVisitA?.conflicts[0]?.withOrderCodes, ['HLP-2026-V02'])
  assert.equal(eVisitB?.conflicts[0]?.kind, 'VISIT_TIME_CLASH')

  assert.equal(eDirectA?.conflicts[0]?.kind, 'ACCOUNT_SLOT_CLASH')
  assert.deepEqual(eDirectA?.conflicts[0]?.withOrderCodes, ['HLP-2026-D02'])
  assert.equal(eDirectB?.conflicts[0]?.kind, 'ACCOUNT_SLOT_CLASH')

  assert.equal(ePublished?.conflicts.length, 0, 'PUBLISHED order must not trigger conflicts')
  assert.equal(eDiff?.conflicts.length, 0, 'Different WITA hour must not conflict')

  // Direct re-run of attachScheduleConflicts must stay idempotent
  const rechecked = attachScheduleConflicts(entries)
  assert.equal(rechecked.filter((e) => e.conflicts.length > 0).length, 4)
})

test('computeScheduleKpis, filterAdminScheduleEntries, groupScheduleEntriesByDate & buildWitaMonthCalendar are accurate', () => {
  // Use a deterministic reference date 20 days ahead so it never collides with buildPreviewSeedOrders (+3 days)
  const testTodayIso = futureIsoDate(20)
  const testTomorrowIso = futureIsoDate(21)
  const nowMs = Date.parse(`${testTodayIso}T03:00:00.000Z`) // 11:00 WITA on testTodayIso
  const [calYear, calMonth] = testTodayIso.split('-').map(Number)

  const todayDirect = makeDirectOrder('HLP-2026-T01', ['hallosamarinda'], testTodayIso, '15:00', 'SCHEDULED')
  const tomorrowVisit = makeVisitOrder('HLP-2026-T02', testTomorrowIso, '10:00')
  const pubOrder = makeDirectOrder('HLP-2026-T03', ['kaltimku'], testTodayIso, '09:00', 'PUBLISHED')
  const seeded = buildPreviewSeedOrders(MEDIA_ACCOUNTS, CATALOG_PACKAGES)

  const entries = buildAdminScheduleEntries([todayDirect, tomorrowVisit, pubOrder, seeded[0]])
  const kpis = computeScheduleKpis(entries, nowMs)
  assert.equal(kpis.todayCount, 1)
  assert.equal(kpis.publishedCount, 1)
  assert.equal(kpis.unscheduledCount, 1)
  assert.ok(kpis.next7DaysCount >= 2)

  const filteredVisit = filterAdminScheduleEntries(entries, {
    serviceType: 'VISIT_PRODUCTION',
    status: 'ALL',
    accountHandle: 'ALL',
    query: '',
  })
  assert.equal(filteredVisit.length, 1)
  assert.equal(filteredVisit[0]?.orderCode, 'HLP-2026-T02')

  const filteredByHandle = filterAdminScheduleEntries(entries, {
    serviceType: 'ALL',
    status: 'ALL',
    accountHandle: '@kaltimku',
    query: '',
  })
  assert.equal(filteredByHandle.length, 2) // tomorrowVisit includes @kaltimku + pubOrder

  const grouped = groupScheduleEntriesByDate(entries, nowMs)
  assert.ok(grouped.datedGroups.some((g) => g.isToday && g.headingLabel.startsWith('Hari Ini')))
  assert.ok(grouped.datedGroups.some((g) => g.isTomorrow && g.headingLabel.startsWith('Besok')))

  const calendarCells = buildWitaMonthCalendar(calYear, calMonth - 1, entries, nowMs)
  assert.equal(calendarCells.length, 42, 'Monthly WITA calendar must render exact 6x7=42 day cells')
  const uniqueDates = new Set(calendarCells.map((c) => c.dateIso))
  assert.equal(uniqueDates.size, 42, 'All 42 calendar cells must represent distinct ISO dates')
  const todayCell = calendarCells.find((c) => c.dateIso === testTodayIso)
  assert.equal(todayCell?.isToday, true)
  assert.equal(todayCell?.directCount, 1)
  assert.equal(todayCell?.publishedCount, 1)
})

test('Activating @hallopedia.id lifts sellable accounts 15 -> 16 and integrates cleanly with Nota & Smart Savings', () => {
  assert.equal(getSellableAccounts(MEDIA_ACCOUNTS).length, 15)
  const hallopedia = MEDIA_ACCOUNTS.find((a) => a.id === 'hallopedia')
  assert.ok(hallopedia && hallopedia.isSellable === false)

  const res = validateManagedAccountInput(
    {
      name: hallopedia.name,
      handle: hallopedia.handle,
      profileUrl: hallopedia.profileUrl,
      regionCode: hallopedia.regionCode,
      regionLabel: hallopedia.regionLabel,
      monogram: hallopedia.monogram,
      isActive: true,
      isSellable: true,
      feedReelsPriceIdr: 600_000,
      instastoryPriceIdr: 300_000,
      brandNote: hallopedia.brandNote,
    },
    MEDIA_ACCOUNTS,
    'hallopedia',
  )
  assert.equal(res.ok, true)
  if (!res.ok) return

  const updatedAccounts = MEDIA_ACCOUNTS.map((a) => (a.id === 'hallopedia' ? res.account : a))
  assert.equal(getSellableAccounts(updatedAccounts).length, 16)

  // Selecting @hallopedia.id + 2 Samarinda accounts (total 1.600.000) should trigger All In 1 (Rp 1.000.000) savings!
  const draft = normalizeNotaDraft(
    {
      items: [
        {
          id: 'hlp-test',
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          selectedAccountIds: ['hallopedia', 'hallosamarinda', 'busamsamarinda'],
        },
      ],
      paymentScheme: 'FULL',
    },
    updatedAccounts,
    CATALOG_PACKAGES,
  )
  assert.equal(draft.totalPriceIdr, 1_600_000)
  const savings = evaluateSmartSavings(draft.items, updatedAccounts, CATALOG_PACKAGES)
  assert.equal(savings.length, 1)
  assert.equal(savings[0]?.targetPackageSku, 'HLP-AIF-01')
  assert.equal(savings[0]?.savingsIdr, 600_000)
})

test('validateManagedAccountInput & validateManagedPackageInput reject unsafe inputs and protect built-in IDs', () => {
  // Reject price < 50.000
  const lowPrice = validateManagedAccountInput(
    {
      name: 'Akun Uji',
      handle: '@akunuji',
      profileUrl: 'https://www.instagram.com/akunuji/',
      regionCode: 'SAMARINDA',
      isActive: true,
      isSellable: true,
      feedReelsPriceIdr: MIN_CATALOG_PRICE_IDR - 10_000,
      instastoryPriceIdr: null,
    },
    MEDIA_ACCOUNTS,
  )
  assert.equal(lowPrice.ok, false)

  // Reject javascript: or non-https URL
  const badUrl = validateManagedAccountInput(
    {
      name: 'Akun XSS',
      handle: '@akunxss',
      profileUrl: 'javascript:alert(1)',
      regionCode: 'SAMARINDA',
      isActive: true,
      isSellable: true,
      feedReelsPriceIdr: 200_000,
      instastoryPriceIdr: 100_000,
    },
    MEDIA_ACCOUNTS,
  )
  assert.equal(badUrl.ok, false)

  // Reject duplicate handle
  const dupHandle = validateManagedAccountInput(
    {
      name: 'Duplicate',
      handle: '@hallosamarinda',
      profileUrl: 'https://www.instagram.com/hallosamarinda/',
      regionCode: 'SAMARINDA',
      isActive: true,
      isSellable: true,
      feedReelsPriceIdr: 500_000,
      instastoryPriceIdr: 250_000,
    },
    MEDIA_ACCOUNTS,
  )
  assert.equal(dupHandle.ok, false)

  // Reject duplicate SKU
  const dupSku = validateManagedPackageInput(
    {
      sku: 'HLP-AIF-01',
      badgeLabel: 'ALL IN',
      name: 'Paket Duplikat',
      tagline: 'Deskripsi cukup panjang untuk validasi',
      contentFormat: 'FEED_REELS',
      priceIdr: 1_000_000,
      priceNote: 'Catatan',
      requiredAccountCount: 3,
      includedAccountIds: ['hallosamarinda', 'busamsamarinda', 'samarindaterkini'],
      paymentSchemes: ['FULL'],
      deliverables: ['1x tayang'],
      featured: false,
      isActive: true,
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  assert.equal(dupSku.ok, false)

  // Reject empty deliverables
  const noDeliverables = validateManagedPackageInput(
    {
      sku: 'HLP-VS-02',
      badgeLabel: 'VISIT',
      name: 'Paket Visit Balikpapan',
      tagline: 'Kunjungan produksi khusus Balikpapan',
      contentFormat: 'VISIT_BUNDLE',
      priceIdr: 2_800_000,
      priceNote: 'Termasuk kru produksi',
      requiredAccountCount: 2,
      includedAccountIds: ['balikpapanmedsos', 'infobalikpapanku'],
      paymentSchemes: ['FULL', 'DP'],
      deliverables: ['   '],
      featured: false,
      isActive: true,
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  assert.equal(noDeliverables.ok, false)

  // Valid custom Visit package succeeds
  const validVisit = validateManagedPackageInput(
    {
      sku: 'HLP-VS-02',
      badgeLabel: 'VISIT BALIKPAPAN',
      name: 'Paket Visit Produksi Balikpapan',
      tagline: 'Kunjungan produksi + talent khusus wilayah Balikpapan',
      contentFormat: 'VISIT_BUNDLE',
      priceIdr: 2_800_000,
      priceNote: 'Sudah termasuk talent & editing video',
      requiredAccountCount: 2,
      includedAccountIds: ['balikpapanmedsos', 'infobalikpapanku'],
      paymentSchemes: ['FULL', 'DP', 'INVOICE'],
      deliverables: ['1x Produksi Reels di lokasi Balikpapan', 'Mirroring TikTok @hallopedia.id'],
      reachHeadline: '2 Akun Utama Balikpapan',
      bonusMirroringNote: 'Mirroring ke TikTok @hallopedia.id',
      featured: false,
      isActive: true,
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  assert.equal(validVisit.ok, true)
  if (validVisit.ok) {
    assert.equal(isBuiltInPackageId(validVisit.pkg.id), false)
    assert.equal(validVisit.pkg.serviceType, 'VISIT_PRODUCTION')
    assert.equal(validVisit.pkg.pricingStrategy, 'FIXED_PACKAGE')
  }

  // Built-in guardrails
  assert.equal(isBuiltInAccountId('hallosamarinda'), true)
  assert.equal(isBuiltInAccountId('hallopedia'), true)
  assert.equal(isBuiltInAccountId('acc-custom-uji'), false)
  assert.equal(isBuiltInPackageId('pkg-visit-talent-5'), true)

  // Hardened storage payload sanitizer rejects unsafe profileUrl & tampered low price
  assert.equal(sanitizeStoredCatalogOverrides(null), null)
  assert.equal(sanitizeStoredCatalogOverrides({ accounts: [], packages: [] }), null)
  assert.equal(sanitizeStoredCatalogOverrides({ accounts: [{ bad: true }], packages: CATALOG_PACKAGES }), null)
  const tamperedAccountRes = sanitizeStoredCatalogOverrides({
    accounts: [{ ...MEDIA_ACCOUNTS[0], profileUrl: 'javascript:alert(1)' }],
    packages: CATALOG_PACKAGES,
  })
  assert.equal(tamperedAccountRes, null, 'Stored account with javascript: URL must be rejected')
  const tamperedPkgRes = sanitizeStoredCatalogOverrides({
    accounts: MEDIA_ACCOUNTS,
    packages: [{ ...CATALOG_PACKAGES[0], priceIdr: 100 }],
  })
  assert.equal(tamperedPkgRes, null, 'Stored package below MIN_CATALOG_PRICE_IDR must be rejected')
  const validStored = sanitizeStoredCatalogOverrides({
    accounts: MEDIA_ACCOUNTS,
    packages: CATALOG_PACKAGES,
    updatedAt: '2026-12-20T12:00:00.000Z',
  })
  assert.equal(validStored?.accounts.length, MEDIA_ACCOUNTS.length)
  assert.equal(validStored?.packages.length, CATALOG_PACKAGES.length)
})

test('PICK_N_BUNDLE rejects non-sellable & format-incompatible accounts; Storefront hides packages below quota', () => {
  // @hallopedia.id has isSellable: false -> selecting it with 2 others for a 3-account All In must fail
  const hubInAllIn = validateManagedPackageInput(
    {
      sku: 'HLP-AIF-99',
      badgeLabel: 'ALL IN UJI',
      name: 'All In Uji Hub Non-Jual',
      tagline: 'Tidak boleh memuat akun hub non-jual',
      contentFormat: 'FEED_REELS',
      priceIdr: 900_000,
      priceNote: 'Uji',
      requiredAccountCount: 3,
      includedAccountIds: ['hallopedia', 'hallosamarinda', 'busamsamarinda'],
      paymentSchemes: ['FULL'],
      deliverables: ['1x tayang'],
      featured: false,
      isActive: true,
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  )
  assert.equal(hubInAllIn.ok, false, 'All In bundle must reject non-sellable @hallopedia.id')

  // Feed-only account (instastoryPriceIdr: null) cannot enter All In Instastory
  const feedOnlyAccount = {
    ...MEDIA_ACCOUNTS[0],
    id: 'acc-feed-only',
    handle: '@feedonly',
    pricing: { feedReelsPriceIdr: 300_000, instastoryPriceIdr: null },
  }
  const feedOnlyInStory = validateManagedPackageInput(
    {
      sku: 'HLP-AIS-99',
      badgeLabel: 'ALL IN STORY',
      name: 'All In Story Uji Format',
      tagline: 'Tidak boleh memuat akun tanpa tarif Instastory',
      contentFormat: 'INSTASTORY',
      priceIdr: 500_000,
      priceNote: 'Uji',
      requiredAccountCount: 2,
      includedAccountIds: ['acc-feed-only', 'hallosamarinda'],
      paymentSchemes: ['FULL'],
      deliverables: ['1x story'],
      featured: false,
      isActive: true,
    },
    [...MEDIA_ACCOUNTS, feedOnlyAccount],
    CATALOG_PACKAGES,
  )
  assert.equal(feedOnlyInStory.ok, false, 'All In Instastory must reject accounts with null instastoryPriceIdr')

  // Deactivating all 5 Visit accounts hides HLP-VS-01 from Storefront & surfaces Admin issue warning
  const visitIds = new Set(['hallosamarinda', 'busamsamarinda', 'samarindaterkini', 'samarindaku', 'kaltimku'])
  const withoutVisitAccounts = MEDIA_ACCOUNTS.map((a) => (visitIds.has(a.id) ? { ...a, isActive: false } : a))
  const visitPkg = CATALOG_PACKAGES.find((p) => p.id === 'pkg-visit-talent-5')
  assert.ok(visitPkg)
  assert.ok(getPackageAvailabilityIssue(visitPkg, withoutVisitAccounts))
  const publicAfterVisitOff = filterEligiblePublicPackages(withoutVisitAccounts, CATALOG_PACKAGES)
  assert.equal(publicAfterVisitOff.some((p) => p.id === 'pkg-visit-talent-5'), false)

  // Deactivating 6 sellable accounts (leaving 9 sellable) hides 10-account All In packages
  const sixSellableIds = new Set(MEDIA_ACCOUNTS.filter((a) => a.isSellable).slice(0, 6).map((a) => a.id))
  const onlyNineSellable = MEDIA_ACCOUNTS.map((a) => (sixSellableIds.has(a.id) ? { ...a, isActive: false } : a))
  const publicWithNine = filterEligiblePublicPackages(onlyNineSellable, CATALOG_PACKAGES)
  assert.equal(publicWithNine.some((p) => p.sku === 'HLP-AIF-03'), false, '10-account All In Feed must be hidden when only 9 sellable exist')
  assert.equal(publicWithNine.some((p) => p.sku === 'HLP-AIS-02'), false, '10-account All In Story must be hidden when only 9 sellable exist')
  assert.equal(publicWithNine.some((p) => p.sku === 'HLP-AIF-01'), true, '3-account All In Feed remains available')
})

test('Issued OrderRecord stays immutable after Admin tariff edit, while Recreate Nota uses updated price', () => {
  const originalOrder = makeDirectOrder('HLP-2026-IMM', ['hallosamarinda'], futureIsoDate(18), '19:00', 'PENDING_PAYMENT')
  assert.equal(originalOrder.paymentSummary.totalIdr, 500_000)
  const expiredOrder = applyPaymentExpiryIfDue(originalOrder, Date.now(), { force: true })
  assert.equal(expiredOrder.status, 'EXPIRED')

  // Admin updates @hallosamarinda Feed/Reels price 500_000 -> 650_000
  const updatedAccounts = MEDIA_ACCOUNTS.map((a) =>
    a.id === 'hallosamarinda'
      ? { ...a, pricing: { ...a.pricing, feedReelsPriceIdr: 650_000 } }
      : a,
  )

  // Existing issued order snapshot remains immutable at Rp 500.000
  assert.equal(expiredOrder.paymentSummary.totalIdr, 500_000)
  assert.equal(expiredOrder.itemsSnapshot?.[0]?.subtotalIdr, 500_000)

  // Recreating draft from expired order re-prices to new Rp 650.000 with priceChanged=true
  const recreated = buildRepricedDraftFromOrder(expiredOrder, updatedAccounts, CATALOG_PACKAGES)
  assert.equal(recreated.ok, true)
  if (recreated.ok) {
    assert.equal(recreated.draft.totalPriceIdr, 650_000)
    assert.equal(recreated.priceChanged, true)
    assert.equal(recreated.previousTotalIdr, 500_000)
    assert.equal(recreated.droppedItemsCount, 0)
  }
})

function collectFiles(dirPath) {
  const results = []
  for (const entry of readdirSync(dirPath)) {
    const full = join(dirPath, entry)
    if (statSync(full).isDirectory()) results.push(...collectFiles(full))
    else results.push(full)
  }
  return results
}

test('Architecture & Dark Mode Teleport guardrails for 02D.2 Admin views & modals', () => {
  const newVueFiles = [
    resolve(rootDir, 'app/pages/admin/schedules.vue'),
    resolve(rootDir, 'app/pages/admin/catalog.vue'),
    resolve(rootDir, 'app/components/admin/AdminScheduleTimeline.vue'),
    resolve(rootDir, 'app/components/admin/AdminScheduleCalendar.vue'),
    resolve(rootDir, 'app/components/admin/AdminScheduleActionModal.vue'),
    resolve(rootDir, 'app/components/admin/AdminCatalogAccountsPanel.vue'),
    resolve(rootDir, 'app/components/admin/AdminCatalogPackagesPanel.vue'),
    resolve(rootDir, 'app/components/admin/AdminAccountEditorModal.vue'),
    resolve(rootDir, 'app/components/admin/AdminPackageEditorModal.vue'),
  ]
  for (const file of newVueFiles) {
    const content = readFileSync(file, 'utf8')
    assert.equal(content.includes('localStorage'), false, `Direct localStorage found in ${file}`)
    assert.equal(content.includes('v-html'), false, `Unsafe v-html found in ${file}`)
  }

  const teleportModals = [
    resolve(rootDir, 'app/components/admin/AdminScheduleActionModal.vue'),
    resolve(rootDir, 'app/components/admin/AdminAccountEditorModal.vue'),
    resolve(rootDir, 'app/components/admin/AdminPackageEditorModal.vue'),
  ]
  for (const modalFile of teleportModals) {
    const content = readFileSync(modalFile, 'utf8')
    assert.equal(
      content.includes(':data-admin-theme="adminTheme"'),
      true,
      `Teleport modal ${modalFile} must bind :data-admin-theme="adminTheme" for Dark Mode parity`,
    )
    assert.equal(
      content.includes('useModalAccessibility'),
      true,
      `Teleport modal ${modalFile} must use useModalAccessibility for focus trap & Escape`,
    )
  }

  const accountModalVue = readFileSync(resolve(rootDir, 'app/components/admin/AdminAccountEditorModal.vue'), 'utf8')
  const packageModalVue = readFileSync(resolve(rootDir, 'app/components/admin/AdminPackageEditorModal.vue'), 'utf8')
  assert.equal(
    accountModalVue.includes('String(raw ?? \'\').replace('),
    true,
    'AdminAccountEditorModal must coerce numeric inputs via String() before .replace()',
  )
  assert.equal(
    packageModalVue.includes('String(form.priceStr ?? \'\').replace('),
    true,
    'AdminPackageEditorModal must coerce numeric inputs via String() before .replace()',
  )

  const defaultLayout = readFileSync(resolve(rootDir, 'app/layouts/default.vue'), 'utf8')
  assert.equal(
    defaultLayout.includes('hydrateCatalogOverrides'),
    true,
    'default.vue must hydrate catalog overrides onMounted for 2-way Storefront sync',
  )

  // P0 hydration-race guardrail: all draft/recreate entrypoints must hydrate catalog overrides first
  const hydrationConsumers = [
    resolve(rootDir, 'app/composables/useOrderDraft.ts'),
    resolve(rootDir, 'app/components/sections/CatalogSection.vue'),
    resolve(rootDir, 'app/pages/checkout.vue'),
    resolve(rootDir, 'app/components/ui/FloatingAssistantWidget.vue'),
    resolve(rootDir, 'app/pages/dashboard/orders/[id].vue'),
  ]
  for (const file of hydrationConsumers) {
    const content = readFileSync(file, 'utf8')
    assert.equal(
      content.includes('hydrateCatalogOverrides'),
      true,
      `Missing hydrateCatalogOverrides() guardrail in ${file}`,
    )
  }

  // P1 security + ARIA + confirmation guardrails
  const calendarVue = readFileSync(resolve(rootDir, 'app/components/admin/AdminScheduleCalendar.vue'), 'utf8')
  assert.equal(calendarVue.includes('sanitizeInstagramPermalink'), true, 'Calendar must sanitize IG permalink')
  assert.equal(calendarVue.includes('role="grid"'), false, 'Calendar 42-button container must not use invalid role="grid"')

  const schedulesVue = readFileSync(resolve(rootDir, 'app/pages/admin/schedules.vue'), 'utf8')
  const catalogVue = readFileSync(resolve(rootDir, 'app/pages/admin/catalog.vue'), 'utf8')
  assert.equal(schedulesVue.includes('role="tabpanel"') && schedulesVue.includes('ArrowRight'), true, 'schedules.vue tablist must support ArrowRight & tabpanel')
  assert.equal(catalogVue.includes('role="tabpanel"') && catalogVue.includes('ArrowRight'), true, 'catalog.vue tablist must support ArrowRight & tabpanel')
  assert.equal(catalogVue.includes('pendingDelete'), true, 'catalog.vue must confirm before deleting custom entries')
  assert.equal(catalogVue.includes('Override Lokal Aktif'), false, 'catalog.vue must not expose developer jargon copy')

  // Every .ts and .vue file in app/ must stay <= 400 lines
  const allAppFiles = collectFiles(resolve(rootDir, 'app')).filter((f) => f.endsWith('.ts') || f.endsWith('.vue'))
  for (const file of allAppFiles) {
    const lineCount = readFileSync(file, 'utf8').split(/\r?\n/).length
    assert.ok(lineCount <= 400, `File exceeds 400 lines (${lineCount}): ${file}`)
  }
})

console.log(`All ${passed} Admin 02D.2 tests passed.`)
