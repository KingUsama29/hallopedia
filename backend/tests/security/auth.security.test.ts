import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { loadEnv, type AppEnv } from '../../src/config/env.js'
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  SESSION_HINT_COOKIE_NAME,
} from '../../src/middlewares/auth.middleware.js'

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public'

const parsedTestDbName = new URL(TEST_DB_URL).pathname.replace(/^\//, '')
if (!parsedTestDbName.endsWith('_test')) {
  throw new Error(`Safety guard: auth tests must target a *_test DB (got "${parsedTestDbName}").`)
}

const TEST_ORIGIN = 'http://localhost:3000'
const TEST_ACCESS_SECRET = 'auth-test-access-secret-minimum-32-chars-alpha-01'
const TEST_REFRESH_SECRET = 'auth-test-refresh-secret-minimum-32-chars-beta-02'

function buildAuthTestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DB_URL,
    FRONTEND_ORIGIN: TEST_ORIGIN,
    JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
    JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
    JWT_ISSUER: 'hallopedia-api',
    MIDTRANS_SERVER_KEY: 'test-midtrans-server-key-sandbox',
    MIDTRANS_CLIENT_KEY: 'test-midtrans-client-key-sandbox',
    MIDTRANS_IS_PRODUCTION: 'false',
    ORDER_PAYMENT_EXPIRY_HOURS: '12',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: './storage',
  })
}

function extractCookies(setCookieHeader: string | string[] | undefined): string[] {
  if (!setCookieHeader) return []
  return Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader]
}

function toCookieHeader(setCookieHeader: string | string[] | undefined): string {
  return extractCookies(setCookieHeader)
    .map((entry) => entry.split(';')[0] ?? '')
    .filter(Boolean)
    .join('; ')
}

describe('Stage 2 — Auth JWT Cookies, RBAC, Lockout & Security', () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DB_URL } },
  })
  const env = buildAuthTestEnv()

  beforeAll(async () => {
    await prisma.$connect()
  })

  beforeEach(async () => {
    await prisma.profile.deleteMany({
      where: {
        email: { endsWith: '@auth-stage2.test' },
      },
    })
  })

  afterAll(async () => {
    await prisma.profile.deleteMany({
      where: {
        email: { endsWith: '@auth-stage2.test' },
      },
    })
    await prisma.$disconnect()
  })

  function makeApp(overrides?: {
    authLimit?: number
    registerLimit?: number
    adminLoginLimit?: number
    refreshLimit?: number
    logoutLimit?: number
    updateProfileLimit?: number
    changePasswordLimit?: number
  }) {
    return createApp(env, {
      prisma,
      rateLimitOverrides: {
        generalLimit: 500,
        authLimit: overrides?.authLimit ?? 100,
        registerLimit: overrides?.registerLimit ?? 100,
        adminLoginLimit: overrides?.adminLoginLimit ?? 100,
        refreshLimit: overrides?.refreshLimit ?? 100,
        logoutLimit: overrides?.logoutLimit ?? 100,
        updateProfileLimit: overrides?.updateProfileLimit ?? 100,
        changePasswordLimit: overrides?.changePasswordLimit ?? 100,
      },
    })
  }

  it('registers CUSTOMER with httpOnly cookies, rejects role escalation (400), duplicate email (409), and >72-byte password', async () => {
    const app = makeApp()
    const email = 'raka@auth-stage2.test'

    // Reject mass assignment of role='ADMIN' via .strict()
    const escalation = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Hacker',
        email: 'hacker@auth-stage2.test',
        whatsappNumber: '081234567890',
        brandName: 'Evil',
        password: 'StrongPassword123',
        role: 'ADMIN',
      })
    expect(escalation.status).toBe(400)
    expect(escalation.body.code).toBe('VALIDATION_ERROR')

    // Reject password > 72 UTF-8 bytes
    const overBcrypt = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Raka Pratama',
        email,
        whatsappNumber: '081255008899',
        brandName: 'Borneo Rasa',
        password: `Aa1${'z'.repeat(70)}`,
      })
    expect(overBcrypt.status).toBe(400)

    // Happy path registration
    const created = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Raka Pratama',
        email,
        whatsappNumber: '0812-5500-8899',
        brandName: 'Borneo Rasa',
        password: 'ValidPassword123',
      })
    expect(created.status).toBe(201)
    expect(created.body.success).toBe(true)
    expect(created.body.data.role).toBe('CUSTOMER')
    expect(created.body.data.whatsappNumber).toBe('081255008899')
    expect(created.body.data.passwordHash).toBeUndefined()
    expect(created.body.data.tokenVersion).toBeUndefined()

    const cookies = extractCookies(created.headers['set-cookie'])
    const accessCookie = cookies.find((c) => c.startsWith(`${ACCESS_COOKIE_NAME}=`))
    const refreshCookie = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`))
    const hintCookie = cookies.find((c) => c.startsWith(`${SESSION_HINT_COOKIE_NAME}=`))
    expect(accessCookie).toContain('HttpOnly')
    expect(accessCookie).toContain('SameSite=Lax')
    expect(refreshCookie).toContain('HttpOnly')
    expect(refreshCookie).toContain('Path=/api/auth')
    expect(hintCookie).toContain(`${SESSION_HINT_COOKIE_NAME}=1`)
    expect(hintCookie).toContain('SameSite=Lax')
    expect(hintCookie).not.toContain('HttpOnly')
    expect(created.headers['cache-control']).toBe('no-store')
    expect(created.headers['pragma']).toBe('no-cache')

    // Duplicate email rejected with 409
    const duplicate = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Raka Duplikat',
        email: 'RAKA@auth-stage2.test',
        whatsappNumber: '081255008899',
        brandName: 'Borneo Rasa',
        password: 'ValidPassword123',
      })
    expect(duplicate.status).toBe(409)
    expect(duplicate.body.code).toBe('EMAIL_ALREADY_REGISTERED')
  })

  it('supports GET /api/auth/me, PATCH /api/auth/me allowlist, refresh rotation, and allDevices token_version revocation', async () => {
    const app = makeApp()
    const reg = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Sinta Dewi',
        email: 'sinta@auth-stage2.test',
        whatsappNumber: '081234567891',
        brandName: 'Kopi Tepian',
        password: 'SafePassword2026',
      })
    expect(reg.status).toBe(201)
    const initialCookies = toCookieHeader(reg.headers['set-cookie'])

    // GET /api/auth/me returns sanitized profile
    const me = await request(app).get('/api/auth/me').set('Cookie', initialCookies)
    expect(me.status).toBe(200)
    expect(me.body.data.email).toBe('sinta@auth-stage2.test')
    expect(me.body.data.passwordHash).toBeUndefined()
    expect(me.headers['cache-control']).toBe('no-store')
    expect(me.headers['pragma']).toBe('no-cache')

    // PATCH /api/auth/me rejects forbidden field `role`
    const patchTamper = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', initialCookies)
      .send({ brandName: 'Kopi Baru', role: 'ADMIN' })
    expect(patchTamper.status).toBe(400)

    // PATCH /api/auth/me updates allowed fields only
    const patchOk = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', initialCookies)
      .send({ brandName: 'Kopi Mahakam Baru' })
    expect(patchOk.status).toBe(200)
    expect(patchOk.body.data.brandName).toBe('Kopi Mahakam Baru')

    // Refresh issues new cookies
    const refreshed = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', initialCookies)
    expect(refreshed.status).toBe(200)
    expect(refreshed.body.data.email).toBe('sinta@auth-stage2.test')
    const refreshedCookies = toCookieHeader(refreshed.headers['set-cookie'])
    expect(refreshedCookies).toContain(`${ACCESS_COOKIE_NAME}=`)

    // Logout with allDevices=true increments tokenVersion and immediately revokes previous access & refresh cookies
    const loggedOut = await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', refreshedCookies)
      .send({ allDevices: true })
    expect(loggedOut.status).toBe(200)

    const meAfterRevoke = await request(app).get('/api/auth/me').set('Cookie', refreshedCookies)
    expect(meAfterRevoke.status).toBe(401)
    expect(meAfterRevoke.body.code).toBe('SESSION_REVOKED')

    const refreshAfterRevoke = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', refreshedCookies)
    expect(refreshAfterRevoke.status).toBe(401)

    // Re-login then logout when ONLY refresh cookie remains (expired access token scenario)
    const relogin = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'sinta@auth-stage2.test', password: 'SafePassword2026' })
    expect(relogin.status).toBe(200)
    const onlyRefreshCookie = extractCookies(relogin.headers['set-cookie'])
      .find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`))
      ?.split(';')[0]
    expect(onlyRefreshCookie).toBeTruthy()

    const expiredAccessLogout = await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', `${ACCESS_COOKIE_NAME}=expired.invalid.token; ${onlyRefreshCookie}`)
      .send({ allDevices: true })
    expect(expiredAccessLogout.status).toBe(200)
    const clearedCookies = extractCookies(expiredAccessLogout.headers['set-cookie']).join('\n')
    expect(clearedCookies).toContain(`${REFRESH_COOKIE_NAME}=;`)
    expect(clearedCookies).toContain(`${SESSION_HINT_COOKIE_NAME}=;`)

    const refreshAfterExpiredLogout = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', onlyRefreshCookie ?? '')
    expect(refreshAfterExpiredLogout.status).toBe(401)
  })

  it('isolates Customer vs Admin login endpoints, enforces RBAC on /api/admin/*, and blocks JWT alg:none', async () => {
    const app = makeApp()
    const adminHash = await bcrypt.hash('AdminSuperStrong123', 12)
    const admin = await prisma.profile.create({
      data: {
        email: 'ops-admin@auth-stage2.test',
        passwordHash: adminHash,
        fullName: 'Admin Operasional',
        whatsappNumber: '081100001111',
        brandName: 'PT Hallopedia',
        role: 'ADMIN',
      },
    })

    const custReg = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Pelanggan Biasa',
        email: 'customer@auth-stage2.test',
        whatsappNumber: '081234567892',
        brandName: 'Warung Samarinda',
        password: 'CustomerPassword123',
      })
    expect(custReg.status).toBe(201)
    const customerCookies = toCookieHeader(custReg.headers['set-cookie'])

    // Customer trying admin login gets generic 401
    const custAsAdmin = await request(app)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'customer@auth-stage2.test', password: 'CustomerPassword123' })
    expect(custAsAdmin.status).toBe(401)
    expect(custAsAdmin.body.code).toBe('INVALID_CREDENTIALS')

    // Admin trying customer login gets generic 401
    const adminAsCust = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'ops-admin@auth-stage2.test', password: 'AdminSuperStrong123' })
    expect(adminAsCust.status).toBe(401)
    expect(adminAsCust.body.code).toBe('INVALID_CREDENTIALS')

    // Customer calling protected /api/admin/session gets 403 FORBIDDEN
    const customerAdminProbe = await request(app)
      .get('/api/admin/session')
      .set('Cookie', customerCookies)
    expect(customerAdminProbe.status).toBe(403)
    expect(customerAdminProbe.body.code).toBe('FORBIDDEN')

    // Unsigned JWT alg:none rejected with 401
    const forgedNone = [
      Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
      Buffer.from(
        JSON.stringify({ sub: admin.id, role: 'ADMIN', tv: 0, typ: 'access', iss: env.JWT_ISSUER }),
      ).toString('base64url'),
      '',
    ].join('.')
    const forgedRes = await request(app)
      .get('/api/admin/session')
      .set('Authorization', `Bearer ${forgedNone}`)
    expect(forgedRes.status).toBe(401)

    // Wrong signature secret rejected with 401
    const wrongSig = jwt.sign(
      { sub: admin.id, role: 'ADMIN', tv: 0, typ: 'access' },
      'wrong-secret-at-least-32-chars-00000000000000',
      { algorithm: 'HS256', issuer: env.JWT_ISSUER, expiresIn: '15m' },
    )
    const wrongSigRes = await request(app)
      .get('/api/admin/session')
      .set('Authorization', `Bearer ${wrongSig}`)
    expect(wrongSigRes.status).toBe(401)

    // Real Admin login succeeds and accesses /api/admin/session
    const adminLogin = await request(app)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'ops-admin@auth-stage2.test', password: 'AdminSuperStrong123' })
    expect(adminLogin.status).toBe(200)
    expect(adminLogin.body.data.role).toBe('ADMIN')
    expect(adminLogin.body.data.passwordHash).toBeUndefined()

    const adminCookies = toCookieHeader(adminLogin.headers['set-cookie'])
    const adminSession = await request(app)
      .get('/api/admin/session')
      .set('Cookie', adminCookies)
    expect(adminSession.status).toBe(200)
    expect(adminSession.body.data.email).toBe('ops-admin@auth-stage2.test')
    expect(adminSession.headers['cache-control']).toBe('no-store')
    expect(adminSession.headers['pragma']).toBe('no-cache')

    // M2: Default Admin logout ({}) always increments token_version and immediately revokes hp_at & hp_rt
    const adminLogout = await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookies)
      .send({})
    expect(adminLogout.status).toBe(200)

    const adminReplaySession = await request(app)
      .get('/api/admin/session')
      .set('Cookie', adminCookies)
    expect(adminReplaySession.status).toBe(401)
    expect(adminReplaySession.body.code).toBe('SESSION_REVOKED')

    const adminReplayRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookies)
    expect(adminReplayRefresh.status).toBe(401)
    expect(adminReplayRefresh.body.code).toBe('SESSION_REVOKED')

    // M5: Replaying revoked Session-1 cookies to /logout must NOT revoke a newer Session-2 (anti-Session DoS)
    const adminRelogin = await request(app)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'ops-admin@auth-stage2.test', password: 'AdminSuperStrong123' })
    expect(adminRelogin.status).toBe(200)
    const adminCookiesSession2 = toCookieHeader(adminRelogin.headers['set-cookie'])

    const revokedLogoutReplay = await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookies)
      .send({ allDevices: true })
    expect(revokedLogoutReplay.status).toBe(200)

    const session2StillValid = await request(app)
      .get('/api/admin/session')
      .set('Cookie', adminCookiesSession2)
    expect(session2StillValid.status).toBe(200)
    expect(session2StillValid.body.data.email).toBe('ops-admin@auth-stage2.test')
  })

  it('enforces 5-strike sequential lockout (423) and brute-force IP rate limiting (429)', async () => {
    const appLockout = makeApp({ authLimit: 50 })
    await request(appLockout)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Target Lockout',
        email: 'lockout@auth-stage2.test',
        whatsappNumber: '081234567893',
        brandName: 'Lockout Brand',
        password: 'CorrectPassword99',
      })

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const bad = await request(appLockout)
        .post('/api/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: 'lockout@auth-stage2.test', password: 'WrongPassword00' })
      expect(bad.status).toBe(401)
    }

    // 5th failed attempt triggers lockout
    const fifth = await request(appLockout)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'lockout@auth-stage2.test', password: 'WrongPassword00' })
    expect(fifth.status).toBe(423)
    expect(fifth.body.code).toBe('ACCOUNT_LOCKED')

    // Even correct password is rejected while locked
    const lockedGood = await request(appLockout)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'lockout@auth-stage2.test', password: 'CorrectPassword99' })
    expect(lockedGood.status).toBe(423)

    // IP brute-force rate limit returns 429
    const appRateLimited = makeApp({ adminLoginLimit: 2 })
    await request(appRateLimited)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'nope@auth-stage2.test', password: 'WrongPassword00' })
    await request(appRateLimited)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'nope@auth-stage2.test', password: 'WrongPassword00' })
    const third = await request(appRateLimited)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'nope@auth-stage2.test', password: 'WrongPassword00' })
    expect(third.status).toBe(429)
    expect(third.body.code).toBe('RATE_LIMIT_EXCEEDED')
  }, 15_000)

  it('enforces atomic concurrent lockout (M1), CSRF guards on auth mutations (L2), and logout rate limit (L1)', async () => {
    // M1: Concurrent failed logins atomically increment failedLoginCount and lock account
    const appConcurrent = makeApp({ authLimit: 50 })
    await request(appConcurrent)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Target Concurrent',
        email: 'concurrent@auth-stage2.test',
        whatsappNumber: '081234567894',
        brandName: 'Concurrent Brand',
        password: 'CorrectPassword99',
      })

    const parallelResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(appConcurrent)
          .post('/api/auth/login')
          .set('Origin', TEST_ORIGIN)
          .send({ email: 'concurrent@auth-stage2.test', password: 'WrongPassword00' }),
      ),
    )
    expect(parallelResults.some((r) => r.status === 423)).toBe(true)

    const afterConcurrentGood = await request(appConcurrent)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'concurrent@auth-stage2.test', password: 'CorrectPassword99' })
    expect(afterConcurrentGood.status).toBe(423)
    expect(afterConcurrentGood.body.code).toBe('ACCOUNT_LOCKED')

    // L2: Cross-origin CSRF & missing header blocked on /api/auth/refresh and /api/auth/logout
    const csrfReg = await request(appConcurrent)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'CSRF Guard User',
        email: 'csrf@auth-stage2.test',
        whatsappNumber: '081234567895',
        brandName: 'CSRF Brand',
        password: 'CorrectPassword99',
      })
    const csrfCookies = toCookieHeader(csrfReg.headers['set-cookie'])

    const evilRefresh = await request(appConcurrent)
      .post('/api/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', csrfCookies)
    expect(evilRefresh.status).toBe(403)
    expect(evilRefresh.body.code).toBe('CSRF_ORIGIN_REJECTED')

    const evilLogout = await request(appConcurrent)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example')
      .set('Cookie', csrfCookies)
      .send({ allDevices: true })
    expect(evilLogout.status).toBe(403)
    expect(evilLogout.body.code).toBe('CSRF_ORIGIN_REJECTED')

    const noHeaderLogout = await request(appConcurrent)
      .post('/api/auth/logout')
      .set('Cookie', csrfCookies)
      .send({ allDevices: true })
    expect(noHeaderLogout.status).toBe(403)
    expect(noHeaderLogout.body.code).toBe('CSRF_HEADER_REQUIRED')

    // L1 & L4: Dedicated independent rate limit on POST /api/auth/logout (separate from /refresh)
    const appLogoutRateLimited = makeApp({ logoutLimit: 2, refreshLimit: 10 })
    await request(appLogoutRateLimited).post('/api/auth/logout').set('Origin', TEST_ORIGIN).send({})
    await request(appLogoutRateLimited).post('/api/auth/logout').set('Origin', TEST_ORIGIN).send({})
    const thirdLogout = await request(appLogoutRateLimited)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .send({})
    expect(thirdLogout.status).toBe(429)
    expect(thirdLogout.body.code).toBe('RATE_LIMIT_EXCEEDED')

    const refreshStillNotLimited = await request(appLogoutRateLimited)
      .post('/api/auth/refresh')
      .set('Origin', TEST_ORIGIN)
    expect(refreshStillNotLimited.status).toBe(401)
    expect(refreshStillNotLimited.body.code).toBe('MISSING_REFRESH_TOKEN')
  }, 15_000)

  it('supports Customer & Admin profile updates and secure password change with cross-device token_version revocation', async () => {
    const app = makeApp({ changePasswordLimit: 4 })

    // 1. Setup Customer with two active device sessions (Device 1 & Device 2)
    const reg = await request(app)
      .post('/api/auth/register')
      .set('Origin', TEST_ORIGIN)
      .send({
        fullName: 'Nadia Putri',
        email: 'nadia-profile@auth-stage2.test',
        whatsappNumber: '081234560001',
        brandName: 'Nadia Studio',
        password: 'OldPassword2026!',
      })
    expect(reg.status).toBe(201)
    const device1Cookies = toCookieHeader(reg.headers['set-cookie'])

    const login2 = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'nadia-profile@auth-stage2.test', password: 'OldPassword2026!' })
    expect(login2.status).toBe(200)
    const device2Cookies = toCookieHeader(login2.headers['set-cookie'])

    // Rejects empty payload, forbidden email/role fields, and invalid WA format on PATCH /api/auth/me
    const emptyPatch = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({})
    expect(emptyPatch.status).toBe(400)
    expect(emptyPatch.body.code).toBe('VALIDATION_ERROR')

    const forbiddenEmail = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({ email: 'hijack@auth-stage2.test' })
    expect(forbiddenEmail.status).toBe(400)

    const badWa = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({ whatsappNumber: '12345' })
    expect(badWa.status).toBe(400)

    // Updates all 3 allowed fields cleanly
    const patchCust = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({
        fullName: 'Nadia Putri Mahakam',
        whatsappNumber: '0812-9999-8888',
        brandName: 'Studio Kreatif Kaltim',
      })
    expect(patchCust.status).toBe(200)
    expect(patchCust.body.data).toMatchObject({
      fullName: 'Nadia Putri Mahakam',
      whatsappNumber: '081299998888',
      brandName: 'Studio Kreatif Kaltim',
      role: 'CUSTOMER',
    })
    expect(patchCust.body.data.passwordHash).toBeUndefined()

    // 2. Password change guards: unauthenticated 401, CSRF 403, same password 400, >72 bytes 400, wrong current 422
    const unauthPwd = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .send({ currentPassword: 'OldPassword2026!', newPassword: 'NewPassword2026!' })
    expect(unauthPwd.status).toBe(401)

    const csrfPwd = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', 'https://evil.example')
      .set('Cookie', device2Cookies)
      .send({ currentPassword: 'OldPassword2026!', newPassword: 'NewPassword2026!' })
    expect(csrfPwd.status).toBe(403)
    expect(csrfPwd.body.code).toBe('CSRF_ORIGIN_REJECTED')

    const samePwd = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({ currentPassword: 'OldPassword2026!', newPassword: 'OldPassword2026!' })
    expect(samePwd.status).toBe(400)

    const over72Pwd = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({ currentPassword: 'OldPassword2026!', newPassword: `Aa1${'x'.repeat(70)}` })
    expect(over72Pwd.status).toBe(400)

    const wrongCurrent = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({ currentPassword: 'WrongCurrent999!', newPassword: 'NewPassword2026!' })
    expect(wrongCurrent.status).toBe(422)
    expect(wrongCurrent.body.code).toBe('INVALID_CURRENT_PASSWORD')

    // 3. Valid password change rotates cookies, revokes Device 1, and clears stale cross-device push_subscriptions (M1-04F)
    const custId = reg.body.data.id as string
    await prisma.pushSubscription.create({
      data: {
        userId: custId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/stale-device1-pwd-test',
        p256dhKey: 'BStaleDevice1Key0123456789012345',
        authKey: 'StaleAuthKey1234',
      },
    })

    const changed = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', device2Cookies)
      .send({ currentPassword: 'OldPassword2026!', newPassword: 'NewPassword2026!' })
    expect(changed.status).toBe(200)
    expect(changed.headers['cache-control']).toBe('no-store')
    expect(changed.body.data.passwordHash).toBeUndefined()
    const rotatedDevice2Cookies = toCookieHeader(changed.headers['set-cookie'])
    expect(rotatedDevice2Cookies).toContain(`${ACCESS_COOKIE_NAME}=`)

    const remainingCustPush = await prisma.pushSubscription.count({ where: { userId: custId } })
    expect(remainingCustPush).toBe(0)

    // Device 1 is revoked immediately (401 SESSION_REVOKED)
    const dev1Probe = await request(app).get('/api/auth/me').set('Cookie', device1Cookies)
    expect(dev1Probe.status).toBe(401)
    expect(dev1Probe.body.code).toBe('SESSION_REVOKED')

    // Rotated Device 2 stays authenticated seamlessly
    const dev2Probe = await request(app).get('/api/auth/me').set('Cookie', rotatedDevice2Cookies)
    expect(dev2Probe.status).toBe(200)
    expect(dev2Probe.body.data.fullName).toBe('Nadia Putri Mahakam')

    // Old password rejected, new password accepted
    const oldLogin = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'nadia-profile@auth-stage2.test', password: 'OldPassword2026!' })
    expect(oldLogin.status).toBe(401)

    const newLogin = await request(app)
      .post('/api/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'nadia-profile@auth-stage2.test', password: 'NewPassword2026!' })
    expect(newLogin.status).toBe(200)

    // 4. Admin can also update profile & change password cleanly with session rotation
    const adminHash = await bcrypt.hash('AdminOldPass2026!', 12)
    await prisma.profile.create({
      data: {
        email: 'admin-profile@auth-stage2.test',
        passwordHash: adminHash,
        fullName: 'Admin Awal',
        whatsappNumber: '081100002222',
        brandName: 'PT Hallopedia',
        role: 'ADMIN',
      },
    })
    const adminLogin = await request(app)
      .post('/api/admin/auth/login')
      .set('Origin', TEST_ORIGIN)
      .send({ email: 'admin-profile@auth-stage2.test', password: 'AdminOldPass2026!' })
    expect(adminLogin.status).toBe(200)
    const adminCookies = toCookieHeader(adminLogin.headers['set-cookie'])

    const adminPatch = await request(app)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookies)
      .send({ fullName: 'Admin Keuangan Hallopedia', whatsappNumber: '081122334455' })
    expect(adminPatch.status).toBe(200)
    expect(adminPatch.body.data).toMatchObject({
      fullName: 'Admin Keuangan Hallopedia',
      whatsappNumber: '081122334455',
      role: 'ADMIN',
    })

    const adminPwd = await request(app)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminCookies)
      .send({ currentPassword: 'AdminOldPass2026!', newPassword: 'AdminNewPass2026!' })
    expect(adminPwd.status).toBe(200)
    const adminRotatedCookies = toCookieHeader(adminPwd.headers['set-cookie'])

    const oldAdminSession = await request(app).get('/api/admin/session').set('Cookie', adminCookies)
    expect(oldAdminSession.status).toBe(401)

    const newAdminSession = await request(app)
      .get('/api/admin/session')
      .set('Cookie', adminRotatedCookies)
    expect(newAdminSession.status).toBe(200)
    expect(newAdminSession.body.data.fullName).toBe('Admin Keuangan Hallopedia')

    // 5. Dedicated updateProfile & changePassword rate limits return 429 after limit exceeded
    const limitedApp = makeApp({ updateProfileLimit: 2, changePasswordLimit: 2 })
    await request(limitedApp)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ fullName: 'Admin Limit 1' })
      .expect(200)
    await request(limitedApp)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ fullName: 'Admin Limit 2' })
      .expect(200)
    const thirdProfile = await request(limitedApp)
      .patch('/api/auth/me')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ fullName: 'Admin Limit 3' })
    expect(thirdProfile.status).toBe(429)
    expect(thirdProfile.body.code).toBe('RATE_LIMIT_EXCEEDED')

    await request(limitedApp)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ currentPassword: 'Wrong1!', newPassword: 'ValidNewPass99!' })
    await request(limitedApp)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ currentPassword: 'Wrong2!', newPassword: 'ValidNewPass99!' })
    const thirdPwd = await request(limitedApp)
      .patch('/api/auth/me/password')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ currentPassword: 'Wrong3!', newPassword: 'ValidNewPass99!' })
    expect(thirdPwd.status).toBe(429)
    expect(thirdPwd.body.code).toBe('RATE_LIMIT_EXCEEDED')

    // 6. All-device logout also clears persisted push_subscriptions atomically (M1-04F)
    const adminRow = await prisma.profile.findUniqueOrThrow({
      where: { email: 'admin-profile@auth-stage2.test' },
      select: { id: true },
    })
    await prisma.pushSubscription.create({
      data: {
        userId: adminRow.id,
        endpoint: 'https://fcm.googleapis.com/fcm/send/admin-logout-all-test',
        p256dhKey: 'BAdminLogoutKey0123456789012345',
        authKey: 'AdminLogoutAuth1',
      },
    })
    await request(app)
      .post('/api/auth/logout')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', adminRotatedCookies)
      .send({ allDevices: true })
      .expect(200)
    const remainingAdminPush = await prisma.pushSubscription.count({ where: { userId: adminRow.id } })
    expect(remainingAdminPush).toBe(0)
  }, 20_000)
})

