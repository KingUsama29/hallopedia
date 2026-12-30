import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedCatalog } from '../../prisma/seed.js'
import { MemoryWebPushAdapter } from '../../src/adapters/web-push.adapter.js'
import { createApp } from '../../src/app.js'
import { loadEnv, type AppEnv } from '../../src/config/env.js'
import { EventHub } from '../../src/services/event-hub.service.js'
import { isAllowedPushEndpointUrl } from '../../src/validators/communication.validator.js'

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

const parsedTestDbName = new URL(TEST_DB_URL).pathname.replace(/^\//, '')
if (!parsedTestDbName.endsWith('_test')) {
  throw new Error(
    `Safety guard: communication integration tests must target a *_test DB (got "${parsedTestDbName}").`,
  )
}

const TEST_ORIGIN = 'http://localhost:3000'
const CUSTOMER_A_EMAIL = 'comm-customer-a@stage7a.test'
const CUSTOMER_B_EMAIL = 'comm-customer-b@stage7a.test'
const ADMIN_EMAIL = 'comm-admin@stage7a.test'
const TEST_PASSWORD = 'StrongCommPass2026!'

function buildStage7ATestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DB_URL,
    FRONTEND_ORIGIN: TEST_ORIGIN,
    JWT_ACCESS_SECRET: 'comm-test-access-secret-minimum-32-chars-001',
    JWT_REFRESH_SECRET: 'comm-test-refresh-secret-minimum-32-chars-002',
    JWT_ISSUER: 'hallopedia-api',
    MIDTRANS_SERVER_KEY: 'test-midtrans-server-key-stage7a-fixture-012345',
    MIDTRANS_CLIENT_KEY: 'test-midtrans-client-key-stage7a-fixture-012345',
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

interface ParsedSseEvent {
  event: string
  data: unknown
}

async function openSseStream(
  baseUrl: string,
  cookieHeader: string,
): Promise<{
  events: ParsedSseEvent[]
  waitForEvent: (eventName: string, timeoutMs?: number) => Promise<ParsedSseEvent>
  close: () => void
}> {
  const controller = new AbortController()
  const res = await fetch(`${baseUrl}/api/events`, {
    headers: {
      Cookie: cookieHeader,
      Accept: 'text/event-stream',
    },
    signal: controller.signal,
  })
  expect(res.status).toBe(200)
  expect(res.headers.get('content-type')).toContain('text/event-stream')
  expect(res.body).not.toBeNull()

  const events: ParsedSseEvent[] = []
  const waiters: Array<{ eventName: string; resolve: (ev: ParsedSseEvent) => void }> = []
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const consume = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          let eventName = 'message'
          let dataRaw = ''
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim()
            else if (line.startsWith('data:')) dataRaw += line.slice(5).trim()
          }
          if (dataRaw) {
            const parsed: ParsedSseEvent = {
              event: eventName,
              data: JSON.parse(dataRaw) as unknown,
            }
            events.push(parsed)
            for (let i = waiters.length - 1; i >= 0; i -= 1) {
              if (waiters[i]!.eventName === eventName) {
                const waiter = waiters.splice(i, 1)[0]!
                waiter.resolve(parsed)
              }
            }
          }
          boundary = buffer.indexOf('\n\n')
        }
      }
    } catch {
      // AbortError on intentional close
    }
  }

  void consume()

  const waitForEvent = (eventName: string, timeoutMs = 3000): Promise<ParsedSseEvent> => {
    const existing = events.find((e) => e.event === eventName)
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for SSE event "${eventName}"`))
      }, timeoutMs)
      waiters.push({
        eventName,
        resolve: (ev) => {
          clearTimeout(timer)
          resolve(ev)
        },
      })
    })
  }

  await waitForEvent('connected')

  return {
    events,
    waitForEvent,
    close: () => {
      controller.abort()
    },
  }
}

describe('Stage 7A — Live Chat SSE, Tanya Admin, VAPID Web Push & DB FAQ Starter Prompts', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } })
  const env = buildStage7ATestEnv()
  const eventHub = new EventHub()
  const memoryPush = new MemoryWebPushAdapter()
  const app = createApp(env, {
    prisma,
    eventHub,
    webPushAdapter: memoryPush,
    rateLimitOverrides: {
      generalLimit: 500,
      authLimit: 100,
      adminLoginLimit: 100,
      createOrderLimit: 100,
      chatMessageLimit: 200,
      inquirySubmitLimit: 100,
      pushSubscriptionLimit: 100,
    },
  })

  let customerAId = ''
  let customerBId = ''
  let adminId = ''
  let customerACookie = ''
  let customerBCookie = ''
  let adminCookie = ''
  let hallosamarindaId = ''

  async function cleanupTestData() {
    const testUserIds = [customerAId, customerBId, adminId].filter(Boolean)
    if (testUserIds.length > 0) {
      await prisma.pushSubscription.deleteMany({ where: { userId: { in: testUserIds } } })
      const orders = await prisma.order.findMany({
        where: { customerId: { in: testUserIds } },
        select: { id: true },
      })
      const orderIds = orders.map((o) => o.id)
      if (orderIds.length > 0) {
        await prisma.message.deleteMany({ where: { conversation: { orderId: { in: orderIds } } } })
        await prisma.conversation.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.publicationSchedule.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.orderMaterial.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.orderBrief.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.orderItemAccount.deleteMany({ where: { orderItem: { orderId: { in: orderIds } } } })
        await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } })
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } })
      }
    }
    await prisma.preTransactionInquiry.deleteMany({
      where: { contact: { contains: 'stage7a' } },
    })
  }

  async function createOrderForCustomerA(): Promise<{ id: string; conversationId: string; orderCode: string }> {
    const res = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Kopi Mahakam Stage7A',
        contactWhatsapp: '081234567890',
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [hallosamarindaId],
          },
        ],
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: null,
          preferredTimeWita: null,
        },
        initialNotes: 'Order uji Stage 7A',
      })
    expect(res.status).toBe(201)
    expect(typeof res.body.data.conversationId).toBe('string')
    return {
      id: res.body.data.id as string,
      conversationId: res.body.data.conversationId as string,
      orderCode: res.body.data.orderCode as string,
    }
  }

  beforeAll(async () => {
    await seedCatalog(prisma)
    const smd = await prisma.mediaAccount.findUniqueOrThrow({ where: { slug: 'hallosamarinda' } })
    hallosamarindaId = smd.id

    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10)
    const [custA, custB, admin] = await Promise.all([
      prisma.profile.upsert({
        where: { email: CUSTOMER_A_EMAIL },
        create: {
          email: CUSTOMER_A_EMAIL,
          passwordHash,
          fullName: 'Aulia Pelanggan A',
          whatsappNumber: '081211110001',
          brandName: 'Kopi Mahakam',
          role: 'CUSTOMER',
        },
        update: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      }),
      prisma.profile.upsert({
        where: { email: CUSTOMER_B_EMAIL },
        create: {
          email: CUSTOMER_B_EMAIL,
          passwordHash,
          fullName: 'Budi Pelanggan B',
          whatsappNumber: '081211110002',
          brandName: 'Soto Banjar',
          role: 'CUSTOMER',
        },
        update: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      }),
      prisma.profile.upsert({
        where: { email: ADMIN_EMAIL },
        create: {
          email: ADMIN_EMAIL,
          passwordHash,
          fullName: 'Admin Operasional 7A',
          whatsappNumber: '081211119999',
          brandName: 'PT Hallopedia',
          role: 'ADMIN',
        },
        update: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      }),
    ])
    customerAId = custA.id
    customerBId = custB.id
    adminId = admin.id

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
  })

  beforeEach(async () => {
    memoryPush.reset()
    await cleanupTestData()
  })

  afterAll(async () => {
    eventHub.closeAll()
    await cleanupTestData()
    const testUserIds = [customerAId, customerBId, adminId].filter(Boolean)
    if (testUserIds.length > 0) {
      await prisma.profile.deleteMany({ where: { id: { in: testUserIds } } })
    }
    await prisma.$disconnect()
  })

  it('enforces Live Chat CRUD, Anti-IDOR 404, closed-order 409 lock, non-PII push payloads, and 410 Gone auto-cleanup', async () => {
    const orderA = await createOrderForCustomerA()

    // Register push subscriptions for Admin + Customer A (including one 410 Gone device)
    const adminEndpoint = 'https://fcm.googleapis.com/fcm/send/stage7a-admin-active'
    const custActiveEndpoint = 'https://updates.push.services.mozilla.com/wpush/v2/stage7a-cust-active'
    const custGoneEndpoint = 'https://fcm.googleapis.com/fcm/send/stage7a-cust-expired-410'
    memoryPush.goneEndpoints.add(custGoneEndpoint)

    const subAdminRes = await request(app)
      .post('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', adminCookie)
      .send({
        endpoint: adminEndpoint,
        keys: { p256dh: 'BAdminTestP256dhKeyValue0123456789', auth: 'AdminAuthSecret12' },
      })
    expect(subAdminRes.status).toBe(201)

    for (const endpoint of [custActiveEndpoint, custGoneEndpoint]) {
      const subRes = await request(app)
        .post('/api/push/subscriptions')
        .set('Origin', TEST_ORIGIN)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', customerACookie)
        .send({
          endpoint,
          keys: { p256dh: 'BCustTestP256dhKeyValue0123456789', auth: 'CustAuthSecret12' },
        })
      expect(subRes.status).toBe(201)
    }

    // Customer A sends confidential message
    const secretCustomerText = 'Nomor rahasia PIC 081999888777 dan brief promo internal'
    const sendCustRes = await request(app)
      .post(`/api/orders/${orderA.id}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ content: secretCustomerText })
    expect(sendCustRes.status).toBe(201)
    expect(sendCustRes.body.data.message.senderRole).toBe('CUSTOMER')
    expect(sendCustRes.body.data.message.readByAdmin).toBe(false)
    expect(sendCustRes.body.data.message.readByCustomer).toBe(true)

    // Verify Admin push notification contains ZERO raw message content / ZERO phone PII
    const adminPush = memoryPush.deliveries.find((d) => d.target.endpoint === adminEndpoint)
    expect(adminPush).toBeDefined()
    expect(JSON.stringify(adminPush!.payload)).not.toContain('081999888777')
    expect(JSON.stringify(adminPush!.payload)).not.toContain('brief promo internal')
    expect(adminPush!.payload.orderId).toBe(orderA.id)

    // Anti-IDOR: Customer B must get 404 on Customer A's conversation/messages/read
    const idorGet = await request(app)
      .get(`/api/orders/${orderA.id}/conversation`)
      .set('Cookie', customerBCookie)
    expect(idorGet.status).toBe(404)

    const idorSend = await request(app)
      .post(`/api/orders/${orderA.id}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerBCookie)
      .send({ content: 'Percobaan injeksi IDOR' })
    expect(idorSend.status).toBe(404)

    const idorRead = await request(app)
      .patch(`/api/orders/${orderA.id}/messages/read`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerBCookie)
      .send({})
    expect(idorRead.status).toBe(404)

    // Customer trying Admin conversation routes -> 403
    const custAdminConv = await request(app)
      .get('/api/admin/conversations')
      .set('Cookie', customerACookie)
    expect(custAdminConv.status).toBe(403)

    // Admin lists conversations and sees 1 unread message
    const listConvRes = await request(app)
      .get('/api/admin/conversations')
      .set('Cookie', adminCookie)
    expect(listConvRes.status).toBe(200)
    const foundThread = (listConvRes.body.data as Array<{ orderId: string; unreadByAdminCount: number }>).find(
      (t) => t.orderId === orderA.id,
    )
    expect(foundThread).toBeDefined()
    expect(foundThread!.unreadByAdminCount).toBe(1)

    // Admin replies -> auto-marks customer messages read, pushes minimal non-PII payload, auto-deletes 410 Gone sub
    memoryPush.deliveries.length = 0
    const secretAdminReply = 'Silakan cek Google Drive https://drive.google.com/file/d/Rahasia123/view'
    const adminReplyRes = await request(app)
      .post(`/api/admin/conversations/${orderA.conversationId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', adminCookie)
      .send({ content: secretAdminReply })
    expect(adminReplyRes.status).toBe(201)
    expect(adminReplyRes.body.data.message.senderRole).toBe('ADMIN')
    expect(adminReplyRes.body.data.message.readByCustomer).toBe(false)

    // Customer push received ONLY on active endpoint and contains ZERO raw message text
    expect(memoryPush.deliveries).toHaveLength(1)
    expect(memoryPush.deliveries[0]!.target.endpoint).toBe(custActiveEndpoint)
    expect(JSON.stringify(memoryPush.deliveries[0]!.payload)).not.toContain('Rahasia123')
    expect(memoryPush.deliveries[0]!.payload.unreadCount).toBe(1)

    // 410 Gone subscription must be auto-deleted from PostgreSQL!
    const remainingSubs = await prisma.pushSubscription.findMany({
      where: { userId: customerAId },
    })
    expect(remainingSubs).toHaveLength(1)
    expect(remainingSubs[0]!.endpoint).toBe(custActiveEndpoint)

    // Customer A fetches conversation and marks Admin reply as read
    const convGetRes = await request(app)
      .get(`/api/orders/${orderA.id}/conversation`)
      .set('Cookie', customerACookie)
    expect(convGetRes.status).toBe(200)
    expect(convGetRes.body.data.unreadByCustomerCount).toBe(1)

    const custMarkReadRes = await request(app)
      .patch(`/api/orders/${orderA.id}/messages/read`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({})
    expect(custMarkReadRes.status).toBe(200)
    expect(custMarkReadRes.body.data.markedCount).toBe(1)

    // Cancel order -> subsequent chat messages from Customer or Admin rejected with 409 CHAT_LOCKED
    const cancelRes = await request(app)
      .post(`/api/orders/${orderA.id}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ reason: 'Uji kunci percakapan saat dibatalkan' })
    expect(cancelRes.status).toBe(200)

    const lockedCustMsg = await request(app)
      .post(`/api/orders/${orderA.id}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ content: 'Coba kirim setelah batal' })
    expect(lockedCustMsg.status).toBe(409)
    expect(lockedCustMsg.body.code).toBe('CHAT_LOCKED')

    const lockedAdminMsg = await request(app)
      .post(`/api/admin/conversations/${orderA.conversationId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', adminCookie)
      .send({ content: 'Admin coba kirim setelah batal' })
    expect(lockedAdminMsg.status).toBe(409)
    expect(lockedAdminMsg.body.code).toBe('CHAT_LOCKED')

    // Closed Conversation on an otherwise active order must also reject Customer & Admin atomically (M3-S7A-R2)
    const activeOrderClosedThread = await createOrderForCustomerA()
    await prisma.conversation.update({
      where: { id: activeOrderClosedThread.conversationId },
      data: { status: 'CLOSED' },
    })
    const beforeClosedCount = await prisma.message.count({
      where: { conversationId: activeOrderClosedThread.conversationId },
    })
    const closedThreadCust = await request(app)
      .post(`/api/orders/${activeOrderClosedThread.id}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ content: 'Coba kirim ke thread CLOSED' })
    expect(closedThreadCust.status).toBe(409)
    expect(closedThreadCust.body.code).toBe('CHAT_LOCKED')

    const closedThreadAdmin = await request(app)
      .post(`/api/admin/conversations/${activeOrderClosedThread.conversationId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', adminCookie)
      .send({ content: 'Admin coba kirim ke thread CLOSED' })
    expect(closedThreadAdmin.status).toBe(409)
    expect(closedThreadAdmin.body.code).toBe('CHAT_LOCKED')

    const afterClosedCount = await prisma.message.count({
      where: { conversationId: activeOrderClosedThread.conversationId },
    })
    expect(afterClosedCount).toBe(beforeClosedCount)
  })

  it('enforces SSE /api/events auth (401) and strict per-user/role channel isolation', async () => {
    // Unauthenticated SSE must return 401
    const unauthSse = await request(app).get('/api/events')
    expect(unauthSse.status).toBe(401)

    const orderA = await createOrderForCustomerA()

    // Spin up ephemeral HTTP server on loopback port 0 for real streaming SSE test
    const server = http.createServer(app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address() as AddressInfo
    const baseUrl = `http://127.0.0.1:${address.port}`

    const streamA = await openSseStream(baseUrl, customerACookie)
    const streamB = await openSseStream(baseUrl, customerBCookie)
    const streamAdmin = await openSseStream(baseUrl, adminCookie)

    try {
      // Admin sends reply on Order A -> ONLY Customer A and Admin receive it; Customer B receives NOTHING
      const waitCustA = streamA.waitForEvent('chat.message')
      const waitAdmin = streamAdmin.waitForEvent('chat.message')

      const replyRes = await request(app)
        .post(`/api/admin/conversations/${orderA.conversationId}/messages`)
        .set('Origin', TEST_ORIGIN)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', adminCookie)
        .send({ content: 'Halo Pelanggan A, pesan SSE terisolasi.' })
      expect(replyRes.status).toBe(201)

      const [evA, evAdmin] = await Promise.all([waitCustA, waitAdmin])
      expect((evA.data as { orderId: string }).orderId).toBe(orderA.id)
      expect((evAdmin.data as { orderId: string }).orderId).toBe(orderA.id)

      // Public inquiry -> ONLY Admin receives inquiry.created; neither Customer A nor Customer B receives it
      const waitAdminInquiry = streamAdmin.waitForEvent('inquiry.created')
      const inqRes = await request(app)
        .post('/api/inquiries')
        .set('Origin', TEST_ORIGIN)
        .send({
          contact: '0812-stage7a-sse@test.id',
          packageContext: 'All In 1 Feed/Reels',
          message: 'Apakah bisa jadwalkan tayang Jumat malam?',
        })
      expect(inqRes.status).toBe(201)
      await waitAdminInquiry

      // Small grace pause to confirm leaked events never arrive on Customer B
      await new Promise((resolve) => setTimeout(resolve, 120))
      const nonConnectedB = streamB.events.filter((e) => e.event !== 'connected')
      expect(nonConnectedB).toHaveLength(0)

      const inquiryEventsOnA = streamA.events.filter((e) => e.event === 'inquiry.created')
      expect(inquiryEventsOnA).toHaveLength(0)
    } finally {
      streamA.close()
      streamB.close()
      streamAdmin.close()
      eventHub.closeAll()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }

    expect(eventHub.getActiveConnectionCount()).toBe(0)
  })

  it('handles Tanya Admin honeypot, rate-limit 429, RBAC, Push SSRF allowlist & DB starter prompts', async () => {
    // 1. Honeypot filled -> silent 201, ZERO DB row created
    const botRes = await request(app)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .send({
        contact: 'bot-stage7a@spam.test',
        message: 'Beli backlink murah sekarang juga!',
        website: 'https://spam-bot.example',
      })
    expect(botRes.status).toBe(201)
    const botRows = await prisma.preTransactionInquiry.findMany({
      where: { contact: 'bot-stage7a@spam.test' },
    })
    expect(botRows).toHaveLength(0)

    // 2. Valid public inquiry -> persisted + Admin resolves it
    const validInq = await request(app)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .send({
        contact: '081299990000-stage7a',
        packageContext: 'Paket Visit + Talent',
        message: 'Apakah jadwal Visit akhir pekan tersedia di Samarinda?',
        website: '',
      })
    expect(validInq.status).toBe(201)
    const inquiryId = validInq.body.data.id as string

    // Customer cannot view or resolve Admin inquiries -> 403
    const custListInq = await request(app)
      .get('/api/admin/inquiries')
      .set('Cookie', customerACookie)
    expect(custListInq.status).toBe(403)

    const adminListInq = await request(app)
      .get('/api/admin/inquiries')
      .set('Cookie', adminCookie)
    expect(adminListInq.status).toBe(200)
    expect(
      (adminListInq.body.data as Array<{ id: string }>).some((item) => item.id === inquiryId),
    ).toBe(true)

    const resolveRes = await request(app)
      .patch(`/api/admin/inquiries/${inquiryId}`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', adminCookie)
      .send({ adminReply: 'Tersedia Kak, tim Visit siap Sabtu pagi WITA.' })
    expect(resolveRes.status).toBe(200)
    expect(resolveRes.body.data.status).toBe('RESOLVED')
    expect(resolveRes.body.data.adminReply).toBe('Tersedia Kak, tim Visit siap Sabtu pagi WITA.')

    // 3. Dedicated rate-limit check on /api/inquiries (5/hr default; verified here with limit=2)
    const strictApp = createApp(env, {
      prisma,
      eventHub: new EventHub(),
      webPushAdapter: memoryPush,
      rateLimitOverrides: { inquirySubmitLimit: 2, generalLimit: 100 },
    })
    for (let i = 0; i < 2; i += 1) {
      const ok = await request(strictApp)
        .post('/api/inquiries')
        .set('Origin', TEST_ORIGIN)
        .send({
          contact: `0812stage7a-rl-${i}`,
          message: 'Pertanyaan uji batas laju pengiriman.',
        })
      expect(ok.status).toBe(201)
    }
    const blocked = await request(strictApp)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .send({
        contact: '0812stage7a-rl-blocked',
        message: 'Pertanyaan ketiga yang wajib terkena rate limit.',
      })
    expect(blocked.status).toBe(429)
    expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED')

    // 4. Web Push SSRF allowlist & cross-user delete protection
    expect(isAllowedPushEndpointUrl('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(isAllowedPushEndpointUrl('https://wns2-sg2p.notify.windows.com/w/?token=xyz')).toBe(true)
    expect(isAllowedPushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc')).toBe(false)
    expect(isAllowedPushEndpointUrl('https://169.254.169.254/latest/meta-data')).toBe(false)
    expect(isAllowedPushEndpointUrl('https://evil.example.com/push')).toBe(false)

    const unauthKey = await request(app).get('/api/push/public-key')
    expect(unauthKey.status).toBe(401)

    const authKey = await request(app)
      .get('/api/push/public-key')
      .set('Cookie', customerACookie)
    expect(authKey.status).toBe(200)
    expect(authKey.body.data.enabled).toBe(true)
    expect(typeof authKey.body.data.publicKey).toBe('string')

    const ssrfPush = await request(app)
      .post('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({
        endpoint: 'https://169.254.169.254/latest/meta-data/iam',
        keys: { p256dh: 'BTestKeyValidLength0123456789', auth: 'AuthKey12345' },
      })
    expect(ssrfPush.status).toBe(400)

    // Non-base64url keys must be rejected with 400 (DR-7A-04)
    const malformedPushKeys = await request(app)
      .post('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({
        endpoint: 'https://fcm.googleapis.com/fcm/send/stage8a-bad-keys',
        keys: { p256dh: 'invalid key with spaces & <script>!', auth: 'AuthKey12345' },
      })
    expect(malformedPushKeys.status).toBe(400)

    const validEndpoint = 'https://fcm.googleapis.com/fcm/send/stage7a-owner-check'
    await request(app)
      .post('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({
        endpoint: validEndpoint,
        keys: { p256dh: 'BTestKeyValidLength0123456789', auth: 'AuthKey12345' },
      })
      .expect(201)

    // Customer B cannot delete Customer A's push subscription
    const crossDelete = await request(app)
      .delete('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerBCookie)
      .send({ endpoint: validEndpoint })
    expect(crossDelete.status).toBe(200)
    expect(crossDelete.body.data.deleted).toBe(false)

    // Customer A deletes own push subscription
    const ownerDelete = await request(app)
      .delete('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ endpoint: validEndpoint })
    expect(ownerDelete.status).toBe(200)
    expect(ownerDelete.body.data.deleted).toBe(true)

    // Per-user device cap prunes oldest rows beyond 10 subscriptions (DR-7A-02)
    for (let i = 1; i <= 11; i += 1) {
      await request(app)
        .post('/api/push/subscriptions')
        .set('Origin', TEST_ORIGIN)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', customerACookie)
        .send({
          endpoint: `https://fcm.googleapis.com/fcm/send/stage8a-cap-${i}`,
          keys: { p256dh: 'BTestKeyValidLength0123456789', auth: 'AuthKey12345' },
        })
        .expect(201)
    }
    const cappedSubs = await prisma.pushSubscription.count({ where: { userId: customerAId } })
    expect(cappedSubs).toBe(10)

    // End-to-end HTTP POST /api/auth/logout { allDevices: true } revokes active SSE streams (DR-7A-01 / L1-S8A)
    const revokeEmail = 'comm-sse-revoke@stage8a.test'
    await prisma.profile.deleteMany({ where: { email: revokeEmail } })
    try {
      const regRes = await request(app)
        .post('/api/auth/register')
        .set('Origin', TEST_ORIGIN)
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({
          fullName: 'Pelanggan Revoke SSE',
          email: revokeEmail,
          whatsappNumber: '081299998888',
          brandName: 'Brand Revoke',
          password: TEST_PASSWORD,
        })
      expect(regRes.status).toBe(201)
      const revokeUserId = regRes.body.data.id as string
      const revokeCookie = toCookieHeader(regRes.headers['set-cookie'])

      let closedByRevoke = false
      const beforeCount = eventHub.getActiveConnectionCount()
      eventHub.subscribe({
        userId: revokeUserId,
        role: 'CUSTOMER',
        send: () => {},
        close: () => {
          closedByRevoke = true
        },
      })
      expect(eventHub.getActiveConnectionCount()).toBe(beforeCount + 1)

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Origin', TEST_ORIGIN)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', revokeCookie)
        .send({ allDevices: true })
      expect(logoutRes.status).toBe(200)
      expect(closedByRevoke).toBe(true)
      expect(eventHub.getActiveConnectionCount()).toBe(beforeCount)

      const postRevokeMe = await request(app).get('/api/auth/me').set('Cookie', revokeCookie)
      expect(postRevokeMe.status).toBe(401)
    } finally {
      await prisma.profile.deleteMany({ where: { email: revokeEmail } })
    }

    // 5. Public DB FAQ Starter Prompts endpoint
    const faqRes = await request(app).get('/api/chatbot/starter-prompts')
    expect(faqRes.status).toBe(200)
    expect(faqRes.headers['cache-control']).toContain('max-age=300')
    expect(faqRes.body.data.starterPrompts.length).toBeGreaterThanOrEqual(4)
    expect(faqRes.body.data.faqs.length).toBeGreaterThanOrEqual(9)
    expect(
      (faqRes.body.data.faqs as Array<{ id: string }>).some((f) => f.id === 'faq-dp-invoice'),
    ).toBe(true)
  })

  it('enforces 72-hour post-publish chat grace window and auto-locks expired PUBLISHED conversations', async () => {
    const order = await createOrderForCustomerA()
    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'PUBLISHED' },
    })

    // 1. Fresh PUBLISHED log (within 72h grace period) -> chat allowed + chatClosesAt exposed
    const freshLog = await prisma.orderStatusLog.create({
      data: {
        orderId: order.id,
        actorRole: 'ADMIN',
        previousStatus: 'SCHEDULED',
        newStatus: 'PUBLISHED',
        note: 'Tayang hari ini.',
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      },
    })

    const freshConv = await request(app)
      .get(`/api/orders/${order.id}/conversation`)
      .set('Cookie', customerACookie)
    expect(freshConv.status).toBe(200)
    expect(freshConv.body.data.chatLocked).toBe(false)
    expect(typeof freshConv.body.data.chatClosesAt).toBe('string')

    const freshSend = await request(app)
      .post(`/api/orders/${order.id}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ content: 'Terima kasih Admin, link tayangnya sudah saya cek!' })
    expect(freshSend.status).toBe(201)

    // 2. Backdate PUBLISHED log past 72 hours (73h ago) -> rejected with 409 CHAT_LOCKED and auto-closes thread
    await prisma.orderStatusLog.update({
      where: { id: freshLog.id },
      data: { createdAt: new Date(Date.now() - 73 * 60 * 60 * 1000) },
    })

    const expiredCustSend = await request(app)
      .post(`/api/orders/${order.id}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', customerACookie)
      .send({ content: 'Pesan setelah 72 jam tayang' })
    expect(expiredCustSend.status).toBe(409)
    expect(expiredCustSend.body.code).toBe('CHAT_LOCKED')

    const convRow = await prisma.conversation.findUnique({ where: { id: order.conversationId } })
    expect(convRow?.status).toBe('CLOSED')

    const expiredAdminSend = await request(app)
      .post(`/api/admin/conversations/${order.conversationId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Cookie', adminCookie)
      .send({ content: 'Admin coba kirim setelah 72 jam' })
    expect(expiredAdminSend.status).toBe(409)
    expect(expiredAdminSend.body.code).toBe('CHAT_LOCKED')
  })

  it('persists Tanya Admin inquiries via signed HttpOnly cookie + customerId with anti-IDOR GET /api/inquiries/mine and customer reply delivery', async () => {
    const freshPush = new MemoryWebPushAdapter()
    const freshHub = new EventHub()
    const inquiryApp = createApp(env, {
      prisma,
      eventHub: freshHub,
      webPushAdapter: freshPush,
      rateLimitOverrides: { generalLimit: 500, inquirySubmitLimit: 20, inquiryReadLimit: 60 },
    })

    // 1. Guest submits inquiry -> receives signed HttpOnly hp_inq cookie
    const guestPost = await request(inquiryApp)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .send({
        contact: '0812-guest-mine@test.id',
        packageContext: 'Paket Visit + Talent',
        message: 'Apakah bisa liputan di Balikpapan minggu depan?',
      })
    expect(guestPost.status).toBe(201)
    const guestInquiryId = guestPost.body.data.id as string
    const guestCookie = toCookieHeader(guestPost.headers['set-cookie'])
    expect(guestCookie).toContain('hp_inq=')

    // 2. Admin resolves guest inquiry
    const resolveGuest = await request(inquiryApp)
      .patch(`/api/admin/inquiries/${guestInquiryId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ adminReply: 'Halo Kak, bisa sekali! Tim Visit kami siap ke Balikpapan.' })
    expect(resolveGuest.status).toBe(200)

    // 3. Guest fetches GET /api/inquiries/mine with signed cookie -> sees inquiry + adminReply
    const guestMine = await request(inquiryApp)
      .get('/api/inquiries/mine')
      .set('Cookie', guestCookie)
    expect(guestMine.status).toBe(200)
    const guestItems = guestMine.body.data as Array<{ id: string; status: string; adminReply: string | null }>
    const foundGuest = guestItems.find((i) => i.id === guestInquiryId)
    expect(foundGuest).toBeDefined()
    expect(foundGuest?.status).toBe('RESOLVED')
    expect(foundGuest?.adminReply).toContain('Balikpapan')

    // 4. Anti-IDOR: Stranger without cookie or with tampered cookie sees ZERO inquiries
    const strangerMine = await request(inquiryApp).get('/api/inquiries/mine')
    expect(strangerMine.status).toBe(200)
    expect(strangerMine.body.data).toEqual([])

    const tamperedMine = await request(inquiryApp)
      .get('/api/inquiries/mine')
      .set('Cookie', `hp_inq=${Buffer.from(JSON.stringify([guestInquiryId])).toString('base64url')}.fakesignature`)
    expect(tamperedMine.status).toBe(200)
    expect(tamperedMine.body.data).toEqual([])

    // 5. Logged-in Customer A submits inquiry -> linked to customerId & receives push + GET /api/inquiries/mine even without hp_inq cookie
    const custSubRes = await request(inquiryApp)
      .post('/api/push/subscriptions')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        endpoint: 'https://fcm.googleapis.com/fcm/send/inquiry-cust-a-push',
        keys: { p256dh: 'BTestKeyValidLength0123456789', auth: 'AuthKey12345' },
      })
    expect(custSubRes.status).toBe(201)

    const custPost = await request(inquiryApp)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        contact: '0812-cust-a@test.id',
        message: 'Apakah All In 3 bisa dibagi dua minggu penayangannya?',
      })
    expect(custPost.status).toBe(201)
    expect(toCookieHeader(custPost.headers['set-cookie'])).not.toContain('hp_inq=')
    const custInquiryId = custPost.body.data.id as string

    freshPush.deliveries.length = 0
    const resolveCust = await request(inquiryApp)
      .patch(`/api/admin/inquiries/${custInquiryId}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ adminReply: 'Bisa Kak, jadwal bisa dibagi fleksibel sesuai kesepakatan.' })
    expect(resolveCust.status).toBe(200)

    // Customer A receives Web Push reply notification
    expect(
      freshPush.deliveries.some(
        (d) => d.target.endpoint === 'https://fcm.googleapis.com/fcm/send/inquiry-cust-a-push',
      ),
    ).toBe(true)

    // Customer A retrieves own inquiry across devices using only auth cookie (no hp_inq needed)
    const custAMine = await request(inquiryApp)
      .get('/api/inquiries/mine')
      .set('Cookie', customerACookie)
    expect(custAMine.status).toBe(200)
    expect(
      (custAMine.body.data as Array<{ id: string; adminReply: string | null }>).some(
        (i) => i.id === custInquiryId && i.adminReply?.includes('fleksibel'),
      ),
    ).toBe(true)

    // Anti-IDOR: Customer B must NOT see Customer A's or Guest's inquiry
    const custBMine = await request(inquiryApp)
      .get('/api/inquiries/mine')
      .set('Cookie', customerBCookie)
    expect(custBMine.status).toBe(200)
    expect(
      (custBMine.body.data as Array<{ id: string }>).some(
        (i) => i.id === custInquiryId || i.id === guestInquiryId,
      ),
    ).toBe(false)

    freshHub.closeAll()
  })

  it('supports threaded 2-way Tanya Admin Live Chat, auto-contact for logged-in customer, read receipts, Anti-IDOR, and Opsi B SSE typing', async () => {
    const freshPush = new MemoryWebPushAdapter()
    const freshHub = new EventHub()
    const liveApp = createApp(env, {
      prisma,
      eventHub: freshHub,
      webPushAdapter: freshPush,
      rateLimitOverrides: {
        generalLimit: 500,
        inquirySubmitLimit: 20,
        inquiryReadLimit: 60,
        inquiryMessageLimit: 30,
        typingLimit: 60,
      },
    })

    // Ensure clean inquiry state for Customer A so thread consolidation is deterministic
    await prisma.preTransactionInquiry.deleteMany({
      where: { customer: { email: CUSTOMER_A_EMAIL } },
    })

    // 1. Logged-in Customer A starts chat WITHOUT sending contact -> auto-filled from profile
    const firstMsg = await request(liveApp)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ message: 'Halo Admin, saya mau tanya paket Visit untuk bulan depan.' })
    expect(firstMsg.status).toBe(201)
    const threadId = firstMsg.body.data.id as string
    const threadConvId = firstMsg.body.data.conversationId as string
    expect(firstMsg.body.data.isRegisteredCustomer).toBe(true)
    expect(firstMsg.body.data.messages).toHaveLength(1)

    // 2. Follow-up message via POST /api/inquiries/:id/messages consolidates into SAME thread (2 messages, 1 thread)
    const secondMsg = await request(liveApp)
      .post(`/api/inquiries/${threadId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ content: 'Lokasinya di Samarinda kota, apakah sudah termasuk talent?' })
    expect(secondMsg.status).toBe(201)
    expect(secondMsg.body.data.inquiry.id).toBe(threadId)
    expect(secondMsg.body.data.inquiry.messages).toHaveLength(2)
    expect(secondMsg.body.data.inquiry.unreadByAdminCount).toBe(2)

    // 3. Anti-IDOR: Customer B cannot post or mark read on Customer A's thread -> 404
    const idorMsg = await request(liveApp)
      .post(`/api/inquiries/${threadId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({ content: 'Menyusup ke chat orang lain' })
    expect(idorMsg.status).toBe(404)

    const idorRead = await request(liveApp)
      .patch(`/api/inquiries/${threadId}/read`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({})
    expect(idorRead.status).toBe(404)

    // 4. Admin marks Customer A messages read (✓✓) & sends multi-turn reply
    const adminReadRes = await request(liveApp)
      .patch(`/api/admin/inquiries/${threadId}/read`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({})
    expect(adminReadRes.status).toBe(200)
    expect(adminReadRes.body.data.markedCount).toBe(2)

    const adminReplyRes = await request(liveApp)
      .post(`/api/admin/inquiries/${threadId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ content: 'Sudah termasuk talent & tim produksi Kak! Harga resmi Rp 2.500.000.' })
    expect(adminReplyRes.status).toBe(201)
    expect(adminReplyRes.body.data.inquiry.messages).toHaveLength(3)
    expect(adminReplyRes.body.data.inquiry.unreadByAdminCount).toBe(0)
    expect(adminReplyRes.body.data.inquiry.unreadByCustomerCount).toBe(1)

    // 5. Customer A marks Admin reply read -> readByCustomer becomes true
    const custReadRes = await request(liveApp)
      .patch(`/api/inquiries/${threadId}/read`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({})
    expect(custReadRes.status).toBe(200)
    expect(custReadRes.body.data.markedCount).toBe(1)

    // 6. Guest thread consolidation with signed hp_inq cookie (contact entered ONCE) + Opsi B typing denied 401
    const guestStart = await request(liveApp)
      .post('/api/inquiries')
      .set('Origin', TEST_ORIGIN)
      .send({ contact: '0812-guest-thread', message: 'Halo, saya tamu baru mau tanya All In 5 akun.' })
    expect(guestStart.status).toBe(201)
    const guestThreadId = guestStart.body.data.id as string
    const guestCookie = toCookieHeader(guestStart.headers['set-cookie'])

    const guestFollowUp = await request(liveApp)
      .post(`/api/inquiries/${guestThreadId}/messages`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', guestCookie)
      .send({ content: 'Bisa bayar DP 50% dulu?' })
    expect(guestFollowUp.status).toBe(201)
    expect(guestFollowUp.body.data.inquiry.messages).toHaveLength(2)

    const guestTypingDenied = await request(liveApp)
      .post(`/api/inquiries/${guestThreadId}/typing`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', guestCookie)
      .send({ isTyping: true })
    expect(guestTypingDenied.status).toBe(401)

    // 7. Opsi B live SSE typing delivery between authenticated Customer A and Admin (isolated from Customer B)
    const server = http.createServer(liveApp)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const address = server.address() as AddressInfo
    const baseUrl = `http://127.0.0.1:${address.port}`

    const streamA = await openSseStream(baseUrl, customerACookie)
    const streamB = await openSseStream(baseUrl, customerBCookie)
    const streamAdmin = await openSseStream(baseUrl, adminCookie)

    try {
      await Promise.all([
        streamA.waitForEvent('connected'),
        streamB.waitForEvent('connected'),
        streamAdmin.waitForEvent('connected'),
      ])

      const adminWaitTyping = streamAdmin.waitForEvent('chat.typing')
      await request(liveApp)
        .post(`/api/inquiries/${threadId}/typing`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', customerACookie)
        .send({ isTyping: true })
        .expect(200)

      const custTypingEv = await adminWaitTyping
      expect(custTypingEv.data).toMatchObject({
        channel: 'INQUIRY',
        inquiryId: threadId,
        senderRole: 'CUSTOMER',
        isTyping: true,
      })

      const custAWaitTyping = streamA.waitForEvent('chat.typing')
      await request(liveApp)
        .post(`/api/admin/conversations/${threadConvId}/typing`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', adminCookie)
        .send({ isTyping: true })
        .expect(200)

      const adminTypingEv = await custAWaitTyping
      expect(adminTypingEv.data).toMatchObject({
        channel: 'INQUIRY',
        inquiryId: threadId,
        senderRole: 'ADMIN',
        isTyping: true,
      })

      // Customer B must NEVER receive Customer A's typing events
      expect(streamB.events.filter((e) => e.event === 'chat.typing')).toHaveLength(0)

      // Customer B cannot emit typing for Customer A's inquiry -> 404
      await request(liveApp)
        .post(`/api/inquiries/${threadId}/typing`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', customerBCookie)
        .send({ isTyping: true })
        .expect(404)
    } finally {
      streamA.close()
      streamB.close()
      streamAdmin.close()
      freshHub.closeAll()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
