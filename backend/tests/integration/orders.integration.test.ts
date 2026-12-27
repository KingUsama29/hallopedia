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
    `Safety guard: order integration tests must target a *_test DB (got "${parsedTestDbName}").`,
  )
}

const TEST_ORIGIN = 'http://localhost:3000'
const CUSTOMER_A_EMAIL = 'order-customer-a@stage4.test'
const CUSTOMER_B_EMAIL = 'order-customer-b@stage4.test'
const ADMIN_EMAIL = 'order-admin@stage4.test'
const TEST_PASSWORD = 'StrongOrderPass2026'

function buildOrderTestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DB_URL,
    FRONTEND_ORIGIN: TEST_ORIGIN,
    JWT_ACCESS_SECRET: 'order-test-access-secret-minimum-32-chars-001',
    JWT_REFRESH_SECRET: 'order-test-refresh-secret-minimum-32-chars-002',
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

function getFutureDateIso(daysAhead = 5): string {
  const future = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(future)
}

describe('Stage 4 — Zero-Trust Order Engine, Quotes, State Machine & Anti-IDOR', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DB_URL } },
  })
  const env = buildOrderTestEnv()
  const app = createApp(env, {
    prisma,
    rateLimitOverrides: {
      generalLimit: 500,
      authLimit: 100,
      adminLoginLimit: 100,
      registerLimit: 100,
      orderQuoteLimit: 200,
      createOrderLimit: 100,
    },
  })

  let customerAId = ''
  let customerBId = ''
  let customerACookie = ''
  let customerBCookie = ''
  let adminCookie = ''

  let accountIdBySlug = new Map<string, string>()
  let packageIdBySku = new Map<string, string>()

  async function cleanupOrdersForTestUsers() {
    const testUserIds = [customerAId, customerBId].filter(Boolean)
    if (testUserIds.length > 0) {
      const orders = await prisma.order.findMany({
        where: { customerId: { in: testUserIds } },
        select: { id: true },
      })
      const orderIds = orders.map((o) => o.id)
      if (orderIds.length > 0) {
        await prisma.message.deleteMany({
          where: { conversation: { orderId: { in: orderIds } } },
        })
        await prisma.conversation.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.orderItemAccount.deleteMany({
          where: { orderItem: { orderId: { in: orderIds } } },
        })
        await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } })
      }
    }

    await prisma.mediaAccount.deleteMany({
      where: { handle: { startsWith: '@ord4test' } },
    })

    // Restore @hallosamarinda official tariff & HLP-VS-01 allowedPaymentSchemes in case a test modified them
    await prisma.mediaAccount.updateMany({
      where: { slug: 'hallosamarinda' },
      data: {
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: new Prisma.Decimal('500000.00'),
        instastoryPriceIdr: new Prisma.Decimal('250000.00'),
      },
    })
    await prisma.package.updateMany({
      where: { sku: 'HLP-VS-01' },
      data: {
        allowedPaymentSchemes: ['FULL', 'DP', 'INVOICE'],
      },
    })
  }

  beforeAll(async () => {
    await prisma.$connect()
    await seedCatalog(prisma)

    const existingUsers = await prisma.profile.findMany({
      where: { email: { in: [CUSTOMER_A_EMAIL, CUSTOMER_B_EMAIL, ADMIN_EMAIL] } },
      select: { id: true },
    })
    if (existingUsers.length > 0) {
      customerAId = existingUsers[0]!.id
      customerBId = existingUsers[1]?.id ?? ''
      await cleanupOrdersForTestUsers()
      await prisma.profile.deleteMany({
        where: { email: { in: [CUSTOMER_A_EMAIL, CUSTOMER_B_EMAIL, ADMIN_EMAIL] } },
      })
    }

    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12)
    const [custA, custB] = await Promise.all([
      prisma.profile.create({
        data: {
          email: CUSTOMER_A_EMAIL,
          passwordHash,
          fullName: 'Pelanggan A Stage 4',
          whatsappNumber: '081211110001',
          brandName: 'Brand Pelanggan A',
          role: 'CUSTOMER',
        },
      }),
      prisma.profile.create({
        data: {
          email: CUSTOMER_B_EMAIL,
          passwordHash,
          fullName: 'Pelanggan B Stage 4',
          whatsappNumber: '081211110002',
          brandName: 'Brand Pelanggan B',
          role: 'CUSTOMER',
        },
      }),
      prisma.profile.create({
        data: {
          email: ADMIN_EMAIL,
          passwordHash,
          fullName: 'Admin Stage 4',
          whatsappNumber: '081211110003',
          brandName: 'PT Hallopedia',
          role: 'ADMIN',
        },
      }),
    ])
    customerAId = custA.id
    customerBId = custB.id

    const [loginA, loginB, loginAdmin] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: CUSTOMER_A_EMAIL, password: TEST_PASSWORD }),
      request(app)
        .post('/api/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: CUSTOMER_B_EMAIL, password: TEST_PASSWORD }),
      request(app)
        .post('/api/admin/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: ADMIN_EMAIL, password: TEST_PASSWORD }),
    ])
    expect(loginA.status).toBe(200)
    expect(loginB.status).toBe(200)
    expect(loginAdmin.status).toBe(200)

    customerACookie = toCookieHeader(loginA.headers['set-cookie'])
    customerBCookie = toCookieHeader(loginB.headers['set-cookie'])
    adminCookie = toCookieHeader(loginAdmin.headers['set-cookie'])

    const [accounts, packages] = await Promise.all([
      prisma.mediaAccount.findMany({ select: { id: true, slug: true } }),
      prisma.package.findMany({ select: { id: true, sku: true } }),
    ])
    accountIdBySlug = new Map(accounts.map((a) => [a.slug, a.id]))
    packageIdBySku = new Map(packages.map((p) => [p.sku, p.id]))
  }, 25_000)

  beforeEach(async () => {
    await cleanupOrdersForTestUsers()
  })

  afterAll(async () => {
    await cleanupOrdersForTestUsers()
    await prisma.profile.deleteMany({
      where: { email: { in: [CUSTOMER_A_EMAIL, CUSTOMER_B_EMAIL, ADMIN_EMAIL] } },
    })
    await prisma.$disconnect()
  })

  it('computes authoritative server quote on POST /api/orders/quotes and rejects tampered price fields', async () => {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const visitPkgId = packageIdBySku.get('HLP-VS-01')!

    const quoteRes = await request(app)
      .post('/api/orders/quotes')
      .set('Origin', TEST_ORIGIN)
      .send({
        paymentScheme: 'DP',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
          {
            itemKind: 'VISIT_PACKAGE',
            packageId: visitPkgId,
          },
        ],
      })

    expect(quoteRes.status).toBe(200)
    expect(quoteRes.headers['cache-control']).toBe('no-store')
    expect(quoteRes.body.data.serviceType).toBe('VISIT_PRODUCTION')
    expect(quoteRes.body.data.totalIdr).toBe(3_000_000)
    expect(quoteRes.body.data.payNowIdr).toBe(1_500_000)
    expect(quoteRes.body.data.remainingAfterPayNowIdr).toBe(1_500_000)

    // Tampered client price field must be rejected strictly with 400
    const tamperedQuote = await request(app)
      .post('/api/orders/quotes')
      .set('Origin', TEST_ORIGIN)
      .send({
        paymentScheme: 'FULL',
        totalAmount: 1,
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
            subtotalIdr: 1000,
          },
        ],
      })
    expect(tamperedQuote.status).toBe(400)
    expect(tamperedQuote.body.code).toBe('VALIDATION_ERROR')
  })

  it('creates FULL/DP and INVOICE orders atomically with server-verified pricing and enforces input/role guards', async () => {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const bsId = accountIdBySlug.get('busamsamarinda')!
    const stId = accountIdBySlug.get('samarindaterkini')!
    const hubId = accountIdBySlug.get('hallopedia')!
    const allIn3Id = packageIdBySku.get('HLP-AIF-01')!
    const visitPkgId = packageIdBySku.get('HLP-VS-01')!
    const futureDate = getFutureDateIso(5)

    // 1. Anonymous rejected with 401
    const anonCreate = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .send({})
    expect(anonCreate.status).toBe(401)

    // 2. ADMIN role blocked from customer POST /api/orders with 403
    const adminCreate = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        brandName: 'Admin Try Order',
        contactWhatsapp: '081234567890',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '19:00',
        },
      })
    expect(adminCreate.status).toBe(403)

    // 3. Tampered price payload rejected with 400
    const tamperedOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Hacker Brand',
        contactWhatsapp: '081234567890',
        totalAmount: 1000,
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '19:00',
        },
      })
    expect(tamperedOrder.status).toBe(400)

    // 4. Non-sellable @hallopedia.id rejected with 422
    const hubOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Hub Test',
        contactWhatsapp: '081234567890',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hubId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '19:00',
        },
      })
    expect(hubOrder.status).toBe(422)
    expect(hubOrder.body.code).toBe('ACCOUNT_NOT_SELLABLE')

    // 5. Duplicate accountIds rejected with 400
    const dupAccountOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Dup Test',
        contactWhatsapp: '081234567890',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'COLLAB',
            accountIds: [hsId, hsId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '19:00',
        },
      })
    expect(dupAccountOrder.status).toBe(400)

    // 6. Past WITA date rejected with 400
    const pastDateOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Past Date',
        contactWhatsapp: '081234567890',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: '2020-01-01',
          preferredTimeWita: '10:00',
        },
      })
    expect(pastDateOrder.status).toBe(400)

    // 7. Service type mismatch (DIRECT_POST schedule on VISIT_PACKAGE) rejected with 422
    const mismatchOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Visit Mismatch',
        contactWhatsapp: '081234567890',
        items: [{ itemKind: 'VISIT_PACKAGE', packageId: visitPkgId }],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '14:00',
        },
      })
    expect(mismatchOrder.status).toBe(422)
    expect(mismatchOrder.body.code).toBe('SERVICE_TYPE_MISMATCH')

    // 8. Valid DP order (All In 3 Feed = Rp 1.000.000, DP = Rp 500.000)
    const dpOrderRes = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Kopi Mahakam Roastery',
        contactWhatsapp: '0812-3456-7890',
        items: [
          {
            itemKind: 'ALL_IN_BUNDLE',
            packageId: allIn3Id,
            publicationStyle: 'COLLAB',
            accountIds: [hsId, bsId, stId],
          },
        ],
        paymentScheme: { scheme: 'DP' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '19:30',
        },
        initialNotes: 'Tayang menjelang akhir pekan.',
      })

    expect(dpOrderRes.status).toBe(201)
    expect(dpOrderRes.headers['cache-control']).toBe('no-store')
    const dpOrder = dpOrderRes.body.data
    expect(dpOrder.orderCode).toMatch(/^HLP-\d{6}-[A-Z2-9]{4}$/)
    expect(dpOrder.status).toBe('PENDING_PAYMENT')
    expect(dpOrder.paymentExpiresAt).not.toBeNull()
    expect(dpOrder.paymentSummary).toMatchObject({
      scheme: 'DP',
      totalIdr: 1_000_000,
      dpAmountIdr: 500_000,
      paidIdr: 0,
      remainingIdr: 1_000_000,
    })
    expect(dpOrder.itemsSnapshot).toHaveLength(1)
    expect(dpOrder.accountsSnapshot).toHaveLength(3)
    expect(dpOrder.statusLogs).toHaveLength(1)
    expect(dpOrder.messages).toHaveLength(1)
    expect(dpOrder.messages[0].senderRole).toBe('SYSTEM')

    // 9. Valid INVOICE order for Visit Talent (Rp 2.500.000, WAITING_INVOICE_APPROVAL, no expiry)
    const invOrderRes = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Dinas Pariwisata Kaltim',
        contactWhatsapp: '081355556666',
        items: [{ itemKind: 'VISIT_PACKAGE', packageId: visitPkgId }],
        paymentScheme: {
          scheme: 'INVOICE',
          companyName: 'Dinas Pariwisata Kalimantan Timur',
          poNumber: 'PO-DISPAR-2026-01',
        },
        schedulePreference: {
          serviceType: 'VISIT_PRODUCTION',
          preferredDate: futureDate,
          preferredTimeWita: '10:00',
          meetingLocation: 'Jl. Jenderal Sudirman No. 1, Samarinda',
          meetingMapsUrl: 'https://maps.google.com/?q=-0.5021,117.1536',
        },
      })

    expect(invOrderRes.status).toBe(201)
    const invOrder = invOrderRes.body.data
    expect(invOrder.status).toBe('WAITING_INVOICE_APPROVAL')
    expect(invOrder.paymentExpiresAt).toBeNull()
    expect(invOrder.serviceType).toBe('VISIT_PRODUCTION')
    expect(invOrder.paymentSummary).toMatchObject({
      scheme: 'INVOICE',
      totalIdr: 2_500_000,
      companyName: 'Dinas Pariwisata Kalimantan Timur',
      poNumber: 'PO-DISPAR-2026-01',
      approvalStatus: 'PENDING_REVIEW',
      paidIdr: 0,
      remainingIdr: 2_500_000,
    })
    expect(invOrder.accountsSnapshot).toHaveLength(5)
  })

  it('enforces Anti-IDOR (404), pagination/status validation, and rejects SQLi/invalid UUIDs', async () => {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const futureDate = getFutureDateIso(3)

    // Customer A creates an order
    const createdA = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Rahasia Brand A',
        contactWhatsapp: '081211110001',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '18:00',
        },
      })
    expect(createdA.status).toBe(201)
    const orderAId = createdA.body.data.id as string

    // Attach 1 unread ADMIN message so we can verify L3b: GET /api/orders returns ONLY unread ADMIN messages (omitting read SYSTEM/statusLogs),
    // while GET /api/orders/:id returns full conversation + statusLogs
    const convA = await prisma.conversation.findUniqueOrThrow({ where: { orderId: orderAId } })
    await prisma.message.create({
      data: {
        conversationId: convA.id,
        senderId: null,
        senderRole: 'ADMIN',
        content: 'Halo Kak, jadwal sedang kami siapkan.',
        readByCustomer: false,
        readByAdmin: true,
      },
    })

    // Customer A can list and read their own order
    const listA = await request(app)
      .get('/api/orders?status=PENDING_PAYMENT&page=1&limit=10')
      .set('Cookie', customerACookie)
    expect(listA.status).toBe(200)
    expect(listA.body.data).toHaveLength(1)
    expect(listA.body.meta).toEqual({ page: 1, limit: 10, total: 1 })
    expect(listA.body.data[0].messages).toHaveLength(1)
    expect(listA.body.data[0].messages[0].senderRole).toBe('ADMIN')
    expect(listA.body.data[0].statusLogs).toEqual([])

    const detailA = await request(app)
      .get(`/api/orders/${orderAId}`)
      .set('Cookie', customerACookie)
    expect(detailA.status).toBe(200)
    expect(detailA.body.data.id).toBe(orderAId)
    expect(detailA.body.data.messages).toHaveLength(2)
    expect(detailA.body.data.statusLogs).toHaveLength(1)

    // Customer B sees 0 orders in list and gets 404 ORDER_NOT_FOUND on every Customer A endpoint (Anti-IDOR)
    const listB = await request(app).get('/api/orders').set('Cookie', customerBCookie)
    expect(listB.status).toBe(200)
    expect(listB.body.data).toHaveLength(0)

    const idorGet = await request(app)
      .get(`/api/orders/${orderAId}`)
      .set('Cookie', customerBCookie)
    expect(idorGet.status).toBe(404)
    expect(idorGet.body.code).toBe('ORDER_NOT_FOUND')

    const idorCancel = await request(app)
      .post(`/api/orders/${orderAId}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({ reason: 'Coba batalkan pesanan orang lain' })
    expect(idorCancel.status).toBe(404)
    expect(idorCancel.body.code).toBe('ORDER_NOT_FOUND')

    const idorRecreate = await request(app)
      .post(`/api/orders/${orderAId}/recreations`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({})
    expect(idorRecreate.status).toBe(404)
    expect(idorRecreate.body.code).toBe('ORDER_NOT_FOUND')

    // SQLi & out-of-bounds query params rejected with 400
    const sqliStatus = await request(app)
      .get(`/api/orders?status=${encodeURIComponent("' OR 1=1--")}`)
      .set('Cookie', customerACookie)
    expect(sqliStatus.status).toBe(400)

    const overLimit = await request(app)
      .get('/api/orders?limit=51')
      .set('Cookie', customerACookie)
    expect(overLimit.status).toBe(400)

    const badUuid = await request(app)
      .get('/api/orders/not-a-uuid')
      .set('Cookie', customerACookie)
    expect(badUuid.status).toBe(400)
  })

  it('cancels unpaid orders cleanly and rejects cancellation on paid, cancelled, or expired orders', async () => {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const futureDate = getFutureDateIso(4)

    const created = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Uji Batal',
        contactWhatsapp: '081211110001',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '17:00',
        },
      })
    const orderId = created.body.data.id as string

    // Cancel succeeds
    const cancelled = await request(app)
      .post(`/api/orders/${orderId}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ reason: 'Ganti tanggal promosi' })
    expect(cancelled.status).toBe(200)
    expect(cancelled.body.data.status).toBe('CANCELLED')
    expect(cancelled.body.data.paymentExpiresAt).toBeNull()
    expect(cancelled.body.data.statusLogs).toHaveLength(2)

    // M1-R2: Cancellation chat banner must be logged as SYSTEM (not CUSTOMER chat bubble),
    // while OrderStatusLog keeps actorRole === 'CUSTOMER'
    const cancelMsg = cancelled.body.data.messages[cancelled.body.data.messages.length - 1]
    expect(cancelMsg.senderRole).toBe('SYSTEM')
    expect(cancelMsg.senderName).toBe('Sistem Pesanan Hallopedia')
    const cancelAuditLog = await prisma.orderStatusLog.findFirstOrThrow({
      where: { orderId, newStatus: 'CANCELLED' },
    })
    expect(cancelAuditLog.actorRole).toBe('CUSTOMER')
    expect(cancelAuditLog.actorId).toBe(customerAId)

    // Cancelling again rejected with 409
    const cancelAgain = await request(app)
      .post(`/api/orders/${orderId}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(cancelAgain.status).toBe(409)
    expect(cancelAgain.body.code).toBe('CANNOT_CANCEL_ORDER')

    // Paid order cannot be cancelled (simulate DP_PAID in DB)
    const paidOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Sudah Bayar',
        contactWhatsapp: '081211110001',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hsId],
          },
        ],
        paymentScheme: { scheme: 'DP' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '17:00',
        },
      })
    const paidOrderId = paidOrder.body.data.id as string
    await prisma.order.update({
      where: { id: paidOrderId },
      data: {
        status: 'DP_PAID',
        paidAmount: new Prisma.Decimal('250000.00'),
        remainingAmount: new Prisma.Decimal('250000.00'),
      },
    })

    const cancelPaid = await request(app)
      .post(`/api/orders/${paidOrderId}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(cancelPaid.status).toBe(409)
    expect(cancelPaid.body.code).toBe('CANNOT_CANCEL_ORDER')
  })

  it('lazily expires overdue orders and recreates EXPIRED orders against live prices while preserving old snapshots', async () => {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const futureDate = getFutureDateIso(6)

    // Create a temporary custom account that will later be deactivated
    const customAcc = await prisma.mediaAccount.create({
      data: {
        slug: 'ord4test-drop',
        name: 'Akun Uji Drop',
        handle: '@ord4test_drop',
        platform: 'INSTAGRAM',
        profileUrl: 'https://www.instagram.com/ord4test_drop/',
        regionCode: 'SAMARINDA',
        regionLabel: 'Samarinda',
        monogram: 'UD',
        isBuiltIn: false,
        isActive: true,
        isSellable: true,
        feedReelsPriceIdr: new Prisma.Decimal('200000.00'),
        instastoryPriceIdr: new Prisma.Decimal('100000.00'),
        sortOrder: 99,
      },
    })

    // Order has 2 items: @hallosamarinda Feed (500,000) + @ord4test_drop Story (100,000) = 600,000
    const created = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Uji Recreate',
        contactWhatsapp: '081211110001',
        items: [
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
            accountIds: [customAcc.id],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: futureDate,
          preferredTimeWita: '16:00',
        },
      })
    expect(created.status).toBe(201)
    const orderId = created.body.data.id as string
    expect(created.body.data.paymentSummary.totalIdr).toBe(600_000)

    // Recreate on non-expired order must fail with 409 ORDER_NOT_EXPIRED
    const recreateEarly = await request(app)
      .post(`/api/orders/${orderId}/recreations`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(recreateEarly.status).toBe(409)
    expect(recreateEarly.body.code).toBe('ORDER_NOT_EXPIRED')

    // Simulate payment deadline passing (>12h) and hit GET /api/orders concurrently twice
    await prisma.order.update({
      where: { id: orderId },
      data: { paymentExpiresAt: new Date(Date.now() - 60_000) },
    })

    const [concurrentList1, concurrentList2] = await Promise.all([
      request(app).get('/api/orders').set('Cookie', customerACookie),
      request(app).get('/api/orders').set('Cookie', customerACookie),
    ])
    expect(concurrentList1.status).toBe(200)
    expect(concurrentList2.status).toBe(200)

    // Verify atomic batch expiry logged EXPIRED exactly once (zero duplicate logs/messages under concurrency)
    const expiredLogs = await prisma.orderStatusLog.findMany({
      where: { orderId, newStatus: 'EXPIRED' },
    })
    expect(expiredLogs).toHaveLength(1)

    // Attempting to cancel an already-expired order returns 409 CANNOT_CANCEL_ORDER
    const cancelExpired = await request(app)
      .post(`/api/orders/${orderId}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(cancelExpired.status).toBe(409)
    expect(cancelExpired.body.code).toBe('CANNOT_CANCEL_ORDER')

    // Now Admin updates @hallosamarinda Feed price to 650,000 AND deactivates @ord4test_drop
    await prisma.mediaAccount.update({
      where: { id: hsId },
      data: { feedReelsPriceIdr: new Prisma.Decimal('650000.00') },
    })
    await prisma.mediaAccount.update({
      where: { id: customAcc.id },
      data: { isActive: false },
    })

    // Original order snapshot in DB must remain immutable at Rp 600.000
    const expiredDetail = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Cookie', customerACookie)
    expect(expiredDetail.status).toBe(200)
    expect(expiredDetail.body.data.status).toBe('EXPIRED')
    expect(expiredDetail.body.data.paymentSummary.totalIdr).toBe(600_000)

    // L3: POST /recreations rejects unknown fields in body with 400 VALIDATION_ERROR
    const badRecreateBody = await request(app)
      .post(`/api/orders/${orderId}/recreations`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ totalAmount: 1 })
    expect(badRecreateBody.status).toBe(400)
    expect(badRecreateBody.body.code).toBe('VALIDATION_ERROR')

    // Recreating expired order computes live pricing (Rp 650.000) and drops inactive item (droppedItemsCount = 1)
    const recreated = await request(app)
      .post(`/api/orders/${orderId}/recreations`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(recreated.status).toBe(200)
    expect(recreated.body.data).toMatchObject({
      sourceOrderCode: created.body.data.orderCode,
      priceChanged: true,
      previousTotalIdr: 600_000,
      nextTotalIdr: 650_000,
      droppedItemsCount: 1,
    })
    expect(recreated.body.data.draft.items).toHaveLength(1)
    expect(recreated.body.data.draft.totalPriceIdr).toBe(650_000)
    expect(recreated.body.data.draft.payNowIdr).toBe(650_000)

    // M1 + L2: Overdue PENDING_PAYMENT cancel transitions atomically to EXPIRED (never CANCELLED),
    // and recreate falls back dynamically to DP when package no longer permits FULL
    const visitPkgId = packageIdBySku.get('HLP-VS-01')!
    const visitOrder = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Brand Uji M1 L2',
        contactWhatsapp: '081211110001',
        items: [{ itemKind: 'VISIT_PACKAGE', packageId: visitPkgId }],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'VISIT_PRODUCTION',
          preferredDate: futureDate,
          preferredTimeWita: '11:00',
          meetingLocation: 'Jl. Antasari, Samarinda',
        },
      })
    expect(visitOrder.status).toBe(201)
    const visitOrderId = visitOrder.body.data.id as string

    await prisma.order.update({
      where: { id: visitOrderId },
      data: { paymentExpiresAt: new Date(Date.now() - 5_000) },
    })

    const cancelOverdueDirect = await request(app)
      .post(`/api/orders/${visitOrderId}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(cancelOverdueDirect.status).toBe(409)
    expect(cancelOverdueDirect.body.code).toBe('ORDER_ALREADY_EXPIRED')

    const dbAfterOverdueCancel = await prisma.order.findUniqueOrThrow({
      where: { id: visitOrderId },
      select: { status: true },
    })
    expect(dbAfterOverdueCancel.status).toBe('EXPIRED')

    // Restrict HLP-VS-01 to DP only (no FULL) -> L2 dynamic fallback must choose DP (50%)
    await prisma.package.update({
      where: { id: visitPkgId },
      data: { allowedPaymentSchemes: ['DP'] },
    })

    const recreatedFallback = await request(app)
      .post(`/api/orders/${visitOrderId}/recreations`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(recreatedFallback.status).toBe(200)
    expect(recreatedFallback.body.data.draft.paymentScheme).toBe('DP')
    expect(recreatedFallback.body.data.draft.totalPriceIdr).toBe(2_500_000)
    expect(recreatedFallback.body.data.draft.payNowIdr).toBe(1_250_000)
  })

  it('enforces per-user createOrder rate limiting (429 RATE_LIMIT_EXCEEDED) without blocking another customer on same IP', async () => {
    const strictApp = createApp(env, {
      prisma,
      rateLimitOverrides: {
        generalLimit: 500,
        createOrderLimit: 2,
      },
    })
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const futureDate = getFutureDateIso(7)
    const payload = {
      brandName: 'Brand Rate Limit',
      contactWhatsapp: '081211110001',
      items: [
        {
          itemKind: 'A_LA_CARTE',
          contentFormat: 'FEED_REELS',
          publicationStyle: 'SEPARATE',
          accountIds: [hsId],
        },
      ],
      paymentScheme: { scheme: 'FULL' },
      schedulePreference: {
        serviceType: 'DIRECT_POST',
        preferredDate: futureDate,
        preferredTimeWita: '15:00',
      },
    }

    const r1 = await request(strictApp)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send(payload)
    const r2 = await request(strictApp)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send(payload)
    const r3 = await request(strictApp)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send(payload)

    expect(r1.status).toBe(201)
    expect(r2.status).toBe(201)
    expect(r3.status).toBe(429)
    expect(r3.body.code).toBe('RATE_LIMIT_EXCEEDED')

    // M2: Customer B on the exact same IP still has their own independent quota
    const rCustomerB = await request(strictApp)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send(payload)
    expect(rCustomerB.status).toBe(201)
  })
})
