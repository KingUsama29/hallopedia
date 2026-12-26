import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import {
  CATALOG_PACKAGES,
  MEDIA_ACCOUNTS,
  applySwitchItemsToAlaCarte,
  buildNotaSummaryTitle,
  buildRegionGroups,
  calculatePayNowAmount,
  deriveNotaServiceType,
  evaluateBundleVsAlaCarte,
  evaluateSmartSavings,
  formatCompactCount,
  formatPaymentSchemes,
  formatSyncedTimestamp,
  getAccountFormatPrice,
  getAccountsByIds,
  getSellableAccounts,
  isValidOrderNotaDraft,
  normalizeNotaDraft,
  resolveAccountPlatformLabel,
  resolveNotaLineItems,
  sanitizeExternalProfileUrl,
  sanitizeInstagramPermalink,
  sanitizeMediaThumbnailUrl,
} from '../app/data/catalog.ts'
import {
  ASSISTANT_TEMPLATE_CHIPS,
  buildDraftInquiryPrefill,
  resolveLocalAiReply,
} from '../app/data/assistant-widget.ts'
import {
  FOOTER_NAVIGATION,
  TRANSACTION_FAQ_ITEMS,
} from '../app/data/homepage-faq.ts'

console.log('=== Verifikasi Katalog Resmi Hallopedia, Nota Multi-Item & Smart Savings (02C.7) ===\n')

// 1. Verifikasi 15 Akun Sellable Resmi + 1 Brand Hub (@hallopedia.id), URL & Tarif Feed/Story
const EXPECTED_OFFICIAL_RATES = {
  hallosamarinda: { feed: 500_000, story: 250_000, region: 'SAMARINDA', url: 'https://www.instagram.com/hallosamarinda/' },
  busamsamarinda: { feed: 500_000, story: 250_000, region: 'SAMARINDA', url: 'https://www.instagram.com/busamsamarinda/' },
  samarindaterkini: { feed: 500_000, story: 250_000, region: 'SAMARINDA', url: 'https://www.instagram.com/samarindaterkini/' },
  samarindamedsos: { feed: 400_000, story: 200_000, region: 'SAMARINDA', url: 'https://www.instagram.com/samarindamedsos/' },
  samarindaku: { feed: 400_000, story: 200_000, region: 'SAMARINDA', url: 'https://www.instagram.com/samarindaku/' },
  busamsamarindaku: { feed: 400_000, story: 150_000, region: 'SAMARINDA', url: 'https://www.instagram.com/busamsamarindaku/' },
  soalsamarinda: { feed: 250_000, story: 100_000, region: 'SAMARINDA', url: 'https://www.instagram.com/soalsamarinda/' },
  samarindapedia: { feed: 250_000, story: 100_000, region: 'SAMARINDA', url: 'https://www.instagram.com/samarindapedia/' },
  balikpapanmedsos: { feed: 250_000, story: 250_000, region: 'BALIKPAPAN', url: 'https://www.instagram.com/balikpapanmedsos/' },
  infobalikpapanku: { feed: 350_000, story: 350_000, region: 'BALIKPAPAN', url: 'https://www.instagram.com/infobalikpapanku/' },
  soalbalikpapan: { feed: 100_000, story: 100_000, region: 'BALIKPAPAN', url: 'https://www.instagram.com/soalbalikpapan/' },
  hallobalikpapan: { feed: 100_000, story: 100_000, region: 'BALIKPAPAN', url: 'https://www.instagram.com/hallobalikpapanku/' },
  kaltimku: { feed: 500_000, story: 200_000, region: 'KALTIM_KALIMANTAN', url: 'https://www.instagram.com/kaltimku/' },
  hallokaltim: { feed: 250_000, story: 100_000, region: 'KALTIM_KALIMANTAN', url: 'https://www.instagram.com/hallokaltim/' },
  hallokalimantan: { feed: 350_000, story: 150_000, region: 'KALTIM_KALIMANTAN', url: 'https://www.instagram.com/hallokalimantan/' },
}

assert.equal(MEDIA_ACCOUNTS.length, 16, 'Harus terdapat 16 profil (15 sellable + 1 akun induk @hallopedia.id)')
const sellableAccounts = getSellableAccounts(MEDIA_ACCOUNTS)
assert.equal(sellableAccounts.length, 15, 'Harus terdapat tepat 15 akun sellable resmi')

const seenIds = new Set()
const seenHandles = new Set()
const seenUrls = new Set()

for (const account of MEDIA_ACCOUNTS) {
  assert.ok(!seenIds.has(account.id), `Duplicate account id: ${account.id}`)
  assert.ok(!seenHandles.has(account.handle), `Duplicate handle: ${account.handle}`)
  assert.ok(!seenUrls.has(account.profileUrl), `Duplicate profileUrl: ${account.profileUrl}`)
  seenIds.add(account.id)
  seenHandles.add(account.handle)
  seenUrls.add(account.profileUrl)
  assert.equal(account.monogram.length, 2, `Monogram ${account.id} harus 2 huruf`)
  assert.ok(account.isActive, `Akun ${account.id} harus aktif`)

  const safeUrl = sanitizeExternalProfileUrl(account.profileUrl)
  assert.ok(safeUrl?.startsWith('https://www.instagram.com/'), `URL Instagram tidak valid pada ${account.id}`)

  if (account.logoPath) {
    const diskPath = resolve('public', account.logoPath.replace(/^\//, ''))
    assert.ok(existsSync(diskPath), `File logo tidak ditemukan di disk: ${diskPath}`)
  }

  if (account.id === 'hallopedia') {
    assert.equal(account.isSellable, false, '@hallopedia.id default belum dijual satuan')
    assert.equal(getAccountFormatPrice(account, 'FEED_REELS'), null)
    assert.equal(getAccountFormatPrice(account, 'INSTASTORY'), null)
  } else {
    const spec = EXPECTED_OFFICIAL_RATES[account.id]
    assert.ok(spec, `Akun tidak dikenal: ${account.id}`)
    assert.equal(account.isSellable, true)
    assert.equal(account.regionCode, spec.region)
    assert.equal(safeUrl, spec.url)
    assert.equal(getAccountFormatPrice(account, 'FEED_REELS'), spec.feed)
    assert.equal(getAccountFormatPrice(account, 'INSTASTORY'), spec.story)
  }
}

const sellableRegionGroups = buildRegionGroups(MEDIA_ACCOUNTS, { sellableOnly: true })
assert.equal(sellableRegionGroups.length, 3, 'Harus terbentuk tepat 3 grup wilayah resmi')
assert.equal(sellableRegionGroups.find((g) => g.code === 'SAMARINDA')?.accountIds.length, 8)
assert.equal(sellableRegionGroups.find((g) => g.code === 'BALIKPAPAN')?.accountIds.length, 4)
assert.equal(sellableRegionGroups.find((g) => g.code === 'KALTIM_KALIMANTAN')?.accountIds.length, 3)

assert.equal(sanitizeExternalProfileUrl('javascript:alert(1)'), null)
assert.equal(sanitizeExternalProfileUrl('http://www.instagram.com/hallosamarinda/'), null)
console.log('[PASS] 15 akun resmi (3 grup wilayah: 8 SMD, 4 BPN, 3 Kaltim/Kalimantan) + @hallopedia.id terverifikasi')

// 2. Verifikasi 6 Paket Resmi (5 All In + 1 Visit Talent) & Skema Pembayaran
assert.equal(CATALOG_PACKAGES.length, 6, 'Harus terdapat 6 paket resmi')
const expectedPackages = [
  { sku: 'HLP-AIF-01', price: 1_000_000, count: 3, format: 'FEED_REELS', strategy: 'PICK_N_BUNDLE' },
  { sku: 'HLP-AIF-02', price: 1_500_000, count: 5, format: 'FEED_REELS', strategy: 'PICK_N_BUNDLE' },
  { sku: 'HLP-AIF-03', price: 2_500_000, count: 10, format: 'FEED_REELS', strategy: 'PICK_N_BUNDLE' },
  { sku: 'HLP-AIS-01', price: 700_000, count: 5, format: 'INSTASTORY', strategy: 'PICK_N_BUNDLE' },
  { sku: 'HLP-AIS-02', price: 1_000_000, count: 10, format: 'INSTASTORY', strategy: 'PICK_N_BUNDLE' },
  { sku: 'HLP-VS-01', price: 2_500_000, count: 5, format: 'VISIT_BUNDLE', strategy: 'FIXED_PACKAGE' },
]

for (const exp of expectedPackages) {
  const pkg = CATALOG_PACKAGES.find((p) => p.sku === exp.sku)
  assert.ok(pkg, `Paket ${exp.sku} wajib ada`)
  assert.equal(pkg.priceIdr, exp.price)
  assert.equal(pkg.requiredAccountCount, exp.count)
  assert.equal(pkg.contentFormat, exp.format)
  assert.equal(pkg.pricingStrategy, exp.strategy)
  assert.deepEqual(pkg.paymentSchemes, ['FULL', 'DP', 'INVOICE'])
  assert.equal(getAccountsByIds(pkg.includedAccountIds, MEDIA_ACCOUNTS).length, pkg.includedAccountIds.length)
}

const visitPkg = CATALOG_PACKAGES.find((p) => p.sku === 'HLP-VS-01')
assert.deepEqual(
  visitPkg.includedAccountIds,
  ['hallosamarinda', 'busamsamarinda', 'samarindaterkini', 'samarindaku', 'kaltimku'],
  'Paket Visit wajib memuat tepat 5 akun resmi (termasuk kaltimku, bukan samarindapedia)',
)
assert.ok(visitPkg.bonusMirroringNote?.includes('@hallopedia.id'))
console.log('[PASS] 5 Paket Hemat All In + 1 Paket Visit Talent (Rp 2.500.000, 5 akun resmi + Mirroring TikTok) lulus')

// 3. Verifikasi Nota Multi-Item (Feed + Story 1 Checkout), Anti-Tamper, Anti-Duplicate & Dynamic @hallopedia.id
const multiItemDraft = normalizeNotaDraft(
  {
    items: [
      { id: 'i-feed', itemKind: 'A_LA_CARTE', contentFormat: 'FEED_REELS', publicationStyle: 'SEPARATE', selectedAccountIds: ['hallosamarinda'] },
      { id: 'i-story', itemKind: 'A_LA_CARTE', contentFormat: 'INSTASTORY', publicationStyle: 'SEPARATE', selectedAccountIds: ['hallosamarinda'] },
    ],
    paymentScheme: 'DP',
  },
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(multiItemDraft.items.length, 2)
assert.equal(multiItemDraft.totalPriceIdr, 750_000, '1x Feed 500rb + 1x Instastory 250rb wajib = Rp 750.000')
assert.equal(multiItemDraft.payNowIdr, 375_000, 'DP 50% dari Rp 750.000 wajib = Rp 375.000')
assert.equal(calculatePayNowAmount(750_000, 'INVOICE'), 0)
assert.equal(deriveNotaServiceType(multiItemDraft.items), 'DIRECT_POST')

// Penolakan akun unsellable (@hallopedia.id) saat ini
assert.equal(
  isValidOrderNotaDraft(
    {
      items: [
        { id: 'i-bad', itemKind: 'A_LA_CARTE', contentFormat: 'FEED_REELS', publicationStyle: 'SEPARATE', selectedAccountIds: ['hallopedia'] },
      ],
      paymentScheme: 'FULL',
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  ),
  false,
  'Akun @hallopedia.id (isSellable: false) wajib ditolak masuk nota saat belum memiliki tarif resmi',
)

// Simulasi masa depan: @hallopedia.id diaktifkan Admin dengan tarif resmi -> langsung bisa dipesan tanpa ubah kode!
const futureAccounts = MEDIA_ACCOUNTS.map((acc) =>
  acc.id === 'hallopedia'
    ? { ...acc, isSellable: true, pricing: { feedReelsPriceIdr: 600_000, instastoryPriceIdr: 300_000 } }
    : acc,
)
const futureDraft = normalizeNotaDraft(
  {
    items: [
      { id: 'i-hp', itemKind: 'A_LA_CARTE', contentFormat: 'FEED_REELS', publicationStyle: 'SEPARATE', selectedAccountIds: ['hallopedia'] },
    ],
    paymentScheme: 'FULL',
  },
  futureAccounts,
  CATALOG_PACKAGES,
)
assert.equal(futureDraft.totalPriceIdr, 600_000, '@hallopedia.id harus otomatis bisa dipesan saat isSellable=true & bertarif')

// Anti-duplicate account exploit pada Paket All In (3 akun duplikat wajib ditolak)
assert.equal(
  isValidOrderNotaDraft(
    {
      items: [
        {
          id: 'i-dup',
          itemKind: 'ALL_IN_BUNDLE',
          packageId: 'pkg-allin-feed-3',
          packageSku: 'HLP-AIF-01',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'COLLAB',
          selectedAccountIds: ['hallosamarinda', 'hallosamarinda', 'hallosamarinda'],
        },
      ],
      paymentScheme: 'FULL',
    },
    MEDIA_ACCOUNTS,
    CATALOG_PACKAGES,
  ),
  false,
  'All In dengan akun duplikat wajib ditolak',
)
console.log('[PASS] Nota multi-item, anti-tamper, anti-duplikat All In, & kesiapan dinamis @hallopedia.id terverifikasi')

// 4. Verifikasi Smart Savings Advisor Dua Arah
// Arah 1A: 5 akun Feed Samarinda eceran (Rp 2.300.000) -> saran All In 2 (Rp 1.500.000, hemat Rp 800.000, missing=0)
const fiveFeedSavings = evaluateSmartSavings(
  [
    {
      id: 'i-f5',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: ['hallosamarinda', 'busamsamarinda', 'samarindaterkini', 'samarindamedsos', 'samarindaku'],
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(fiveFeedSavings.length, 1)
assert.equal(fiveFeedSavings[0].direction, 'UPGRADE_TO_ALL_IN')
assert.equal(fiveFeedSavings[0].targetPackageSku, 'HLP-AIF-02')
assert.equal(fiveFeedSavings[0].savingsIdr, 800_000)
assert.equal(fiveFeedSavings[0].missingSlotsCount, 0)

// Arah 1B-i: 4 akun Feed (3×500K + 1×400K = Rp 1.900.000) -> saran optimal All In 1 (Rp 1.000.000) + 1 satuan (Rp 400.000) = Rp 1.400.000 (hemat Rp 500.000)
const fourFeedMixedSavings = evaluateSmartSavings(
  [
    {
      id: 'i-f4-mixed',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: ['hallosamarinda', 'busamsamarinda', 'samarindaterkini', 'samarindamedsos'],
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(fourFeedMixedSavings.length, 1)
assert.equal(fourFeedMixedSavings[0].direction, 'UPGRADE_TO_ALL_IN')
assert.equal(fourFeedMixedSavings[0].targetPackageSku, 'HLP-AIF-01')
assert.equal(fourFeedMixedSavings[0].targetPriceIdr, 1_400_000)
assert.equal(fourFeedMixedSavings[0].savingsIdr, 500_000)
assert.equal(fourFeedMixedSavings[0].remainderAccountIds.length, 1)
assert.equal(fourFeedMixedSavings[0].missingSlotsCount, 0)

// Arah 1B-ii: 4 akun Feed 500K (Rp 2.000.000) -> tie-breaker memilih All In 2 (Rp 1.500.000, hemat Rp 500.000 + bonus 1 slot gratis!)
const fourFeedTopSavings = evaluateSmartSavings(
  [
    {
      id: 'i-f4-top',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: ['hallosamarinda', 'busamsamarinda', 'samarindaterkini', 'kaltimku'],
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(fourFeedTopSavings.length, 1)
assert.equal(fourFeedTopSavings[0].direction, 'UPGRADE_TO_ALL_IN')
assert.equal(fourFeedTopSavings[0].targetPackageSku, 'HLP-AIF-02')
assert.equal(fourFeedTopSavings[0].targetPriceIdr, 1_500_000)
assert.equal(fourFeedTopSavings[0].savingsIdr, 500_000)
assert.equal(fourFeedTopSavings[0].missingSlotsCount, 1)
assert.equal(fourFeedTopSavings[0].remainderAccountIds.length, 0)

// Arah 1B-iii: 4 akun Instastory (Rp 1.100.000) -> saran All In 1 Story (Rp 700.000, hemat Rp 400.000 + bonus 1 slot!)
const fourStorySavings = evaluateSmartSavings(
  [
    {
      id: 'i-s4',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'INSTASTORY',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: ['infobalikpapanku', 'hallosamarinda', 'busamsamarinda', 'samarindaterkini'],
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(fourStorySavings.length, 1)
assert.equal(fourStorySavings[0].direction, 'UPGRADE_TO_ALL_IN')
assert.equal(fourStorySavings[0].targetPackageSku, 'HLP-AIS-01')
assert.equal(fourStorySavings[0].savingsIdr, 400_000)
assert.equal(fourStorySavings[0].missingSlotsCount, 1)

// Arah 1C: 3 akun murah eceran (Rp 450.000 < All In 1 Rp 1.000.000) -> TIDAK boleh menyarankan All In
const threeCheapFeedSavings = evaluateSmartSavings(
  [
    {
      id: 'i-f3cheap',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: ['soalbalikpapan', 'hallobalikpapan', 'soalsamarinda'],
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(threeCheapFeedSavings.length, 0)

// Arah 2: All In 1 Feed (Rp 1.000.000) diisi 3 akun murah (Rp 450.000) -> wajib sarankan pindah ke tarif satuan!
const bundleOverpaySavings = evaluateSmartSavings(
  [
    {
      id: 'i-allin-cheap',
      itemKind: 'ALL_IN_BUNDLE',
      packageId: 'pkg-allin-feed-3',
      packageSku: 'HLP-AIF-01',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: ['soalbalikpapan', 'hallobalikpapan', 'soalsamarinda'],
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(bundleOverpaySavings.length, 1)
assert.equal(bundleOverpaySavings[0].direction, 'SWITCH_TO_ALA_CARTE')
assert.equal(bundleOverpaySavings[0].savingsIdr, 550_000)

const pickerComp = evaluateBundleVsAlaCarte(
  CATALOG_PACKAGES.find((p) => p.sku === 'HLP-AIF-01'),
  ['soalbalikpapan', 'hallobalikpapan', 'soalsamarinda'],
  MEDIA_ACCOUNTS,
)
assert.equal(pickerComp.isAlaCarteCheaper, true)
assert.equal(pickerComp.savingsVsBundleIdr, 550_000)

// Regresi Fix #1: Edit All In yang sudah ada lalu pindah ke Tarif Satuan WAJIB menghapus item All In lama (anti double-charge)
const switchedFeedItems = applySwitchItemsToAlaCarte(
  [
    {
      id: 'allin-edit-1',
      itemKind: 'ALL_IN_BUNDLE',
      packageId: 'pkg-allin-feed-3',
      packageSku: 'HLP-AIF-01',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'COLLAB',
      selectedAccountIds: ['hallosamarinda', 'busamsamarinda', 'samarindaterkini'],
    },
  ],
  {
    contentFormat: 'FEED_REELS',
    selectedAccountIds: ['soalbalikpapan', 'hallobalikpapan', 'soalsamarinda'],
    publicationStyle: 'COLLAB',
    removeItemIds: ['allin-edit-1'],
    newItemId: 'alacarte-feed-switched',
  },
)
const switchedFeedDraft = normalizeNotaDraft(
  { items: switchedFeedItems, paymentScheme: 'FULL' },
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(switchedFeedDraft.items.length, 1, 'Item All In lama wajib terhapus (tidak boleh ada 2 item / double-charge)')
assert.equal(switchedFeedDraft.totalPriceIdr, 450_000, 'Total setelah switch harus tepat Rp 450.000, bukan Rp 1.450.000')
assert.equal(switchedFeedDraft.items[0].itemKind, 'A_LA_CARTE')
assert.equal(switchedFeedDraft.items[0].publicationStyle, 'COLLAB', 'Gaya tayang COLLAB Feed/Reels wajib tetap terjaga')

const switchedStoryItems = applySwitchItemsToAlaCarte([], {
  contentFormat: 'INSTASTORY',
  selectedAccountIds: ['soalbalikpapan', 'hallobalikpapan', 'soalsamarinda'],
  publicationStyle: 'COLLAB',
  newItemId: 'alacarte-story-switched',
})
assert.equal(switchedStoryItems[0].publicationStyle, 'SEPARATE', 'Instastory wajib selalu SEPARATE meski input COLLAB')

// Regresi Fix #2: Smart Savings 11–15 akun (All In 10 akun termahal + sisa termurah satuan, tanpa osilasi)
const all15Ids = sellableAccounts.map((a) => a.id)
const fifteenFeedSavings = evaluateSmartSavings(
  [
    {
      id: 'i-f15',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: all15Ids,
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(fifteenFeedSavings.length, 1)
assert.equal(fifteenFeedSavings[0].direction, 'UPGRADE_TO_ALL_IN')
assert.equal(fifteenFeedSavings[0].targetPackageSku, 'HLP-AIF-03')
assert.equal(fifteenFeedSavings[0].bundleAccountIds.length, 10)
assert.equal(fifteenFeedSavings[0].remainderAccountIds.length, 5)
assert.equal(fifteenFeedSavings[0].missingSlotsCount, 0)
assert.equal(fifteenFeedSavings[0].currentPriceIdr, 5_100_000)
assert.equal(fifteenFeedSavings[0].targetPriceIdr, 3_450_000)
assert.equal(fifteenFeedSavings[0].savingsIdr, 1_650_000)

// Pastikan setelah split 10+5 Feed tidak ada saran berulang (zero oscillation)
const postSplitFeedSavings = evaluateSmartSavings(
  [
    {
      id: 'split-bundle',
      itemKind: 'ALL_IN_BUNDLE',
      packageId: fifteenFeedSavings[0].targetPackageId,
      packageSku: fifteenFeedSavings[0].targetPackageSku,
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: fifteenFeedSavings[0].bundleAccountIds,
    },
    {
      id: 'split-rem',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'FEED_REELS',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: fifteenFeedSavings[0].remainderAccountIds,
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(postSplitFeedSavings.length, 0, 'Setelah optimasi 10+5 Feed tidak boleh memicu saran berulang')

const fifteenStorySavings = evaluateSmartSavings(
  [
    {
      id: 'i-s15',
      itemKind: 'A_LA_CARTE',
      contentFormat: 'INSTASTORY',
      publicationStyle: 'SEPARATE',
      selectedAccountIds: all15Ids,
    },
  ],
  MEDIA_ACCOUNTS,
  CATALOG_PACKAGES,
)
assert.equal(fifteenStorySavings.length, 1)
assert.equal(fifteenStorySavings[0].direction, 'UPGRADE_TO_ALL_IN')
assert.equal(fifteenStorySavings[0].targetPackageSku, 'HLP-AIS-02')
assert.equal(fifteenStorySavings[0].bundleAccountIds.length, 10)
assert.equal(fifteenStorySavings[0].remainderAccountIds.length, 5)
assert.equal(fifteenStorySavings[0].currentPriceIdr, 2_750_000)
assert.equal(fifteenStorySavings[0].targetPriceIdr, 1_500_000)
assert.equal(fifteenStorySavings[0].savingsIdr, 1_250_000)

console.log('[PASS] Smart Savings Advisor dua arah (termasuk anti double-charge switch & split optimal 11-15 akun) lulus')

// 5. Verifikasi Helper Media, AI Lokal, FAQ & Footer
assert.equal(formatPaymentSchemes(['FULL', 'DP', 'INVOICE']), 'Penuh · DP 50% · Invoice')
assert.equal(formatCompactCount(1_300_000), '1,3 jt')
assert.ok(formatSyncedTimestamp('2026-12-01T10:00:00Z'))
assert.equal(resolveAccountPlatformLabel({ platform: 'TIKTOK' }), 'TIKTOK')
assert.equal(sanitizeInstagramPermalink('https://www.instagram.com/p/ABC123/'), 'https://www.instagram.com/p/ABC123/')
assert.equal(sanitizeInstagramPermalink('https://evil.example.com/p/ABC123/'), null)
assert.equal(sanitizeMediaThumbnailUrl('/images/kaltimku.jpg'), '/images/kaltimku.jpg')
assert.equal(sanitizeMediaThumbnailUrl('https://evil.example.com/x.jpg'), null)

assert.equal(ASSISTANT_TEMPLATE_CHIPS.length, 4)
const priceReply = resolveLocalAiReply('Berapa harga iklan Feed dan Instastory?', MEDIA_ACCOUNTS, CATALOG_PACKAGES, TRANSACTION_FAQ_ITEMS)
assert.ok(priceReply.text.includes('15 akun') && priceReply.text.includes('1.500.000'))
// Verifikasi jawaban AI lokal membaca nominal paket All In secara dinamis (tidak hardcoded)
const customPricePackages = CATALOG_PACKAGES.map((pkg) =>
  pkg.sku === 'HLP-AIF-01' ? { ...pkg, priceIdr: 1_125_000 } : pkg,
)
const dynamicPriceReply = resolveLocalAiReply('Berapa harga iklan Feed dan Instastory?', MEDIA_ACCOUNTS, customPricePackages, TRANSACTION_FAQ_ITEMS)
assert.ok(dynamicPriceReply.text.includes('1.125.000'), 'Jawaban AI lokal wajib mengikuti harga paket secara dinamis')
const visitReply = resolveLocalAiReply('Apa isi Paket Visit Talent?', MEDIA_ACCOUNTS, CATALOG_PACKAGES, TRANSACTION_FAQ_ITEMS)
assert.ok(visitReply.text.includes('2.500.000') && visitReply.text.includes('@hallopedia.id'))
const dirReply = resolveLocalAiReply('Daftar akun media Samarinda dan Balikpapan', MEDIA_ACCOUNTS, CATALOG_PACKAGES, TRANSACTION_FAQ_ITEMS)
assert.ok(dirReply.text.includes('@busamsamarindaku') && dirReply.text.includes('@hallokaltim'))
const collabReply = resolveLocalAiReply('Apakah paket All In bisa Collab?', MEDIA_ACCOUNTS, CATALOG_PACKAGES, TRANSACTION_FAQ_ITEMS)
assert.ok(collabReply.text.includes('All In Feed/Reels') && collabReply.text.includes('24 jam'))
const prefillText = buildDraftInquiryPrefill(multiItemDraft, MEDIA_ACCOUNTS, CATALOG_PACKAGES)
assert.ok(prefillText.includes('750.000') && prefillText.includes('DP 50%'))

const linesPreview = resolveNotaLineItems(multiItemDraft.items, MEDIA_ACCOUNTS, CATALOG_PACKAGES)
assert.equal(linesPreview.length, 2)
assert.ok(buildNotaSummaryTitle(multiItemDraft.items, MEDIA_ACCOUNTS, CATALOG_PACKAGES).includes('+ 1 Item Lainnya'))

const sectionEyebrowFiles = [
  'app/components/sections/CatalogSection.vue',
  'app/components/sections/MediaNetworkSection.vue',
  'app/components/sections/FaqSection.vue',
]
for (const sectionFile of sectionEyebrowFiles) {
  const src = readFileSync(resolve(sectionFile), 'utf8')
  assert.equal(/\b0[1-4]\s*\//.test(src), false, `${sectionFile} tidak boleh memakai penomoran section 0X /`)
}

assert.ok(TRANSACTION_FAQ_ITEMS.length >= 6)
assert.equal(FOOTER_NAVIGATION.length, 4)
console.log('[PASS] Helper media, AI lokal resmi 15 akun, FAQ & Footer terverifikasi')

// 6. Verifikasi Batas Modularitas (< 400 baris) & Kebersihan Copy Produksi di app/
function collectCodeFiles(dirPath) {
  const results = []
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectCodeFiles(fullPath))
    } else if (entry.name.endsWith('.vue') || entry.name.endsWith('.ts')) {
      results.push(fullPath)
    }
  }
  return results
}

const FORBIDDEN_INTERNAL_JARGON = ['SIAP SINKRONISASI API', 'DUMMY DATA', 'LOREM IPSUM', 'TAHAP 2A', 'TAHAP 2B', '(MODE UI)', 'SIMULASI']
const appRoot = resolve('app')
const codeFiles = collectCodeFiles(appRoot)
for (const filePath of codeFiles) {
  const content = readFileSync(filePath, 'utf8')
  const lineCount = content.split(/\r?\n/).length
  const relPath = relative(process.cwd(), filePath)
  assert.ok(
    lineCount <= 400,
    `File ${relPath} memiliki ${lineCount} baris (melebihi batas modular 400 baris)`,
  )
  if (filePath.endsWith('.vue')) {
    const upper = content.toUpperCase()
    for (const token of FORBIDDEN_INTERNAL_JARGON) {
      assert.equal(
        upper.includes(token),
        false,
        `File UI ${relPath} mengandung teks internal "${token}" yang tidak boleh tampil ke pengguna`,
      )
    }
  }
}
console.log(`[PASS] Seluruh ${codeFiles.length} file di app/ berada di bawah batas 400 baris dan bebas jargon internal.`)
console.log('\nSEMUA PENGECEKAN KATALOG RESMI & SMART SAVINGS LULUS (0 ERROR).')
