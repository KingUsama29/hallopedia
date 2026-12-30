import { createHash } from 'node:crypto'
import { Prisma, PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedCatalog } from '../../prisma/seed.js'
import type {
  CreateSnapTransactionInput,
  CreateSnapTransactionResult,
  MidtransAdapter,
  MidtransTransactionStatus,
} from '../../src/adapters/midtrans.adapter.js'
import { MemoryWebPushAdapter } from '../../src/adapters/web-push.adapter.js'
import { createApp } from '../../src/app.js'
import { loadEnv, type AppEnv } from '../../src/config/env.js'
import { addDaysToIsoDate, getWitaDateIso } from '../../src/domain/invoice-reminder.js'
import { runExpirySweepOnce } from '../../src/jobs/expiry-sweeper.js'
import { runInvoiceReminderSweepOnce } from '../../src/jobs/invoice-reminder.job.js'
import { EventHub } from '../../src/services/event-hub.service.js'

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

const parsedTestDbName = new URL(TEST_DB_URL).pathname.replace(/^\//, '')
if (!parsedTestDbName.endsWith('_test')) {
  throw new Error(
    `Safety guard: payment integration tests must target a *_test DB (got "${parsedTestDbName}").`,
  )
}

const TEST_ORIGIN = 'http://localhost:3000'
const SERVER_KEY = 'test-midtrans-server-key-stage5-fixture-012345'
const CLIENT_KEY = 'test-midtrans-client-key-stage5-fixture-012345'
const CUSTOMER_A_EMAIL = 'pay-customer-a@stage5.test'
const CUSTOMER_B_EMAIL = 'pay-customer-b@stage5.test'
const ADMIN_EMAIL = 'pay-admin@stage5.test'
const TEST_PASSWORD = 'StrongPaymentPass2026'

class FakeMidtransAdapter implements MidtransAdapter {
  public readonly clientKey = CLIENT_KEY
  public readonly isProduction = false
  public readonly snapScriptUrl = 'https://app.sandbox.midtrans.com/snap/snap.js'
  public snapCalls: CreateSnapTransactionInput[] = []
  public statusOverrides = new Map<string, MidtransTransactionStatus>()

  reset() {
    this.snapCalls = []
    this.statusOverrides.clear()
  }

  async createSnapTransaction(
    input: CreateSnapTransactionInput,
  ): Promise<CreateSnapTransactionResult> {
    this.snapCalls.push(input)
    return {
      token: `snap-token-${input.midtransOrderId}`,
      redirectUrl: `https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-token-${input.midtransOrderId}`,
    }
  }

  async getTransactionStatus(midtransOrderId: string): Promise<MidtransTransactionStatus> {
    const custom = this.statusOverrides.get(midtransOrderId)
    if (custom) return custom
    return {
      orderId: midtransOrderId,
      transactionId: null,
      statusCode: '404',
      grossAmount: '0.00',
      transactionStatus: 'not_found',
      fraudStatus: null,
      paymentType: null,
      vaBank: null,
      rawPayload: { status_code: '404' },
    }
  }
}

function buildPaymentTestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DB_URL,
    FRONTEND_ORIGIN: TEST_ORIGIN,
    JWT_ACCESS_SECRET: 'pay-test-access-secret-minimum-32-chars-001',
    JWT_REFRESH_SECRET: 'pay-test-refresh-secret-minimum-32-chars-002',
    JWT_ISSUER: 'hallopedia-api',
    MIDTRANS_SERVER_KEY: SERVER_KEY,
    MIDTRANS_CLIENT_KEY: CLIENT_KEY,
    MIDTRANS_IS_PRODUCTION: 'false',
    ORDER_PAYMENT_EXPIRY_HOURS: '12',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: './storage',
  })
}

function signMidtrans(orderId: string, statusCode: string, grossAmount: string, key = SERVER_KEY): string {
  return createHash('sha512').update(`${orderId}${statusCode}${grossAmount}${key}`).digest('hex')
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

describe('Stage 5 — Midtrans Snap, Signed Idempotent Webhook, Admin Invoice & Expiry Sweeper', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } })
  const env = buildPaymentTestEnv()
  const fakeMidtrans = new FakeMidtransAdapter()
  const fakePush = new MemoryWebPushAdapter()
  const eventHub = new EventHub()
  const app = createApp(env, {
    prisma,
    midtransAdapter: fakeMidtrans,
    webPushAdapter: fakePush,
    eventHub,
    rateLimitOverrides: {
      generalLimit: 500,
      authLimit: 100,
      adminLoginLimit: 100,
      createOrderLimit: 100,
      invoiceReminderLimit: 50,
      webhookLimit: 200,
    },
  })

  let customerAId = ''
  let customerBId = ''
  let adminId = ''
  let customerACookie = ''
  let customerBCookie = ''
  let adminCookie = ''
  let accountIdBySlug = new Map<string, string>()
  let packageIdBySku = new Map<string, string>()

  async function cleanupOrdersForTestUsers() {
    const testUserIds = [customerAId, customerBId].filter(Boolean)
    if (testUserIds.length === 0) return
    const orders = await prisma.order.findMany({
      where: { customerId: { in: testUserIds } },
      select: { id: true },
    })
    const orderIds = orders.map((o) => o.id)
    if (orderIds.length === 0) return
    await prisma.message.deleteMany({ where: { conversation: { orderId: { in: orderIds } } } })
    await prisma.conversation.deleteMany({ where: { orderId: { in: orderIds } } })
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } })
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } })
    await prisma.orderItemAccount.deleteMany({ where: { orderItem: { orderId: { in: orderIds } } } })
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } })
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } })
  }

  async function createTestOrder(
    cookie: string,
    scheme: 'FULL' | 'DP' | 'INVOICE',
    useAllIn1M = false,
  ) {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const bsId = accountIdBySlug.get('busamsamarinda')!
    const stId = accountIdBySlug.get('samarindaterkini')!
    const allIn1Id = packageIdBySku.get('HLP-AIF-01')!

    const res = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookie)
      .send({
        brandName: 'Brand Uji Payment Stage 5',
        contactWhatsapp: '081255550001',
        items: useAllIn1M
          ? [
              {
                itemKind: 'ALL_IN_BUNDLE',
                packageId: allIn1Id,
                publicationStyle: 'COLLAB',
                accountIds: [hsId, bsId, stId],
              },
            ]
          : [
              {
                itemKind: 'A_LA_CARTE',
                contentFormat: 'FEED_REELS',
                publicationStyle: 'SEPARATE',
                accountIds: [hsId],
              },
            ],
        paymentScheme:
          scheme === 'INVOICE'
            ? { scheme: 'INVOICE', companyName: 'PT Borneo Energi Kaltim', poNumber: 'PO-2026-88' }
            : { scheme },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: getFutureDateIso(5),
          preferredTimeWita: '19:00',
        },
      })
    expect(res.status).toBe(201)
    return res.body.data as { id: string; orderCode: string }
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
    const [custA, custB, adminUser] = await Promise.all([
      prisma.profile.create({
        data: {
          email: CUSTOMER_A_EMAIL,
          passwordHash,
          fullName: 'Pelanggan A Stage 5',
          whatsappNumber: '081255550001',
          brandName: 'Brand A Stage 5',
          role: 'CUSTOMER',
        },
      }),
      prisma.profile.create({
        data: {
          email: CUSTOMER_B_EMAIL,
          passwordHash,
          fullName: 'Pelanggan B Stage 5',
          whatsappNumber: '081255550002',
          brandName: 'Brand B Stage 5',
          role: 'CUSTOMER',
        },
      }),
      prisma.profile.create({
        data: {
          email: ADMIN_EMAIL,
          passwordHash,
          fullName: 'Admin Stage 5',
          whatsappNumber: '081255550003',
          brandName: 'PT Hallopedia',
          role: 'ADMIN',
        },
      }),
    ])
    customerAId = custA.id
    customerBId = custB.id
    adminId = adminUser.id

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
    fakeMidtrans.reset()
    fakePush.reset()
    await cleanupOrdersForTestUsers()
  })

  afterAll(async () => {
    eventHub.closeAll()
    await cleanupOrdersForTestUsers()
    await prisma.pushSubscription.deleteMany({
      where: { userId: { in: [customerAId, customerBId, adminId].filter(Boolean) } },
    })
    await prisma.profile.deleteMany({
      where: { email: { in: [CUSTOMER_A_EMAIL, CUSTOMER_B_EMAIL, ADMIN_EMAIL] } },
    })
    await prisma.$disconnect()
  })

  it('initiates Snap payment with server amount, reuses active PENDING token, and blocks IDOR/expired/invoice/tamper', async () => {
    const fullOrder = await createTestOrder(customerACookie, 'FULL')
    const invoiceOrder = await createTestOrder(customerACookie, 'INVOICE')

    // Tampered amount field rejected with 400
    const tamperRes = await request(app)
      .post(`/api/orders/${fullOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL', amount: 1 })
    expect(tamperRes.status).toBe(400)

    // Cross-user IDOR blocked with 404
    const idorPay = await request(app)
      .post(`/api/orders/${fullOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({ purpose: 'INITIAL' })
    expect(idorPay.status).toBe(404)

    // Unapproved INVOICE order rejected from Midtrans Snap with 409 INVOICE_NOT_APPROVED
    const invoiceSnap = await request(app)
      .post(`/api/orders/${invoiceOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INVOICE_SETTLEMENT' })
    expect(invoiceSnap.status).toBe(409)
    expect(invoiceSnap.body.code).toBe('INVOICE_NOT_APPROVED')

    // Cross-scheme INVOICE_SETTLEMENT on FULL & DP orders rejected with 409 INVALID_PAYMENT_PURPOSE
    const fullWrongPurpose = await request(app)
      .post(`/api/orders/${fullOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INVOICE_SETTLEMENT' })
    expect(fullWrongPurpose.status).toBe(409)
    expect(fullWrongPurpose.body.code).toBe('INVALID_PAYMENT_PURPOSE')

    const dpOrderForPurposeCheck = await createTestOrder(customerACookie, 'DP', true)
    const dpWrongPurpose = await request(app)
      .post(`/api/orders/${dpOrderForPurposeCheck.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INVOICE_SETTLEMENT' })
    expect(dpWrongPurpose.status).toBe(409)
    expect(dpWrongPurpose.body.code).toBe('INVALID_PAYMENT_PURPOSE')

    // Valid Snap initiation (201)
    const pay1 = await request(app)
      .post(`/api/orders/${fullOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL', channel: 'VA_BCA' })
    expect(pay1.status).toBe(201)
    expect(pay1.body.data).toMatchObject({
      orderId: fullOrder.id,
      amountIdr: 500_000,
      paymentPurpose: 'FULL',
      reused: false,
    })
    expect(pay1.body.data.midtransOrderId).toBe(`${fullOrder.orderCode}-P1`)
    expect(fakeMidtrans.snapCalls).toHaveLength(1)

    // Second click while PENDING reuses exact same Snap token (200, no extra Midtrans API call)
    const pay2 = await request(app)
      .post(`/api/orders/${fullOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL' })
    expect(pay2.status).toBe(200)
    expect(pay2.body.data.reused).toBe(true)
    expect(pay2.body.data.snapToken).toBe(pay1.body.data.snapToken)
    expect(fakeMidtrans.snapCalls).toHaveLength(1)

    // Overdue order cannot initiate Snap -> lazily expired + 409 ORDER_ALREADY_EXPIRED
    const overdueOrder = await createTestOrder(customerACookie, 'FULL')
    await prisma.order.update({
      where: { id: overdueOrder.id },
      data: { paymentExpiresAt: new Date(Date.now() - 60_000) },
    })
    const expiredSnap = await request(app)
      .post(`/api/orders/${overdueOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL' })
    expect(expiredSnap.status).toBe(409)
    expect(expiredSnap.body.code).toBe('ORDER_ALREADY_EXPIRED')
  })

  it('enforces Midtrans webhook SHA-512 signature, gross_amount check, fraud_status=challenge, and replay idempotency', async () => {
    const fullOrder = await createTestOrder(customerACookie, 'FULL')
    const initRes = await request(app)
      .post(`/api/orders/${fullOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL' })
    const midtransOrderId = initRes.body.data.midtransOrderId as string

    // 1. Missing signature_key -> 401 INVALID_SIGNATURE (CSRF-exempt without Origin/cookie)
    const noSig = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransOrderId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
    })
    expect(noSig.status).toBe(401)
    expect(noSig.body.code).toBe('INVALID_SIGNATURE')

    // 2. Forged signature_key -> 401 INVALID_SIGNATURE
    const badSig = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransOrderId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: 'a'.repeat(128),
    })
    expect(badSig.status).toBe(401)
    expect(badSig.body.code).toBe('INVALID_SIGNATURE')

    // 3. Amount mismatch detected via Midtrans Status API -> 422 AMOUNT_MISMATCH
    fakeMidtrans.statusOverrides.set(midtransOrderId, {
      orderId: midtransOrderId,
      transactionId: 'tx-mismatch-01',
      statusCode: '200',
      grossAmount: '499999.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'qris',
      vaBank: null,
      rawPayload: { gross_amount: '499999.00' },
    })
    const mismatchRes = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransOrderId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(midtransOrderId, '200', '500000.00'),
    })
    expect(mismatchRes.status).toBe(422)
    expect(mismatchRes.body.code).toBe('AMOUNT_MISMATCH')

    // 4. capture + fraud_status=challenge MUST NOT settle order
    fakeMidtrans.statusOverrides.set(midtransOrderId, {
      orderId: midtransOrderId,
      transactionId: 'tx-challenge-01',
      statusCode: '200',
      grossAmount: '500000.00',
      transactionStatus: 'capture',
      fraudStatus: 'challenge',
      paymentType: 'credit_card',
      vaBank: null,
      rawPayload: { transaction_status: 'capture', fraud_status: 'challenge' },
    })
    const challengeRes = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransOrderId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'capture',
      fraud_status: 'challenge',
      signature_key: signMidtrans(midtransOrderId, '200', '500000.00'),
    })
    expect(challengeRes.status).toBe(200)
    expect(challengeRes.body.data.paymentStatus).toBe('PENDING')
    expect(challengeRes.body.data.orderStatus).toBe('PENDING_PAYMENT')

    // 5. Valid settlement -> PAID + exact balance
    fakeMidtrans.statusOverrides.set(midtransOrderId, {
      orderId: midtransOrderId,
      transactionId: 'tx-settled-01',
      statusCode: '200',
      grossAmount: '500000.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'bank_transfer',
      vaBank: 'bca',
      rawPayload: { transaction_status: 'settlement' },
    })
    const settled1 = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransOrderId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(midtransOrderId, '200', '500000.00'),
    })
    expect(settled1.status).toBe(200)
    expect(settled1.body.data).toMatchObject({
      paymentStatus: 'SETTLED',
      orderStatus: 'PAID',
      idempotent: false,
    })

    const logsAfter1 = await prisma.orderStatusLog.findMany({ where: { orderId: fullOrder.id } })
    expect(logsAfter1).toHaveLength(2)

    // 6. Replay exact same settlement webhook -> 200 idempotent no-op, ZERO duplicate logs
    const settled2 = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransOrderId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(midtransOrderId, '200', '500000.00'),
    })
    expect(settled2.status).toBe(200)
    expect(settled2.body.data.idempotent).toBe(true)

    const logsAfter2 = await prisma.orderStatusLog.findMany({ where: { orderId: fullOrder.id } })
    expect(logsAfter2).toHaveLength(2)
  })

  it('supports DP 50% reconciliation fallback and non-regression settlement when order is already SCHEDULED', async () => {
    const dpOrder = await createTestOrder(customerACookie, 'DP', true) // Rp 1.000.000 (DP 500.000)

    // DP_SETTLEMENT rejected before initial DP paid
    const earlySettle = await request(app)
      .post(`/api/orders/${dpOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'DP_SETTLEMENT' })
    expect(earlySettle.status).toBe(409)
    expect(earlySettle.body.code).toBe('DP_INITIAL_REQUIRED')

    // Initiate DP_INITIAL (500,000)
    const dpInit = await request(app)
      .post(`/api/orders/${dpOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL', channel: 'QRIS' })
    expect(dpInit.status).toBe(201)
    expect(dpInit.body.data.amountIdr).toBe(500_000)
    const dpPaymentId = dpInit.body.data.paymentId as string
    const dpMidtransId = dpInit.body.data.midtransOrderId as string

    // Cross-user IDOR on reconciliation -> 404
    const idorRecon = await request(app)
      .post(`/api/orders/${dpOrder.id}/payments/${dpPaymentId}/reconciliation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({})
    expect(idorRecon.status).toBe(404)

    // Customer reconciles DP_INITIAL via Status API (no webhook/ngrok required!)
    fakeMidtrans.statusOverrides.set(dpMidtransId, {
      orderId: dpMidtransId,
      transactionId: 'tx-dp-init-01',
      statusCode: '200',
      grossAmount: '500000.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'qris',
      vaBank: null,
      rawPayload: { transaction_status: 'settlement' },
    })
    const reconRes = await request(app)
      .post(`/api/orders/${dpOrder.id}/payments/${dpPaymentId}/reconciliation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(reconRes.status).toBe(200)
    expect(reconRes.body.data.paymentStatus).toBe('SETTLED')
    expect(reconRes.body.data.order.status).toBe('DP_PAID')
    expect(reconRes.body.data.order.paymentSummary).toMatchObject({
      paidIdr: 500_000,
      remainingIdr: 500_000,
    })

    // Advance order to operational SCHEDULED stage, then settle remaining DP via webhook -> status MUST stay SCHEDULED!
    await prisma.order.update({ where: { id: dpOrder.id }, data: { status: 'SCHEDULED' } })

    const dpSettleInit = await request(app)
      .post(`/api/orders/${dpOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'DP_SETTLEMENT', channel: 'VA_BRI' })
    expect(dpSettleInit.status).toBe(201)
    expect(dpSettleInit.body.data.amountIdr).toBe(500_000)
    const settleMidtransId = dpSettleInit.body.data.midtransOrderId as string

    fakeMidtrans.statusOverrides.set(settleMidtransId, {
      orderId: settleMidtransId,
      transactionId: 'tx-dp-settle-01',
      statusCode: '200',
      grossAmount: '500000.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'bank_transfer',
      vaBank: 'bri',
      rawPayload: { transaction_status: 'settlement' },
    })
    const settleHook = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: settleMidtransId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(settleMidtransId, '200', '500000.00'),
    })
    expect(settleHook.status).toBe(200)
    expect(settleHook.body.data.orderStatus).toBe('SCHEDULED')

    const finalOrder = await prisma.order.findUniqueOrThrow({ where: { id: dpOrder.id } })
    expect(finalOrder.status).toBe('SCHEDULED')
    expect(finalOrder.paidAmount.toNumber()).toBe(1_000_000)
    expect(finalOrder.remainingAmount.toNumber()).toBe(0)
  })

  it('runs expiry sweeper safely (respects grace, INVOICE, DP_PAID) and flags late settlement on EXPIRED order', async () => {
    const overdueOrder = await createTestOrder(customerACookie, 'FULL')
    const graceOrder = await createTestOrder(customerACookie, 'FULL')
    const invoiceOrder = await createTestOrder(customerACookie, 'INVOICE')
    const dpPaidOrder = await createTestOrder(customerACookie, 'DP', true)
    const lateOrder = await createTestOrder(customerACookie, 'FULL')

    // Create PENDING payment on lateOrder before expiring it
    const latePayInit = await request(app)
      .post(`/api/orders/${lateOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INITIAL' })
    const lateMidtransId = latePayInit.body.data.midtransOrderId as string

    await prisma.order.update({
      where: { id: overdueOrder.id },
      data: { paymentExpiresAt: new Date(Date.now() - 20 * 60_000) },
    })
    await prisma.order.update({
      where: { id: lateOrder.id },
      data: { paymentExpiresAt: new Date(Date.now() - 20 * 60_000) },
    })
    await prisma.order.update({
      where: { id: graceOrder.id },
      data: { paymentExpiresAt: new Date(Date.now() - 3 * 60_000) }, // inside 10m grace
    })
    await prisma.order.update({
      where: { id: dpPaidOrder.id },
      data: {
        status: 'DP_PAID',
        paidAmount: new Prisma.Decimal('500000.00'),
        remainingAmount: new Prisma.Decimal('500000.00'),
        paymentExpiresAt: new Date(Date.now() - 60 * 60_000),
      },
    })

    const sweep = await runExpirySweepOnce(prisma, { expiryHours: 12, graceMinutes: 10 })
    expect(sweep.acquired).toBe(true)
    expect(sweep.expiredOrderIds).toContain(overdueOrder.id)
    expect(sweep.expiredOrderIds).toContain(lateOrder.id)
    expect(sweep.expiredOrderIds).not.toContain(graceOrder.id)
    expect(sweep.expiredOrderIds).not.toContain(invoiceOrder.id)
    expect(sweep.expiredOrderIds).not.toContain(dpPaidOrder.id)

    // Verify sweeper marked BOTH lateOrder AND its Payment as EXPIRED before the late Midtrans settlement arrives
    const sweptLatePayment = await prisma.payment.findUniqueOrThrow({
      where: { midtransOrderId: lateMidtransId },
    })
    expect(sweptLatePayment.status).toBe('EXPIRED')

    fakeMidtrans.statusOverrides.set(lateMidtransId, {
      orderId: lateMidtransId,
      transactionId: 'tx-late-01',
      statusCode: '200',
      grossAmount: '500000.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'qris',
      vaBank: null,
      rawPayload: { transaction_status: 'settlement' },
    })

    const lateHook = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: lateMidtransId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(lateMidtransId, '200', '500000.00'),
    })
    expect(lateHook.status).toBe(200)
    expect(lateHook.body.data).toMatchObject({
      paymentStatus: 'SETTLED',
      orderStatus: 'EXPIRED',
      idempotent: false,
      reconciliationFlag: true,
    })

    // Replaying the exact late settlement webhook must be an idempotent no-op with zero duplicate Admin alerts
    const lateHookReplay = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: lateMidtransId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(lateMidtransId, '200', '500000.00'),
    })
    expect(lateHookReplay.status).toBe(200)
    expect(lateHookReplay.body.data).toMatchObject({
      paymentStatus: 'SETTLED',
      orderStatus: 'EXPIRED',
      idempotent: true,
      reconciliationFlag: true,
    })

    const lateOrderAfter = await prisma.order.findUniqueOrThrow({ where: { id: lateOrder.id } })
    expect(lateOrderAfter.status).toBe('EXPIRED')
    const reconLogs = await prisma.orderStatusLog.findMany({
      where: { orderId: lateOrder.id, note: { contains: 'REKONSILIASI ADMIN' } },
    })
    expect(reconLogs).toHaveLength(1)
  })

  it('enforces ADMIN RBAC and handles Invoice APPROVE, non-regression SETTLE, and REJECT workflows', async () => {
    const invApproveOrder = await createTestOrder(customerACookie, 'INVOICE', true)
    const invRejectOrder = await createTestOrder(customerACookie, 'INVOICE')
    const fullOrder = await createTestOrder(customerACookie, 'FULL')

    // CUSTOMER blocked with 403 on Admin endpoints
    const custTryAdmin = await request(app)
      .patch(`/api/admin/orders/${invApproveOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ action: 'APPROVE' })
    expect(custTryAdmin.status).toBe(403)

    // Non-invoice order rejected with 422
    const nonInv = await request(app)
      .patch(`/api/admin/orders/${fullOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE' })
    expect(nonInv.status).toBe(422)
    expect(nonInv.body.code).toBe('NOT_AN_INVOICE_ORDER')

    // Admin lists orders and inspects detail
    const adminList = await request(app).get('/api/admin/orders').set('Cookie', adminCookie)
    expect(adminList.status).toBe(200)
    expect(adminList.body.data.length).toBeGreaterThanOrEqual(3)

    // SETTLE before APPROVE is blocked (409 INVOICE_NOT_APPROVED)
    const prematureSettle = await request(app)
      .patch(`/api/admin/orders/${invApproveOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'SETTLE' })
    expect(prematureSettle.status).toBe(409)
    expect(prematureSettle.body.code).toBe('INVOICE_NOT_APPROVED')

    // Admin APPROVE with dueAt
    const dueAt = getFutureDateIso(14)
    const approved = await request(app)
      .patch(`/api/admin/orders/${invApproveOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE', dueAt })
    expect(approved.status).toBe(200)
    expect(approved.body.data.status).toBe('INVOICE_APPROVED')
    expect(approved.body.data.paymentSummary).toMatchObject({
      approvalStatus: 'APPROVED',
      invoiceDueAt: dueAt,
    })

    // Advance to SCHEDULED then Admin SETTLE -> keeps SCHEDULED (non-regression) + sets paid=1M
    await prisma.order.update({ where: { id: invApproveOrder.id }, data: { status: 'SCHEDULED' } })
    const settled = await request(app)
      .patch(`/api/admin/orders/${invApproveOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'SETTLE' })
    expect(settled.status).toBe(200)
    expect(settled.body.data.status).toBe('SCHEDULED')
    expect(settled.body.data.paymentSummary).toMatchObject({
      approvalStatus: 'SETTLED',
      paidIdr: 1_000_000,
      remainingIdr: 0,
    })

    // Admin REJECT requires reason >= 10 chars (400 if short)
    const shortReject = await request(app)
      .patch(`/api/admin/orders/${invRejectOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'REJECT', reason: 'pendek' })
    expect(shortReject.status).toBe(400)

    const validReject = await request(app)
      .patch(`/api/admin/orders/${invRejectOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'REJECT', reason: 'Dokumen PO resmi instansi belum terlampir.' })
    expect(validReject.status).toBe(200)
    expect(validReject.body.data.status).toBe('CANCELLED')
  })

  it('supports in-system PayLater Invoice Midtrans Snap settlement (non-regression) and Guardrail #5 double-settlement protection', async () => {
    await prisma.pushSubscription.upsert({
      where: { endpoint: 'https://fcm.googleapis.com/fcm/send/admin-paylater-04e' },
      create: {
        userId: adminId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/admin-paylater-04e',
        p256dhKey: 'BAdminPayLaterKey0123456789012345',
        authKey: 'AdminAuthKey1234',
      },
      update: { userId: adminId },
    })

    const invOrder = await createTestOrder(customerACookie, 'INVOICE', true)

    // 1. Admin APPROVE without dueAt -> defaults automatically to createdAt + 7 days (WITA)
    const approved = await request(app)
      .patch(`/api/admin/orders/${invOrder.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE' })
    expect(approved.status).toBe(200)
    const expectedDefaultDue = addDaysToIsoDate(
      getWitaDateIso(new Date(approved.body.data.createdAt as string)),
      7,
    )
    expect(approved.body.data.paymentSummary).toMatchObject({
      approvalStatus: 'APPROVED',
      invoiceDueAt: expectedDefaultDue,
      remainingIdr: 1_000_000,
    })

    // 2. Advance order to PUBLISHED (PayLater: campaign runs & publishes BEFORE invoice is paid)
    await prisma.order.update({ where: { id: invOrder.id }, data: { status: 'PUBLISHED' } })

    // 3. Customer initiates Midtrans Snap for approved Invoice -> 201 with -I1 suffix & token reuse on 2nd click
    const init1 = await request(app)
      .post(`/api/orders/${invOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INVOICE_SETTLEMENT', channel: 'VA_BCA' })
    expect(init1.status).toBe(201)
    expect(init1.body.data).toMatchObject({
      paymentPurpose: 'INVOICE_SETTLEMENT',
      amountIdr: 1_000_000,
      reused: false,
    })
    const midtransId = init1.body.data.midtransOrderId as string
    expect(midtransId).toBe(`${invOrder.orderCode}-I1`)

    const init2 = await request(app)
      .post(`/api/orders/${invOrder.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INVOICE_SETTLEMENT', channel: 'VA_BCA' })
    expect(init2.status).toBe(200)
    expect(init2.body.data.reused).toBe(true)

    // 4. Midtrans webhook settles Invoice -> non-regression keeps PUBLISHED, approvalStatus=SETTLED, Admin gets push
    fakeMidtrans.statusOverrides.set(midtransId, {
      orderId: midtransId,
      transactionId: 'tx-inv-paylater-01',
      statusCode: '200',
      grossAmount: '1000000.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'bank_transfer',
      vaBank: 'bca',
      rawPayload: { transaction_status: 'settlement' },
    })
    const hook = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: midtransId,
      status_code: '200',
      gross_amount: '1000000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(midtransId, '200', '1000000.00'),
    })
    expect(hook.status).toBe(200)
    expect(hook.body.data).toMatchObject({
      paymentStatus: 'SETTLED',
      orderStatus: 'PUBLISHED',
      reconciliationFlag: false,
    })

    const settledDetail = await request(app)
      .get(`/api/orders/${invOrder.id}`)
      .set('Cookie', customerACookie)
    expect(settledDetail.status).toBe(200)
    expect(settledDetail.body.data.status).toBe('PUBLISHED')
    expect(settledDetail.body.data.paymentSummary).toMatchObject({
      approvalStatus: 'SETTLED',
      paidIdr: 1_000_000,
      remainingIdr: 0,
      lastChannel: 'VA_BCA',
    })
    expect(
      fakePush.deliveries.some((d) => d.target.endpoint.includes('admin-paylater-04e')),
    ).toBe(true)

    // 5. Guardrail #5 Anti-Double-Settlement: Admin manual SETTLE followed by late Snap webhook -> flags reconciliation without 422 crash
    const raceInv = await createTestOrder(customerACookie, 'INVOICE')
    await request(app)
      .patch(`/api/admin/orders/${raceInv.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'APPROVE' })
      .expect(200)
    const raceSnap = await request(app)
      .post(`/api/orders/${raceInv.id}/payments`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ purpose: 'INVOICE_SETTLEMENT', channel: 'QRIS' })
      .expect(201)
    const raceMidtransId = raceSnap.body.data.midtransOrderId as string

    await request(app)
      .patch(`/api/admin/orders/${raceInv.id}/invoice`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ action: 'SETTLE' })
      .expect(200)

    fakeMidtrans.statusOverrides.set(raceMidtransId, {
      orderId: raceMidtransId,
      transactionId: 'tx-inv-double-race',
      statusCode: '200',
      grossAmount: '500000.00',
      transactionStatus: 'settlement',
      fraudStatus: 'accept',
      paymentType: 'qris',
      vaBank: null,
      rawPayload: { transaction_status: 'settlement' },
    })
    const lateRaceHook = await request(app).post('/api/payments/midtrans/notifications').send({
      order_id: raceMidtransId,
      status_code: '200',
      gross_amount: '500000.00',
      transaction_status: 'settlement',
      signature_key: signMidtrans(raceMidtransId, '200', '500000.00'),
    })
    expect(lateRaceHook.status).toBe(200)
    expect(lateRaceHook.body.data.reconciliationFlag).toBe(true)

    const doubleSettleLog = await prisma.orderStatusLog.findFirst({
      where: { orderId: raceInv.id, note: { contains: 'sudah tercatat lunas' } },
    })
    expect(doubleSettleLog).not.toBeNull()
  })

  it('dispatches daily automated WITA invoice reminders (H-3..Overdue) idempotently with Admin D-Day/Overdue push & manual reminder RBAC', async () => {
    await prisma.pushSubscription.upsert({
      where: { endpoint: 'https://fcm.googleapis.com/fcm/send/cust-reminder-04e' },
      create: {
        userId: customerAId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/cust-reminder-04e',
        p256dhKey: 'BCustRemindKey01234567890123456',
        authKey: 'CustAuthKey1234',
      },
      update: { userId: customerAId },
    })
    await prisma.pushSubscription.upsert({
      where: { endpoint: 'https://fcm.googleapis.com/fcm/send/admin-reminder-04e' },
      create: {
        userId: adminId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/admin-reminder-04e',
        p256dhKey: 'BAdminRemindKey0123456789012345',
        authKey: 'AdminAuthKey123',
      },
      update: { userId: adminId },
    })

    const baseNow = new Date('2026-12-30T03:00:00.000Z') // 11:00 WITA on 2026-12-30
    const todayWita = getWitaDateIso(baseNow)

    const [farOrder, h3Order, h1Order, dueTodayOrder, overdueOrder, pendingReviewOrder] =
      await Promise.all([
        createTestOrder(customerACookie, 'INVOICE'),
        createTestOrder(customerACookie, 'INVOICE'),
        createTestOrder(customerACookie, 'INVOICE'),
        createTestOrder(customerACookie, 'INVOICE'),
        createTestOrder(customerACookie, 'INVOICE'),
        createTestOrder(customerACookie, 'INVOICE'),
      ])

    const setApprovedDue = (id: string, offsetDays: number) =>
      prisma.order.update({
        where: { id },
        data: {
          status: 'INVOICE_APPROVED',
          invoiceApprovalStatus: 'APPROVED',
          invoiceDueAt: new Date(`${addDaysToIsoDate(todayWita, offsetDays)}T00:00:00.000Z`),
        },
      })

    await Promise.all([
      setApprovedDue(farOrder.id, 4), // H-4: outside lead window, must NOT remind
      setApprovedDue(h3Order.id, 3), // H-3
      setApprovedDue(h1Order.id, 1), // H-1
      setApprovedDue(dueTodayOrder.id, 0), // Hari-H -> notifies Admin too
      setApprovedDue(overdueOrder.id, -1), // Overdue H+1 -> notifies Admin too
    ])

    // 1. First daily sweep on baseNow -> reminds exactly 4 orders (H3, H1, DUE_TODAY, OVERDUE)
    const sweep1 = await runInvoiceReminderSweepOnce(
      prisma,
      { eventHub, webPushAdapter: fakePush },
      { now: baseNow },
    )
    expect(sweep1.acquired).toBe(true)
    expect(sweep1.remindedCount).toBe(4)
    const stageByOrderId = new Map(sweep1.items.map((item) => [item.orderId, item]))
    expect(stageByOrderId.get(h3Order.id)).toMatchObject({ stage: 'H3', notifiedAdmin: false })
    expect(stageByOrderId.get(h1Order.id)).toMatchObject({ stage: 'H1', notifiedAdmin: false })
    expect(stageByOrderId.get(dueTodayOrder.id)).toMatchObject({ stage: 'DUE_TODAY', notifiedAdmin: true })
    expect(stageByOrderId.get(overdueOrder.id)).toMatchObject({ stage: 'OVERDUE', notifiedAdmin: true })
    expect(stageByOrderId.has(farOrder.id)).toBe(false)
    expect(stageByOrderId.has(pendingReviewOrder.id)).toBe(false)

    // Customer received 4 pushes; Admin received 2 pushes (DUE_TODAY & OVERDUE only)
    const custPushes = fakePush.deliveries.filter((d) =>
      d.target.endpoint.includes('cust-reminder-04e'),
    )
    const adminPushes = fakePush.deliveries.filter((d) =>
      d.target.endpoint.includes('admin-reminder-04e'),
    )
    expect(custPushes).toHaveLength(4)
    expect(adminPushes).toHaveLength(2)

    // Chat message created as unread ADMIN message so NotificationBell lights up
    const dueMsgs = await prisma.message.findMany({
      where: { conversation: { orderId: dueTodayOrder.id }, senderRole: 'ADMIN' },
    })
    expect(dueMsgs).toHaveLength(1)
    expect(dueMsgs[0]?.readByCustomer).toBe(false)
    expect(dueMsgs[0]?.readByAdmin).toBe(true)

    // 2. Second sweep on SAME WITA day -> 100% idempotent (0 reminders)
    fakePush.reset()
    const sweepSameDay = await runInvoiceReminderSweepOnce(
      prisma,
      { eventHub, webPushAdapter: fakePush },
      { now: new Date(baseNow.getTime() + 60 * 60_000) },
    )
    expect(sweepSameDay.remindedCount).toBe(0)
    expect(fakePush.deliveries).toHaveLength(0)

    // 3. Next day (+24h WITA) -> daily progression (farOrder now H-3, h3 -> H-2, h1 -> DUE_TODAY, dueToday -> OVERDUE, overdue -> OVERDUE)
    const nextDay = new Date(baseNow.getTime() + 24 * 60 * 60_000)
    const sweepNextDay = await runInvoiceReminderSweepOnce(
      prisma,
      { eventHub, webPushAdapter: fakePush },
      { now: nextDay },
    )
    expect(sweepNextDay.remindedCount).toBe(5)
    const nextStages = new Map(sweepNextDay.items.map((item) => [item.orderId, item.stage]))
    expect(nextStages.get(farOrder.id)).toBe('H3')
    expect(nextStages.get(h3Order.id)).toBe('H2')
    expect(nextStages.get(h1Order.id)).toBe('DUE_TODAY')
    expect(nextStages.get(dueTodayOrder.id)).toBe('OVERDUE')

    // 4. Manual Admin reminder endpoint: CUSTOMER blocked (403), unapproved blocked (409), Admin succeeds (200)
    await request(app)
      .post(`/api/admin/orders/${h1Order.id}/invoice/reminder`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
      .expect(403)

    await request(app)
      .post(`/api/admin/orders/${pendingReviewOrder.id}/invoice/reminder`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({})
      .expect(409)

    fakePush.reset()
    const manualRes = await request(app)
      .post(`/api/admin/orders/${h1Order.id}/invoice/reminder`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ note: 'Mohon konfirmasi bila ada kendala pembayaran.' })
    expect(manualRes.status).toBe(200)
    expect(manualRes.body.data.paymentSummary.reminderCount).toBeGreaterThanOrEqual(3)
    expect(
      fakePush.deliveries.some((d) => d.target.endpoint.includes('cust-reminder-04e')),
    ).toBe(true)
  })
})
