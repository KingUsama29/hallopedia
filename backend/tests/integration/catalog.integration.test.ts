import { Prisma, PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedCatalog } from '../../prisma/seed.js'
import { createApp } from '../../src/app.js'
import { loadEnv, type AppEnv } from '../../src/config/env.js'

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

const parsedTestDbName = new URL(TEST_DB_URL).pathname.replace(/^\//, '')
if (!parsedTestDbName.endsWith('_test')) {
  throw new Error(
    `Safety guard: catalog integration tests must target a *_test DB (got "${parsedTestDbName}").`,
  )
}

const TEST_ORIGIN = 'http://localhost:3000'
const ADMIN_EMAIL = 'catalog-admin@stage3.test'
const CUSTOMER_EMAIL = 'catalog-customer@stage3.test'
const TEST_PASSWORD = 'StrongCatalogPass2026'

function buildCatalogTestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DB_URL,
    FRONTEND_ORIGIN: TEST_ORIGIN,
    JWT_ACCESS_SECRET: 'catalog-test-access-secret-minimum-32-chars-01',
    JWT_REFRESH_SECRET: 'catalog-test-refresh-secret-minimum-32-chars-02',
    JWT_ISSUER: 'hallopedia-api',
    MIDTRANS_SERVER_KEY: 'test-midtrans-server-key-sandbox',
    MIDTRANS_CLIENT_KEY: 'test-midtrans-client-key-sandbox',
    MIDTRANS_IS_PRODUCTION: 'false',
    ORDER_PAYMENT_EXPIRY_HOURS: '12',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: './storage',
  })
}

function toCookieHeader(setCookieHeader: string | string[] | undefined): string {
  if (!setCookieHeader) return ''
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader]
  return arr
    .map((entry) => entry.split(';')[0] ?? '')
    .filter(Boolean)
    .join('; ')
}

describe('Stage 3 — Public Catalog API & Admin Catalog CRUD', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DB_URL } },
  })
  const env = buildCatalogTestEnv()
  const app = createApp(env, {
    prisma,
    rateLimitOverrides: {
      generalLimit: 500,
      authLimit: 100,
      adminLoginLimit: 100,
      registerLimit: 100,
    },
  })

  let adminCookie = ''
  let customerCookie = ''
  let customerId = ''

  async function cleanupCustomTestRows() {
    await prisma.orderItemAccount.deleteMany({
      where: {
        orderItem: { order: { orderCode: { startsWith: 'HLP-CAT3-' } } },
      },
    })
    await prisma.orderItem.deleteMany({
      where: { order: { orderCode: { startsWith: 'HLP-CAT3-' } } },
    })
    await prisma.order.deleteMany({
      where: { orderCode: { startsWith: 'HLP-CAT3-' } },
    })
    await prisma.packageAccount.deleteMany({
      where: {
        OR: [
          { package: { sku: { startsWith: 'HLP-T3-' } } },
          { mediaAccount: { handle: { startsWith: '@cat3test' } } },
        ],
      },
    })
    await prisma.package.deleteMany({
      where: { sku: { startsWith: 'HLP-T3-' } },
    })
    await prisma.mediaAccount.deleteMany({
      where: { handle: { startsWith: '@cat3test' } },
    })
    await prisma.mediaAccount.updateMany({
      where: { slug: 'hallopedia' },
      data: {
        isActive: true,
        isSellable: false,
        feedReelsPriceIdr: null,
        instastoryPriceIdr: null,
      },
    })
  }

  beforeAll(async () => {
    await prisma.$connect()
    await cleanupCustomTestRows()
    await seedCatalog(prisma)

    await prisma.profile.deleteMany({
      where: { email: { in: [ADMIN_EMAIL, CUSTOMER_EMAIL] } },
    })

    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12)
    await prisma.profile.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash,
        fullName: 'Admin Katalog Stage 3',
        whatsappNumber: '081122334455',
        brandName: 'PT Hallopedia',
        role: 'ADMIN',
      },
    })
    const customer = await prisma.profile.create({
      data: {
        email: CUSTOMER_EMAIL,
        passwordHash,
        fullName: 'Customer Stage 3',
        whatsappNumber: '081233445566',
        brandName: 'Brand Uji Stage 3',
        role: 'CUSTOMER',
      },
    })
    customerId = customer.id

    const adminLogin = await request(app)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: ADMIN_EMAIL, password: TEST_PASSWORD })
    expect(adminLogin.status).toBe(200)
    adminCookie = toCookieHeader(adminLogin.headers['set-cookie'])

    const custLogin = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: CUSTOMER_EMAIL, password: TEST_PASSWORD })
    expect(custLogin.status).toBe(200)
    customerCookie = toCookieHeader(custLogin.headers['set-cookie'])
  }, 20_000)

  beforeEach(async () => {
    await cleanupCustomTestRows()
    await seedCatalog(prisma)
  })

  afterAll(async () => {
    await cleanupCustomTestRows()
    await seedCatalog(prisma)
    await prisma.profile.deleteMany({
      where: { email: { in: [ADMIN_EMAIL, CUSTOMER_EMAIL] } },
    })
    await prisma.$disconnect()
  })

  it('serves GET /api/catalog publicly with cache header, numeric IDR pricing, UUID links, and hides inactive items', async () => {
    const res = await request(app).get('/api/catalog')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('public, max-age=60')
    expect(res.body.success).toBe(true)

    const { accounts, sellableAccounts, packages } = res.body.data as {
      accounts: Array<{
        id: string
        slug: string
        handle: string
        isActive: boolean
        isSellable: boolean
        pricing: { feedReelsPriceIdr: number | null; instastoryPriceIdr: number | null }
      }>
      sellableAccounts: Array<{ id: string; slug: string }>
      packages: Array<{
        id: string
        sku: string
        priceIdr: number
        includedAccountIds: string[]
      }>
    }

    expect(accounts).toHaveLength(16)
    expect(sellableAccounts).toHaveLength(15)
    expect(packages).toHaveLength(6)

    const hallosamarinda = accounts.find((a) => a.slug === 'hallosamarinda')
    expect(hallosamarinda?.pricing.feedReelsPriceIdr).toBe(500000)
    expect(hallosamarinda?.pricing.instastoryPriceIdr).toBe(250000)

    const hub = accounts.find((a) => a.slug === 'hallopedia')
    expect(hub?.isSellable).toBe(false)
    expect(hub?.pricing.feedReelsPriceIdr).toBeNull()
    expect(sellableAccounts.some((a) => a.slug === 'hallopedia')).toBe(false)

    const visitPkg = packages.find((p) => p.sku === 'HLP-VS-01')
    expect(visitPkg?.priceIdr).toBe(2500000)
    expect(visitPkg?.includedAccountIds).toHaveLength(5)
    const accountIdSet = new Set(accounts.map((a) => a.id))
    for (const id of visitPkg?.includedAccountIds ?? []) {
      expect(accountIdSet.has(id)).toBe(true)
    }

    // Create an inactive custom account and ensure public /api/catalog NEVER exposes it
    const hiddenAcc = await request(app)
      .post('/api/admin/media-accounts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        name: 'Hidden Media',
        handle: '@cat3test_hidden',
        profileUrl: 'https://www.instagram.com/cat3test_hidden/',
        regionCode: 'SAMARINDA',
        isActive: false,
        isSellable: true,
        feedReelsPriceIdr: 200000,
        instastoryPriceIdr: 100000,
      })
    expect(hiddenAcc.status).toBe(201)

    const afterHidden = await request(app).get('/api/catalog')
    expect(afterHidden.status).toBe(200)
    expect(
      afterHidden.body.data.accounts.some(
        (a: { handle: string }) => a.handle === '@cat3test_hidden',
      ),
    ).toBe(false)
  })

  it('enforces ADMIN RBAC (401/403) and strict validation (400) on catalog mutations', async () => {
    // Unauthenticated blocked with 401
    const anonList = await request(app).get('/api/admin/media-accounts')
    expect(anonList.status).toBe(401)

    // CUSTOMER blocked with 403 on all admin catalog routes
    const custListAcc = await request(app)
      .get('/api/admin/media-accounts')
      .set('Cookie', customerCookie)
    expect(custListAcc.status).toBe(403)

    const custCreateAcc = await request(app)
      .post('/api/admin/media-accounts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerCookie)
      .send({
        name: 'Customer Evil',
        handle: '@cat3test_evil',
        profileUrl: 'https://www.instagram.com/cat3test_evil/',
        regionCode: 'SAMARINDA',
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: 200000,
      })
    expect(custCreateAcc.status).toBe(403)

    const custListPkg = await request(app)
      .get('/api/admin/packages')
      .set('Cookie', customerCookie)
    expect(custListPkg.status).toBe(403)

    // Invalid UUID param rejected with 400 (never 500)
    const badUuid = await request(app)
      .delete('/api/admin/packages/not-a-valid-uuid')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(badUuid.status).toBe(400)
    expect(badUuid.body.code).toBe('VALIDATION_ERROR')

    // Negative price rejected with 400
    const negPrice = await request(app)
      .post('/api/admin/media-accounts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        name: 'Negative Price',
        handle: '@cat3test_neg',
        profileUrl: 'https://www.instagram.com/cat3test_neg/',
        regionCode: 'SAMARINDA',
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: -50000,
      })
    expect(negPrice.status).toBe(400)

    // Non-HTTPS URL & mass-assignment field (isBuiltIn) rejected with 400
    const badUrlAndStrict = await request(app)
      .post('/api/admin/media-accounts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        name: 'Unsafe Link',
        handle: '@cat3test_unsafe',
        profileUrl: 'javascript:alert(1)',
        regionCode: 'SAMARINDA',
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: 200000,
        isBuiltIn: true,
      })
    expect(badUrlAndStrict.status).toBe(400)
  })

  it('supports Admin MediaAccount CRUD, @hallopedia.id activation price guard (422 -> 200), and 409 delete protection', async () => {
    const listRes = await request(app)
      .get('/api/admin/media-accounts')
      .set('Cookie', adminCookie)
    expect(listRes.status).toBe(200)
    expect(listRes.headers['cache-control']).toBe('no-store')
    const hub = (listRes.body.data as Array<{ id: string; slug: string }>).find(
      (a) => a.slug === 'hallopedia',
    )
    expect(hub).toBeDefined()

    // Activating @hallopedia.id without any price rejected with 422
    const activateNoPrice = await request(app)
      .patch(`/api/admin/media-accounts/${hub!.id}/status`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ isSellable: true })
    expect(activateNoPrice.status).toBe(422)
    expect(activateNoPrice.body.code).toBe('SELLABLE_PRICE_REQUIRED')

    // Activating @hallopedia.id WITH positive prices succeeds and lifts public sellable count 15 -> 16
    const activateOk = await request(app)
      .patch(`/api/admin/media-accounts/${hub!.id}/status`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ isSellable: true, feedReelsPriceIdr: 500000, instastoryPriceIdr: 250000 })
    expect(activateOk.status).toBe(200)
    expect(activateOk.body.data.isSellable).toBe(true)
    expect(activateOk.body.data.pricing.feedReelsPriceIdr).toBe(500000)

    const publicAfterActivate = await request(app).get('/api/catalog')
    expect(publicAfterActivate.body.data.sellableAccounts).toHaveLength(16)

    // Deleting built-in account returns 409 BUILTIN_RESOURCE_PROTECTED
    const deleteBuiltIn = await request(app)
      .delete(`/api/admin/media-accounts/${hub!.id}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(deleteBuiltIn.status).toBe(409)
    expect(deleteBuiltIn.body.code).toBe('BUILTIN_RESOURCE_PROTECTED')

    // Create custom media account
    const created = await request(app)
      .post('/api/admin/media-accounts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        name: 'Kaltim Promo Uji',
        handle: 'cat3test_kaltim',
        profileUrl: 'https://www.instagram.com/cat3test_kaltim/',
        regionCode: 'KALTIM_KALIMANTAN',
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: 300000,
        instastoryPriceIdr: 150000,
      })
    expect(created.status).toBe(201)
    expect(created.body.data.handle).toBe('@cat3test_kaltim')
    const customAccountId = created.body.data.id as string

    // Duplicate handle rejected with 409
    const dupHandle = await request(app)
      .post('/api/admin/media-accounts')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        name: 'Duplikat Handle',
        handle: '@CAT3TEST_KALTIM',
        profileUrl: 'https://www.instagram.com/cat3test_kaltim2/',
        regionCode: 'SAMARINDA',
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: 250000,
      })
    expect(dupHandle.status).toBe(409)
    expect(dupHandle.body.code).toBe('HANDLE_ALREADY_EXISTS')

    // Update custom account tariff
    const updated = await request(app)
      .patch(`/api/admin/media-accounts/${customAccountId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        name: 'Kaltim Promo Updated',
        handle: '@cat3test_kaltim',
        profileUrl: 'https://www.instagram.com/cat3test_kaltim/',
        regionCode: 'KALTIM_KALIMANTAN',
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: 350000,
        instastoryPriceIdr: 175000,
      })
    expect(updated.status).toBe(200)
    expect(updated.body.data.pricing.feedReelsPriceIdr).toBe(350000)

    // Attach custom account to an OrderItemAccount -> DELETE must return 409 RESOURCE_IN_USE
    const order = await prisma.order.create({
      data: {
        orderCode: `HLP-CAT3-ACC-${Date.now()}`,
        customerId,
        brandName: 'Brand Uji',
        contactWhatsapp: '081233445566',
        serviceType: 'DIRECT_POST',
        paymentScheme: 'FULL',
        totalAmount: new Prisma.Decimal('350000.00'),
        paidAmount: new Prisma.Decimal('0.00'),
        remainingAmount: new Prisma.Decimal('350000.00'),
      },
    })
    const item = await prisma.orderItem.create({
      data: {
        orderId: order.id,
        itemKind: 'A_LA_CARTE',
        contentFormat: 'FEED_REELS',
        publicationStyle: 'SEPARATE',
        labelSnapshot: 'Satuan Feed',
        sublabelSnapshot: '1 akun',
        subtotalAmount: new Prisma.Decimal('350000.00'),
      },
    })
    await prisma.orderItemAccount.create({
      data: {
        orderItemId: item.id,
        mediaAccountId: customAccountId,
        accountNameSnapshot: 'Kaltim Promo Updated',
        accountHandleSnapshot: '@cat3test_kaltim',
        regionLabelSnapshot: 'Kaltim & Kalimantan',
        appliedUnitPriceSnapshot: new Prisma.Decimal('350000.00'),
      },
    })

    const deleteInUse = await request(app)
      .delete(`/api/admin/media-accounts/${customAccountId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(deleteInUse.status).toBe(409)
    expect(deleteInUse.body.code).toBe('RESOURCE_IN_USE')

    // Clean order reference -> DELETE succeeds with 200
    await prisma.orderItemAccount.deleteMany({ where: { orderItemId: item.id } })
    await prisma.orderItem.delete({ where: { id: item.id } })
    await prisma.order.delete({ where: { id: order.id } })

    const deleteUnused = await request(app)
      .delete(`/api/admin/media-accounts/${customAccountId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(deleteUnused.status).toBe(200)
  })

  it('supports Admin Package CRUD with discriminatedUnion validation and 409 delete guard on ordered packages', async () => {
    const accountsRes = await request(app)
      .get('/api/admin/media-accounts')
      .set('Cookie', adminCookie)
    const allAccounts = accountsRes.body.data as Array<{
      id: string
      slug: string
      isSellable: boolean
    }>
    const sellableIds = allAccounts.filter((a) => a.isSellable).map((a) => a.id)
    const hubId = allAccounts.find((a) => a.slug === 'hallopedia')!.id

    // FIXED_PACKAGE with includedAccountIds.length !== requiredAccountCount rejected with 400
    const badFixed = await request(app)
      .post('/api/admin/packages')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        sku: 'HLP-T3-BADFIX',
        name: 'Visit Mismatch Count',
        tagline: 'Paket uji mismatch jumlah akun untuk fixed package',
        pricingStrategy: 'FIXED_PACKAGE',
        serviceType: 'VISIT_PRODUCTION',
        contentFormat: 'VISIT_BUNDLE',
        priceIdr: 2500000,
        requiredAccountCount: 3,
        includedAccountIds: sellableIds.slice(0, 2),
        paymentSchemes: ['FULL', 'DP'],
        deliverables: ['Produksi konten video'],
      })
    expect(badFixed.status).toBe(400)

    // PICK_N_BUNDLE referencing non-sellable @hallopedia.id rejected with 422
    const badPickNonSellable = await request(app)
      .post('/api/admin/packages')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        sku: 'HLP-T3-HUBERR',
        name: 'Bundle Pakai Hub Non Jual',
        tagline: 'Paket uji akun non-jual yang harus ditolak server',
        pricingStrategy: 'PICK_N_BUNDLE',
        serviceType: 'DIRECT_POST',
        contentFormat: 'FEED_REELS',
        priceIdr: 800000,
        requiredAccountCount: 2,
        includedAccountIds: [sellableIds[0]!, hubId],
        paymentSchemes: ['FULL', 'DP', 'INVOICE'],
        deliverables: ['Publikasi 2 akun Feed/Reels'],
      })
    expect(badPickNonSellable.status).toBe(422)
    expect(badPickNonSellable.body.code).toBe('INVALID_ACCOUNT_SELECTION')

    // Valid custom FIXED_PACKAGE creation
    const createdPkg = await request(app)
      .post('/api/admin/packages')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        sku: 'HLP-T3-VS02',
        name: 'Paket Visit Balikpapan Uji',
        tagline: 'Paket produksi video kunjungan khusus area Balikpapan',
        pricingStrategy: 'FIXED_PACKAGE',
        serviceType: 'VISIT_PRODUCTION',
        contentFormat: 'VISIT_BUNDLE',
        priceIdr: 2200000,
        requiredAccountCount: 3,
        includedAccountIds: sellableIds.slice(0, 3),
        paymentSchemes: ['FULL', 'DP', 'INVOICE'],
        deliverables: ['Liputan 3 jam', 'Editing video vertical'],
        featured: true,
        isActive: true,
      })
    expect(createdPkg.status).toBe(201)
    expect(createdPkg.body.data.priceIdr).toBe(2200000)
    expect(createdPkg.body.data.includedAccountIds).toEqual(sellableIds.slice(0, 3))
    const customPkgId = createdPkg.body.data.id as string

    // Duplicate SKU rejected with 409
    const dupSku = await request(app)
      .post('/api/admin/packages')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        sku: 'hlp-t3-vs02',
        name: 'Duplikat SKU Paket',
        tagline: 'Paket duplikat SKU yang wajib ditolak server',
        pricingStrategy: 'FIXED_PACKAGE',
        serviceType: 'VISIT_PRODUCTION',
        contentFormat: 'VISIT_BUNDLE',
        priceIdr: 2000000,
        requiredAccountCount: 2,
        includedAccountIds: sellableIds.slice(0, 2),
        paymentSchemes: ['FULL'],
        deliverables: ['Liputan'],
      })
    expect(dupSku.status).toBe(409)
    expect(dupSku.body.code).toBe('SKU_ALREADY_EXISTS')

    // Update package price & included accounts atomically
    const updatedPkg = await request(app)
      .patch(`/api/admin/packages/${customPkgId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        sku: 'HLP-T3-VS02',
        name: 'Paket Visit Balikpapan Revisi',
        tagline: 'Paket produksi video kunjungan khusus area Balikpapan revisi',
        pricingStrategy: 'FIXED_PACKAGE',
        serviceType: 'VISIT_PRODUCTION',
        contentFormat: 'VISIT_BUNDLE',
        priceIdr: 2400000,
        requiredAccountCount: 4,
        includedAccountIds: sellableIds.slice(0, 4),
        paymentSchemes: ['FULL', 'DP'],
        deliverables: ['Liputan 3 jam', 'Editing video vertical', 'Mirroring TikTok'],
        featured: false,
        isActive: true,
      })
    expect(updatedPkg.status).toBe(200)
    expect(updatedPkg.body.data.priceIdr).toBe(2400000)
    expect(updatedPkg.body.data.includedAccountIds).toEqual(sellableIds.slice(0, 4))

    // Archive package via status endpoint -> hidden from public /api/catalog
    const archived = await request(app)
      .patch(`/api/admin/packages/${customPkgId}/status`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ isActive: false })
    expect(archived.status).toBe(200)
    expect(archived.body.data.isActive).toBe(false)

    const publicAfterArchive = await request(app).get('/api/catalog')
    expect(
      publicAfterArchive.body.data.packages.some((p: { id: string }) => p.id === customPkgId),
    ).toBe(false)

    // Link custom package to an OrderItem -> DELETE must return 409 RESOURCE_IN_USE
    const order = await prisma.order.create({
      data: {
        orderCode: `HLP-CAT3-PKG-${Date.now()}`,
        customerId,
        brandName: 'Brand Uji Paket',
        contactWhatsapp: '081233445566',
        serviceType: 'VISIT_PRODUCTION',
        paymentScheme: 'FULL',
        totalAmount: new Prisma.Decimal('2400000.00'),
        paidAmount: new Prisma.Decimal('0.00'),
        remainingAmount: new Prisma.Decimal('2400000.00'),
      },
    })
    const item = await prisma.orderItem.create({
      data: {
        orderId: order.id,
        packageId: customPkgId,
        itemKind: 'VISIT_PACKAGE',
        contentFormat: 'VISIT_BUNDLE',
        publicationStyle: 'SEPARATE',
        labelSnapshot: 'Paket Visit Balikpapan Revisi',
        sublabelSnapshot: '4 akun',
        subtotalAmount: new Prisma.Decimal('2400000.00'),
      },
    })

    const deleteOrderedPkg = await request(app)
      .delete(`/api/admin/packages/${customPkgId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(deleteOrderedPkg.status).toBe(409)
    expect(deleteOrderedPkg.body.code).toBe('RESOURCE_IN_USE')

    // Clean order reference -> DELETE succeeds with 200
    await prisma.orderItem.delete({ where: { id: item.id } })
    await prisma.order.delete({ where: { id: order.id } })

    const deleteUnusedPkg = await request(app)
      .delete(`/api/admin/packages/${customPkgId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(deleteUnusedPkg.status).toBe(200)

    // Built-in package cannot be deleted (409)
    const builtInPkg = await prisma.package.findUniqueOrThrow({ where: { slug: 'pkg-allin-feed-3' } })
    const deleteBuiltInPkg = await request(app)
      .delete(`/api/admin/packages/${builtInPkg.id}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(deleteBuiltInPkg.status).toBe(409)
    expect(deleteBuiltInPkg.body.code).toBe('BUILTIN_RESOURCE_PROTECTED')

    // L1: PICK_N_BUNDLE must validate ALL includedAccountIds before slicing to requiredAccountCount
    const extraInvalidPick = await request(app)
      .post('/api/admin/packages')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        sku: 'HLP-T3-EXTRA',
        name: 'Bundle Extra Akun Non Jual',
        tagline: 'Paket uji validasi penuh seluruh akun rekomendasi sebelum slice',
        pricingStrategy: 'PICK_N_BUNDLE',
        serviceType: 'DIRECT_POST',
        contentFormat: 'FEED_REELS',
        priceIdr: 800000,
        requiredAccountCount: 2,
        includedAccountIds: [sellableIds[0]!, sellableIds[1]!, hubId],
        paymentSchemes: ['FULL', 'DP'],
        deliverables: ['Publikasi 2 akun Feed/Reels'],
      })
    expect(extraInvalidPick.status).toBe(422)
    expect(extraInvalidPick.body.code).toBe('INVALID_ACCOUNT_SELECTION')

    // L2: Valid non-existent UUID returns 404 (not 500) on account & package mutations
    const missingUuid = '00000000-0000-4000-8000-000000000000'
    const missingAcc = await request(app)
      .patch(`/api/admin/media-accounts/${missingUuid}/status`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ isActive: false })
    expect(missingAcc.status).toBe(404)
    expect(missingAcc.body.code).toBe('ACCOUNT_NOT_FOUND')

    const missingPkg = await request(app)
      .delete(`/api/admin/packages/${missingUuid}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
    expect(missingPkg.status).toBe(404)
    expect(missingPkg.body.code).toBe('PACKAGE_NOT_FOUND')
  })
})
