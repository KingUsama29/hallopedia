import { Prisma, PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedCatalog } from '../../prisma/seed.js'
import {
  buildContentDisposition,
  LocalDiskStorageAdapter,
  MemoryStorageAdapter,
} from '../../src/adapters/storage.adapter.js'
import { createApp } from '../../src/app.js'
import { loadEnv, type AppEnv } from '../../src/config/env.js'
import { detectAllowedFileMagic } from '../../src/domain/file-magic.js'
import { attachServerScheduleConflicts } from '../../src/services/schedule.service.js'

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

const parsedTestDbName = new URL(TEST_DB_URL).pathname.replace(/^\//, '')
if (!parsedTestDbName.endsWith('_test')) {
  throw new Error(
    `Safety guard: post-transaction integration tests must target a *_test DB (got "${parsedTestDbName}").`,
  )
}

const TEST_ORIGIN = 'http://localhost:3000'
const CUSTOMER_A_EMAIL = 'posttx-customer-a@stage6.test'
const CUSTOMER_B_EMAIL = 'posttx-customer-b@stage6.test'
const ADMIN_EMAIL = 'posttx-admin@stage6.test'
const TEST_PASSWORD = 'StrongPostTxPass2026'

// Minimal valid binary buffers matching strict magic byte headers
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
])
const VALID_PDF_BYTES = Buffer.from('%PDF-1.7\n%Hallopedia test fixture\n', 'utf8')
const FAKE_EXE_AS_PNG = Buffer.from('MZ\x90\x00\x03\x00\x00\x00This program cannot be run in DOS', 'binary')
const FAKE_SVG_AS_PNG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8')

function buildStage6TestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DB_URL,
    FRONTEND_ORIGIN: TEST_ORIGIN,
    JWT_ACCESS_SECRET: 'posttx-test-access-secret-minimum-32-chars-001',
    JWT_REFRESH_SECRET: 'posttx-test-refresh-secret-minimum-32-chars-002',
    JWT_ISSUER: 'hallopedia-api',
    MIDTRANS_SERVER_KEY: 'test-midtrans-server-key-stage6-fixture-012345',
    MIDTRANS_CLIENT_KEY: 'test-midtrans-client-key-stage6-fixture-012345',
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

function getFutureDateIso(daysAhead = 7): string {
  const future = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(future)
}

describe('Stage 6 — Post-Transaction Brief, Materials Storage, WITA Schedules, Publication & SQL Analytics', () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } })
  const env = buildStage6TestEnv()
  const memoryStorage = new MemoryStorageAdapter()
  const app = createApp(env, {
    prisma,
    storageAdapter: memoryStorage,
    rateLimitOverrides: {
      generalLimit: 500,
      authLimit: 100,
      adminLoginLimit: 100,
      createOrderLimit: 100,
      materialUploadLimit: 100,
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
    if (testUserIds.length === 0) return
    const orders = await prisma.order.findMany({
      where: { customerId: { in: testUserIds } },
      select: { id: true },
    })
    const orderIds = orders.map((o) => o.id)
    if (orderIds.length === 0) return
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

  async function createOrderForTest(
    cookie: string,
    opts: {
      kind: 'DIRECT' | 'VISIT'
      scheme?: 'FULL' | 'DP' | 'INVOICE'
      markPaid?: boolean
      brandName?: string
    },
  ) {
    const hsId = accountIdBySlug.get('hallosamarinda')!
    const visitPkgId = packageIdBySku.get('HLP-VS-01')!
    const scheme = opts.scheme ?? 'FULL'

    const res = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookie)
      .send({
        brandName: opts.brandName ?? 'Brand Uji Stage 6',
        contactWhatsapp: '081266660001',
        items:
          opts.kind === 'VISIT'
            ? [{ itemKind: 'VISIT_PACKAGE', packageId: visitPkgId }]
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
            ? { scheme: 'INVOICE', companyName: 'PT Kaltim Digital', poNumber: 'PO-601' }
            : { scheme },
        schedulePreference:
          opts.kind === 'VISIT'
            ? {
                serviceType: 'VISIT_PRODUCTION',
                preferredDate: getFutureDateIso(8),
                preferredTimeWita: '10:00',
                meetingLocation: 'Jl. Antasari No. 12, Samarinda',
              }
            : {
                serviceType: 'DIRECT_POST',
                preferredDate: getFutureDateIso(8),
                preferredTimeWita: '19:00',
              },
      })
    expect(res.status).toBe(201)
    const created = res.body.data as { id: string; orderCode: string; paymentSummary: { totalIdr: number } }

    if (opts.markPaid) {
      const total = new Prisma.Decimal(created.paymentSummary.totalIdr)
      if (scheme === 'DP') {
        const half = new Prisma.Decimal(Math.round(created.paymentSummary.totalIdr / 2))
        await prisma.order.update({
          where: { id: created.id },
          data: {
            status: 'DP_PAID',
            paidAmount: half,
            remainingAmount: total.minus(half),
            paymentExpiresAt: null,
          },
        })
      } else {
        await prisma.order.update({
          where: { id: created.id },
          data: {
            status: 'PAID',
            paidAmount: total,
            remainingAmount: new Prisma.Decimal(0),
            paymentExpiresAt: null,
          },
        })
      }
    }

    return created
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
          fullName: 'Pelanggan A Stage 6',
          whatsappNumber: '081266660001',
          brandName: 'Brand A Stage 6',
          role: 'CUSTOMER',
        },
      }),
      prisma.profile.create({
        data: {
          email: CUSTOMER_B_EMAIL,
          passwordHash,
          fullName: 'Pelanggan B Stage 6',
          whatsappNumber: '081266660002',
          brandName: 'Brand B Stage 6',
          role: 'CUSTOMER',
        },
      }),
      prisma.profile.create({
        data: {
          email: ADMIN_EMAIL,
          passwordHash,
          fullName: 'Admin Stage 6',
          whatsappNumber: '081266660003',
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
    memoryStorage.objects.clear()
    await cleanupOrdersForTestUsers()
  })

  afterAll(async () => {
    await cleanupOrdersForTestUsers()
    await prisma.profile.deleteMany({
      where: { email: { in: [CUSTOMER_A_EMAIL, CUSTOMER_B_EMAIL, ADMIN_EMAIL] } },
    })
    await prisma.$disconnect()
  })

  it('enforces Brief discriminatedUnion, payment gate (409), Anti-IDOR (404), and SCHEDULED revision parity', async () => {
    const unpaidOrder = await createOrderForTest(customerACookie, { kind: 'DIRECT', markPaid: false })
    const paidDirect = await createOrderForTest(customerACookie, { kind: 'DIRECT', markPaid: true })
    const paidVisit = await createOrderForTest(customerACookie, { kind: 'VISIT', markPaid: true })

    // 1. Brief before payment blocked with 409 BRIEF_PAYMENT_REQUIRED
    const unpaidRes = await request(app)
      .put(`/api/orders/${unpaidOrder.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        serviceType: 'DIRECT_POST',
        caption: 'Promo pembukaan cabang baru di Samarinda pekan ini!',
        preferredPublishDate: getFutureDateIso(9),
        preferredPublishTimeWita: '19:00',
      })
    expect(unpaidRes.status).toBe(409)
    expect(unpaidRes.body.code).toBe('BRIEF_PAYMENT_REQUIRED')

    // 2. ServiceType mismatch blocked with 422
    const mismatchRes = await request(app)
      .put(`/api/orders/${paidDirect.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        serviceType: 'VISIT_PRODUCTION',
        locationAddress: 'Jl. Antasari No. 12 Samarinda',
        picName: 'Budi',
        picPhone: '081266660099',
        preferredVisitDate: getFutureDateIso(9),
        preferredVisitTimeWita: '10:00',
      })
    expect(mismatchRes.status).toBe(422)
    expect(mismatchRes.body.code).toBe('SERVICE_TYPE_MISMATCH')

    // 3. Cross-user IDOR blocked with 404
    const idorRes = await request(app)
      .put(`/api/orders/${paidDirect.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerBCookie)
      .send({
        serviceType: 'DIRECT_POST',
        caption: 'Percobaan injeksi brief milik pengguna lain',
      })
    expect(idorRes.status).toBe(404)

    // 4. Valid DIRECT_POST brief -> BRIEF_SUBMITTED + planned schedule slot created
    const targetDate = getFutureDateIso(9)
    const directRes = await request(app)
      .put(`/api/orders/${paidDirect.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        serviceType: 'DIRECT_POST',
        caption: 'Grand Opening Kopi Mahakam Diskon 30% di Samarinda!',
        mentionHandles: '@hallosamarinda',
        ctaLink: 'https://wa.me/6281266660001',
        preferredPublishDate: targetDate,
        preferredPublishTimeWita: '19:00',
        notes: 'Slide pertama foto menu utama',
      })
    expect(directRes.status).toBe(200)
    expect(directRes.body.data.status).toBe('BRIEF_SUBMITTED')
    expect(directRes.body.data.schedules).toHaveLength(1)
    expect(directRes.body.data.schedules[0].status).toBe('PLANNED')

    // 5. Admin confirms schedule -> SCHEDULED; customer edits caption ONLY -> stays SCHEDULED; changes time -> BRIEF_SUBMITTED
    const scheduledRes = await request(app)
      .patch(`/api/admin/orders/${paidDirect.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ date: targetDate, timeWita: '19:00' })
    expect(scheduledRes.status).toBe(200)
    expect(scheduledRes.body.data.status).toBe('SCHEDULED')

    const captionOnlyEdit = await request(app)
      .put(`/api/orders/${paidDirect.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        serviceType: 'DIRECT_POST',
        caption: 'Revisi teks caption saja tanpa mengubah jadwal WITA!',
        mentionHandles: '@hallosamarinda',
        ctaLink: 'https://wa.me/628126660001',
        preferredPublishDate: targetDate,
        preferredPublishTimeWita: '19:00',
        notes: 'Update caption',
      })
    expect(captionOnlyEdit.status).toBe(200)
    expect(captionOnlyEdit.body.data.status).toBe('SCHEDULED')
    expect(captionOnlyEdit.body.data.schedules[0].status).toBe('CONFIRMED')

    const timeChangedEdit = await request(app)
      .put(`/api/orders/${paidDirect.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        serviceType: 'DIRECT_POST',
        caption: 'Revisi jam tayang menjadi 20:00 WITA',
        preferredPublishDate: targetDate,
        preferredPublishTimeWita: '20:00',
      })
    expect(timeChangedEdit.status).toBe(200)
    expect(timeChangedEdit.body.data.status).toBe('BRIEF_SUBMITTED')
    expect(timeChangedEdit.body.data.schedules[0].status).toBe('PLANNED')

    // 6. Valid VISIT_PRODUCTION brief -> 5 planned slots
    const visitRes = await request(app)
      .put(`/api/orders/${paidVisit.id}/brief`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        serviceType: 'VISIT_PRODUCTION',
        locationAddress: 'Outlet Borneo Rasa, Jl. Antasari No. 12, Samarinda',
        meetingMapsUrl: 'https://maps.google.com/?q=Samarinda',
        picName: 'Raka Pratama',
        picPhone: '081266660099',
        preferredVisitDate: getFutureDateIso(10),
        preferredVisitTimeWita: '11:00',
        keyHighlights: 'Fokus menu signature dan suasana interior',
      })
    expect(visitRes.status).toBe(200)
    expect(visitRes.body.data.status).toBe('BRIEF_SUBMITTED')
    expect(visitRes.body.data.schedules).toHaveLength(5)
  })

  it('validates Google Drive allowlist, rejects spoofed .exe/.svg magic bytes (415), enforces UUID keys, IDOR, and delete lock', async () => {
    const paidOrder = await createOrderForTest(customerACookie, { kind: 'DIRECT', markPaid: true })

    // 1. Reject javascript: and non-Drive hosts (400)
    const jsUrl = await request(app)
      .post(`/api/orders/${paidOrder.id}/materials`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ label: 'XSS', url: 'javascript:alert(1)' })
    expect(jsUrl.status).toBe(400)

    const evilHost = await request(app)
      .post(`/api/orders/${paidOrder.id}/materials`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ label: 'Evil', url: 'https://evil.example.com/payload.zip' })
    expect(evilHost.status).toBe(400)

    // 2. Valid Google Drive link (201)
    const driveRes = await request(app)
      .post(`/api/orders/${paidOrder.id}/materials`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        label: 'Folder Foto Produk HD',
        url: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr',
      })
    expect(driveRes.status).toBe(201)
    expect(driveRes.body.data.materials).toHaveLength(1)

    // 3. Reject spoofed .exe and <svg> renamed to .png (415 UNSUPPORTED_MEDIA_TYPE) — ZERO bytes written to storage
    const exeRes = await request(app)
      .post(`/api/orders/${paidOrder.id}/materials`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .attach('files', FAKE_EXE_AS_PNG, { filename: 'trojan.png', contentType: 'image/png' })
    expect(exeRes.status).toBe(415)
    expect(exeRes.body.code).toBe('UNSUPPORTED_MEDIA_TYPE')
    expect(memoryStorage.objects.size).toBe(0)

    const svgRes = await request(app)
      .post(`/api/orders/${paidOrder.id}/materials`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .attach('files', FAKE_SVG_AS_PNG, { filename: 'xss.png', contentType: 'image/png' })
    expect(svgRes.status).toBe(415)
    expect(memoryStorage.objects.size).toBe(0)

    // 4. Upload real PNG + PDF with traversal-like filename -> stored under safe UUID key, never leaks storagePath
    const uploadRes = await request(app)
      .post(`/api/orders/${paidOrder.id}/materials`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .attach('files', VALID_PNG_BYTES, { filename: '../../Screenshot (1).png', contentType: 'image/png' })
      .attach('files', VALID_PDF_BYTES, { filename: 'brief-resmi (final).pdf', contentType: 'application/pdf' })
    expect(uploadRes.status).toBe(201)
    expect(uploadRes.body.data.materials).toHaveLength(2)
    expect(memoryStorage.objects.size).toBe(2)

    const storedKeys = Array.from(memoryStorage.objects.keys())
    for (const key of storedKeys) {
      expect(key).toMatch(new RegExp(`^orders/${paidOrder.id}/[0-9a-f-]{36}\\.(png|pdf)$`))
      expect(key).not.toContain('Screenshot')
    }

    const pngMaterial = uploadRes.body.data.materials.find(
      (m: { mimeType?: string }) => m.mimeType === 'image/png',
    ) as { id: string; urlOrFileName: string; storagePath?: string }
    const pdfMaterial = uploadRes.body.data.materials.find(
      (m: { mimeType?: string }) => m.mimeType === 'application/pdf',
    ) as { id: string; urlOrFileName: string }
    expect(pngMaterial).toBeDefined()
    expect(pdfMaterial).toBeDefined()
    expect(pngMaterial.storagePath).toBeUndefined()
    expect(pngMaterial.urlOrFileName).not.toContain('..')

    // 5. Cross-user IDOR on material access & delete -> 404
    const idorUrl = await request(app)
      .get(`/api/orders/${paidOrder.id}/materials/${pngMaterial.id}/url`)
      .set('Cookie', customerBCookie)
    expect(idorUrl.status).toBe(404)

    // 6a. Owner requests inline preview for verified PNG -> disposition='inline' + RFC 5987 %28/%29
    const ownerInlineDesc = await request(app)
      .get(`/api/orders/${paidOrder.id}/materials/${pngMaterial.id}/url?disposition=inline`)
      .set('Cookie', customerACookie)
    expect(ownerInlineDesc.status).toBe(200)
    expect(ownerInlineDesc.body.data.disposition).toBe('inline')
    expect(ownerInlineDesc.body.data.url).toContain('?download=1&disposition=inline')

    const ownerInlineStream = await request(app)
      .get(`/api/orders/${paidOrder.id}/materials/${pngMaterial.id}/url?download=1&disposition=inline`)
      .set('Cookie', customerACookie)
    expect(ownerInlineStream.status).toBe(200)
    expect(ownerInlineStream.headers['content-type']).toContain('image/png')
    expect(ownerInlineStream.headers['content-disposition']).toContain('inline;')
    expect(ownerInlineStream.headers['content-disposition']).toContain("filename*=UTF-8''Screenshot%20%281%29.png")
    expect(ownerInlineStream.headers['x-content-type-options']).toBe('nosniff')
    expect(Buffer.compare(ownerInlineStream.body as Buffer, VALID_PNG_BYTES)).toBe(0)

    // 6b. PDF MUST ALWAYS force attachment even when client asks for disposition=inline (anti-active-PDF XSS)
    const pdfInlineAttempt = await request(app)
      .get(`/api/orders/${paidOrder.id}/materials/${pdfMaterial.id}/url?disposition=inline`)
      .set('Cookie', customerACookie)
    expect(pdfInlineAttempt.status).toBe(200)
    expect(pdfInlineAttempt.body.data.disposition).toBe('attachment')

    const pdfInlineStream = await request(app)
      .get(`/api/orders/${paidOrder.id}/materials/${pdfMaterial.id}/url?download=1&disposition=inline`)
      .set('Cookie', customerACookie)
    expect(pdfInlineStream.status).toBe(200)
    expect(pdfInlineStream.headers['content-disposition']).toContain('attachment;')
    expect(pdfInlineStream.headers['content-disposition']).toContain('brief-resmi%20%28final%29.pdf')

    // 6c. Admin can access attachment download stream with nosniff + RFC 5987 headers
    const adminDownload = await request(app)
      .get(`/api/orders/${paidOrder.id}/materials/${pngMaterial.id}/url?download=1`)
      .set('Cookie', adminCookie)
    expect(adminDownload.status).toBe(200)
    expect(adminDownload.headers['content-type']).toContain('image/png')
    expect(adminDownload.headers['content-disposition']).toContain('attachment;')
    expect(adminDownload.headers['x-content-type-options']).toBe('nosniff')
    expect(Buffer.compare(adminDownload.body as Buffer, VALID_PNG_BYTES)).toBe(0)

    // 7. Owner deletes PNG before SCHEDULED -> 200 and blob removed from storage
    const delRes = await request(app)
      .delete(`/api/orders/${paidOrder.id}/materials/${pngMaterial.id}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
    expect(delRes.status).toBe(200)
    expect(memoryStorage.objects.size).toBe(1)

    // 8. Lock deletion once SCHEDULED -> 409 MATERIAL_DELETE_LOCKED
    await prisma.order.update({ where: { id: paidOrder.id }, data: { status: 'SCHEDULED' } })
    const lockedDel = await request(app)
      .delete(`/api/orders/${paidOrder.id}/materials/${pdfMaterial.id}`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
    expect(lockedDel.status).toBe(409)
    expect(lockedDel.body.code).toBe('MATERIAL_DELETE_LOCKED')

    // 9. Unit safety checks: RFC 5987 Content-Disposition, path traversal & magic detector
    const rfc5987Header = buildContentDisposition("Foto's! (Final) *2026*; — Kopi.png", 'inline')
    expect(rfc5987Header).toBe(
      `inline; filename="Foto's! (Final) *2026*_ _ Kopi.png"; filename*=UTF-8''Foto%27s%21%20%28Final%29%20%2A2026%2A%3B%20%E2%80%94%20Kopi.png`,
    )
    const localDisk = new LocalDiskStorageAdapter('./storage')
    await expect(
      localDisk.uploadObject({ key: '../escape.png', body: VALID_PNG_BYTES, contentType: 'image/png' }),
    ).rejects.toThrow(/Kunci penyimpanan/)
    expect(detectAllowedFileMagic(FAKE_EXE_AS_PNG)).toBeNull()
    expect(detectAllowedFileMagic(VALID_PNG_BYTES)?.mimeType).toBe('image/png')
    expect(detectAllowedFileMagic(VALID_PDF_BYTES)?.mimeType).toBe('application/pdf')
  })

  it('enforces server-side WITA conflict detection (409 + force override), IG publish permalink, Admin cancel, and SQL analytics', async () => {
    const direct1 = await createOrderForTest(customerACookie, { kind: 'DIRECT', scheme: 'FULL', markPaid: true, brandName: 'Alpha Brand' })
    const direct2 = await createOrderForTest(customerACookie, { kind: 'DIRECT', scheme: 'DP', markPaid: true, brandName: 'Beta Brand' })
    const unpaidCancelTarget = await createOrderForTest(customerACookie, { kind: 'DIRECT', scheme: 'FULL', markPaid: false, brandName: 'Gamma Cancel' })
    const clashDate = getFutureDateIso(12)

    // 1. CUSTOMER blocked from Admin schedule/publish/cancel/analytics (403)
    const custAdminSchedule = await request(app)
      .patch(`/api/admin/orders/${direct1.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({ date: clashDate, timeWita: '19:00' })
    expect(custAdminSchedule.status).toBe(403)

    const custAnalytics = await request(app)
      .get('/api/admin/analytics')
      .set('Cookie', customerACookie)
    expect(custAnalytics.status).toBe(403)

    // 2. Confirm schedule on unpaid order blocked with 409
    const unpaidSchedule = await request(app)
      .patch(`/api/admin/orders/${unpaidCancelTarget.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ date: clashDate, timeWita: '19:00' })
    expect(unpaidSchedule.status).toBe(409)

    // 3. Confirm direct1 at clashDate 19:00 WITA -> 200 SCHEDULED
    const okSch1 = await request(app)
      .patch(`/api/admin/orders/${direct1.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ date: clashDate, timeWita: '19:00' })
    expect(okSch1.status).toBe(200)
    expect(okSch1.body.data.status).toBe('SCHEDULED')

    // 4. Confirm direct2 on same @hallosamarinda + clashDate + 19:00 WITA -> 409 SCHEDULE_CONFLICT
    const clashRes = await request(app)
      .patch(`/api/admin/orders/${direct2.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ date: clashDate, timeWita: '19:00' })
    expect(clashRes.status).toBe(409)
    expect(clashRes.body.code).toBe('SCHEDULE_CONFLICT')
    expect(clashRes.body.errors[0].field).toBe('ACCOUNT_SLOT_CLASH')

    // 5. Force override requires forceReason >= 5 chars (400 if omitted)
    const forceNoReason = await request(app)
      .patch(`/api/admin/orders/${direct2.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ date: clashDate, timeWita: '19:00', force: true })
    expect(forceNoReason.status).toBe(400)

    const forceOk = await request(app)
      .patch(`/api/admin/orders/${direct2.id}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        date: clashDate,
        timeWita: '19:00',
        force: true,
        forceReason: 'Disetujui dua slot berbeda pada jam prime time',
      })
    expect(forceOk.status).toBe(200)

    // 6. GET /api/admin/schedules reports conflictCount >= 2 for the forced overlapping pair
    const schedulesRes = await request(app)
      .get('/api/admin/schedules')
      .set('Cookie', adminCookie)
    expect(schedulesRes.status).toBe(200)
    expect(schedulesRes.body.data.kpis.conflictCount).toBeGreaterThanOrEqual(2)

    // 7. Publish direct1: non-Instagram URL rejected (400), valid IG permalink -> PUBLISHED
    const badIg = await request(app)
      .patch(`/api/admin/orders/${direct1.id}/publication`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ instagramUrl: 'https://evil.example.com/reel/Hallopedia123' })
    expect(badIg.status).toBe(400)

    const pubOk = await request(app)
      .patch(`/api/admin/orders/${direct1.id}/publication`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ instagramUrl: 'https://www.instagram.com/reel/HallopediaStage6Ok/' })
    expect(pubOk.status).toBe(200)
    expect(pubOk.body.data.status).toBe('PUBLISHED')
    expect(pubOk.body.data.schedules[0].publishedPermalink).toBe(
      'https://www.instagram.com/reel/HallopediaStage6Ok/',
    )

    // 8. Admin cancellation: short reason rejected (400), paid order rejected (409), unpaid order -> CANCELLED (200)
    const shortCancel = await request(app)
      .post(`/api/admin/orders/${unpaidCancelTarget.id}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ reason: 'batal' })
    expect(shortCancel.status).toBe(400)

    const cancelPaidBlocked = await request(app)
      .post(`/api/admin/orders/${direct2.id}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ reason: 'Alasan cukup panjang tetapi sudah bayar DP' })
    expect(cancelPaidBlocked.status).toBe(409)

    const cancelOk = await request(app)
      .post(`/api/admin/orders/${unpaidCancelTarget.id}/cancellation`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ reason: 'Pelanggan meminta pembatalan pesanan via WhatsApp resmi.' })
    expect(cancelOk.status).toBe(200)
    expect(cancelOk.body.data.status).toBe('CANCELLED')

    // 9. Admin orders search/scheme filter & SQL analytics endpoint
    const searchRes = await request(app)
      .get('/api/admin/orders?scheme=DP&q=Beta')
      .set('Cookie', adminCookie)
    expect(searchRes.status).toBe(200)
    expect(searchRes.body.data.some((o: { id: string }) => o.id === direct2.id)).toBe(true)

    const analyticsRes = await request(app)
      .get('/api/admin/analytics?range=ALL')
      .set('Cookie', adminCookie)
    expect(analyticsRes.status).toBe(200)
    expect(analyticsRes.body.data.publishedCount).toBeGreaterThanOrEqual(1)
    expect(analyticsRes.body.data.cancelledCount).toBeGreaterThanOrEqual(1)
    expect(analyticsRes.body.data.confirmedRevenueIdr).toBeGreaterThanOrEqual(750_000)
    expect(analyticsRes.body.data.revenueByFormat).toHaveLength(3)

    // 10. Pure conflict parity helper unit check (ignores PUBLISHED)
    const conflictCheck = attachServerScheduleConflicts([
      {
        id: '1',
        orderId: 'o1',
        orderCode: 'HLP-1',
        brandName: 'A',
        customerName: 'A',
        customerWhatsapp: '0812',
        serviceType: 'VISIT_PRODUCTION',
        status: 'CONFIRMED',
        dateIso: clashDate,
        timeWita: '10:00',
        accountHandles: ['@hallosamarinda'],
        contentFormats: ['VISIT_BUNDLE'],
        meetingLocation: 'SMD',
        meetingMapsUrl: null,
        publishedPermalink: null,
        hasUnsettledDp: false,
        remainingIdr: 0,
        totalIdr: 2_500_000,
        conflicts: [],
      },
      {
        id: '2',
        orderId: 'o2',
        orderCode: 'HLP-2',
        brandName: 'B',
        customerName: 'B',
        customerWhatsapp: '0812',
        serviceType: 'VISIT_PRODUCTION',
        status: 'PUBLISHED',
        dateIso: clashDate,
        timeWita: '10:00',
        accountHandles: ['@hallosamarinda'],
        contentFormats: ['VISIT_BUNDLE'],
        meetingLocation: 'SMD',
        meetingMapsUrl: null,
        publishedPermalink: 'https://www.instagram.com/reel/abc/',
        hasUnsettledDp: false,
        remainingIdr: 0,
        totalIdr: 2_500_000,
        conflicts: [],
      },
    ])
    expect(conflictCheck[0]?.conflicts).toHaveLength(0)

    // Inverted date range on /api/admin/schedules (from > to) must be rejected with 400 (DR-6-02)
    const badRange = await request(app)
      .get('/api/admin/schedules?from=2027-06-20&to=2027-06-01')
      .set('Cookie', adminCookie)
    expect(badRange.status).toBe(400)
    expect(badRange.body.code).toBe('VALIDATION_ERROR')
  })

  it('supports per-account Instagram permalinks (slotPermalinks) for multi-account SEPARATE orders and blocks cross-order scheduleId IDOR', async () => {
    const accounts = await prisma.mediaAccount.findMany({
      where: { slug: { in: ['hallosamarinda', 'busamsamarinda'] } },
      select: { id: true, slug: true, handle: true },
    })
    const smd = accounts.find((a) => a.slug === 'hallosamarinda')!
    const busam = accounts.find((a) => a.slug === 'busamsamarinda')!

    const createRes = await request(app)
      .post('/api/orders')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', customerACookie)
      .send({
        brandName: 'Multi Slot Brand',
        contactWhatsapp: '081234567890',
        paymentScheme: { scheme: 'FULL' },
        schedulePreference: {
          serviceType: 'DIRECT_POST',
          preferredDate: getFutureDateIso(18),
          preferredTimeWita: '16:00',
        },
        items: [
          {
            itemKind: 'A_LA_CARTE',
            contentFormat: 'FEED_REELS',
            publicationStyle: 'SEPARATE',
            accountIds: [smd.id, busam.id],
          },
        ],
      })
    expect(createRes.status).toBe(201)
    const multiOrderId = createRes.body.data.id as string

    await prisma.order.update({
      where: { id: multiOrderId },
      data: { status: 'PAID', paidAmount: 1_000_000, remainingAmount: 0 },
    })

    const schRes = await request(app)
      .patch(`/api/admin/orders/${multiOrderId}/schedules`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({ date: getFutureDateIso(18), timeWita: '16:00' })
    expect(schRes.status).toBe(200)
    const slots = schRes.body.data.schedules as Array<{ id: string; accountHandle: string }>
    expect(slots).toHaveLength(2)

    // 1. Incomplete slotPermalinks (only 1 of 2 without fallback) -> 422
    const incompleteRes = await request(app)
      .patch(`/api/admin/orders/${multiOrderId}/publication`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        slotPermalinks: [
          { scheduleId: slots[0]!.id, instagramUrl: 'https://www.instagram.com/reel/HallopediaSmd1/' },
        ],
      })
    expect(incompleteRes.status).toBe(422)
    expect(incompleteRes.body.code).toBe('INCOMPLETE_SLOT_PERMALINKS')

    // 2. Forged/foreign scheduleId not belonging to this order -> 422 INVALID_SCHEDULE_SLOT
    const foreignSlotRes = await request(app)
      .patch(`/api/admin/orders/${multiOrderId}/publication`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        slotPermalinks: [
          { scheduleId: '00000000-0000-4000-8000-000000000099', instagramUrl: 'https://www.instagram.com/reel/HallopediaFake/' },
          { scheduleId: slots[1]!.id, instagramUrl: 'https://www.instagram.com/reel/HallopediaBusam/' },
        ],
      })
    expect(foreignSlotRes.status).toBe(422)
    expect(foreignSlotRes.body.code).toBe('INVALID_SCHEDULE_SLOT')

    // 3. Valid distinct permalink per account -> 200 PUBLISHED with unique links persisted per slot
    const pubPerSlotRes = await request(app)
      .patch(`/api/admin/orders/${multiOrderId}/publication`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookie)
      .send({
        slotPermalinks: [
          { scheduleId: slots[0]!.id, instagramUrl: 'https://www.instagram.com/reel/HallopediaAkunSatu/' },
          { scheduleId: slots[1]!.id, instagramUrl: 'https://www.instagram.com/reel/HallopediaAkunDua/' },
        ],
      })
    expect(pubPerSlotRes.status).toBe(200)
    expect(pubPerSlotRes.body.data.status).toBe('PUBLISHED')
    const publishedSlots = pubPerSlotRes.body.data.schedules as Array<{
      id: string
      publishedPermalink: string
    }>
    expect(publishedSlots.find((s) => s.id === slots[0]!.id)?.publishedPermalink).toBe(
      'https://www.instagram.com/reel/HallopediaAkunSatu/',
    )
    expect(publishedSlots.find((s) => s.id === slots[1]!.id)?.publishedPermalink).toBe(
      'https://www.instagram.com/reel/HallopediaAkunDua/',
    )
  })
})
