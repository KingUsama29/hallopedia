import jwt from 'jsonwebtoken'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp } from '../../src/app.js'
import { loadEnv, type AppEnv } from '../../src/config/env.js'
import { sendSuccess } from '../../src/domain/errors.js'
import {
  ACCESS_COOKIE_NAME,
  createRequireAuth,
  JWT_AUDIENCE,
  requireRole,
} from '../../src/middlewares/auth.middleware.js'
import { validate } from '../../src/middlewares/validate.middleware.js'

const TEST_ACCESS_SECRET = 'test-access-secret-minimum-32-chars-alpha-001'
const TEST_REFRESH_SECRET = 'test-refresh-secret-minimum-32-chars-beta-002'

function buildTestEnv(overrides?: Partial<Record<string, string>>): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '4000',
    TRUST_PROXY: 'false',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://hallopedia:test@localhost:5433/hallopedia_test?schema=public',
    FRONTEND_ORIGIN: 'http://localhost:3000',
    JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
    JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
    JWT_ISSUER: 'hallopedia-api',
    MIDTRANS_SERVER_KEY: 'test-midtrans-server-key-sandbox',
    MIDTRANS_CLIENT_KEY: 'test-midtrans-client-key-sandbox',
    MIDTRANS_IS_PRODUCTION: 'false',
    ORDER_PAYMENT_EXPIRY_HOURS: '12',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: './storage',
    ...overrides,
  })
}

function buildTestApp(rateLimitGeneral = 100) {
  const env = buildTestEnv()
  const requireAuth = createRequireAuth(env)

  return {
    env,
    app: createApp(env, {
      rateLimitOverrides: { generalLimit: rateLimitGeneral },
      mountExtraApiRoutes: (router) => {
        router.post(
          '/test/validated/:id',
          validate({
            params: z.object({ id: z.string().uuid() }),
            body: z.object({ name: z.string().min(2) }).strict(),
          }),
          (req, res) => {
            sendSuccess(res, 200, 'Validated', { id: req.params.id, body: req.body })
          },
        )

        router.get('/test/protected', requireAuth, (req, res) => {
          sendSuccess(res, 200, 'Authenticated', { user: req.user })
        })

        router.get('/test/admin-only', requireAuth, requireRole('ADMIN'), (req, res) => {
          sendSuccess(res, 200, 'Admin granted', { user: req.user })
        })

        router.get('/test/crash', () => {
          throw new Error('Sensitive SQL detail: SELECT * FROM profiles WHERE password_hash = $1')
        })
      },
    }),
  }
}

describe('Stage 0 Foundation Security & Contracts', () => {
  it('fails fast when required env secrets are missing, short, or identical', () => {
    expect(() => loadEnv({ NODE_ENV: 'test' })).toThrow(/Invalid backend environment/)

    expect(() =>
      buildTestEnv({
        JWT_ACCESS_SECRET: 'too-short-secret',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/)

    expect(() =>
      buildTestEnv({
        JWT_REFRESH_SECRET: TEST_ACCESS_SECRET,
      }),
    ).toThrow(/JWT_REFRESH_SECRET/)

    expect(() =>
      buildTestEnv({
        STORAGE_DRIVER: 'b2',
      }),
    ).toThrow(/B2_ENDPOINT/)

    const validB2Env = buildTestEnv({
      STORAGE_DRIVER: 'b2',
      B2_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com',
      B2_REGION: 'us-west-004',
      B2_BUCKET: 'hallopedia-materials-private',
      B2_KEY_ID: 'test-b2-key-id',
      B2_APP_KEY: 'test-b2-app-key',
    })
    expect(validB2Env.STORAGE_DRIVER).toBe('b2')
    expect(validB2Env.B2_BUCKET).toBe('hallopedia-materials-private')
  })

  it('serves GET /api/health with standard envelope, helmet headers, and zero x-powered-by or env leaks', async () => {
    const { app } = buildTestApp()
    const res = await request(app).get('/api/health')

    expect(res.status).toBe(200)
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-request-id']).toBeTruthy()
    expect(res.body.success).toBe(true)
    expect(res.body.data.status).toBe('ok')
    expect(res.body.data.env).toBeUndefined()
    expect(res.body.data.version).toBeUndefined()
  })

  it('enforces strict CORS origin allowlist with credentials', async () => {
    const { app } = buildTestApp()

    const allowed = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:3000')
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000')
    expect(allowed.headers['access-control-allow-credentials']).toBe('true')

    const blocked = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example')
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('blocks cross-site CSRF Origin on state-changing routes while exempting Midtrans webhook', async () => {
    const { app } = buildTestApp()
    const validId = '550e8400-e29b-41d4-a716-446655440000'

    const evilPost = await request(app)
      .post(`/api/test/validated/${validId}`)
      .set('Origin', 'https://attacker.example')
      .send({ name: 'Hallopedia' })
    expect(evilPost.status).toBe(403)
    expect(evilPost.body.code).toBe('CSRF_ORIGIN_REJECTED')

    const cookieWithoutOriginOrHeader = await request(app)
      .post(`/api/test/validated/${validId}`)
      .set('Cookie', `${ACCESS_COOKIE_NAME}=dummy-cookie-value`)
      .send({ name: 'Hallopedia' })
    expect(cookieWithoutOriginOrHeader.status).toBe(403)
    expect(cookieWithoutOriginOrHeader.body.code).toBe('CSRF_HEADER_REQUIRED')

    const webhookPost = await request(app)
      .post('/api/payments/midtrans/notifications')
      .set('Origin', 'https://api.sandbox.midtrans.com')
      .send({
        order_id: 'HLP-TEST-1',
        status_code: '200',
        gross_amount: '500000.00',
        transaction_status: 'settlement',
      })
    // Exempt from CSRF Origin guard (never 403 CSRF_ORIGIN_REJECTED) and reaches cryptographic signature check (401)
    expect(webhookPost.status).toBe(401)
    expect(webhookPost.body.code).toBe('INVALID_SIGNATURE')
  })

  it('rejects unknown fields (.strict), invalid UUIDs, malformed JSON, and oversized payloads (>1MB)', async () => {
    const { app } = buildTestApp()
    const validId = '550e8400-e29b-41d4-a716-446655440000'

    const unknownField = await request(app)
      .post(`/api/test/validated/${validId}`)
      .set('Origin', 'http://localhost:3000')
      .send({ name: 'Valid', totalAmount: 1 })
    expect(unknownField.status).toBe(400)
    expect(unknownField.body.code).toBe('VALIDATION_ERROR')

    const badUuid = await request(app)
      .post('/api/test/validated/not-a-uuid')
      .set('Origin', 'http://localhost:3000')
      .send({ name: 'Valid' })
    expect(badUuid.status).toBe(400)
    expect(badUuid.body.code).toBe('VALIDATION_ERROR')

    const malformedJson = await request(app)
      .post(`/api/test/validated/${validId}`)
      .set('Origin', 'http://localhost:3000')
      .set('Content-Type', 'application/json')
      .send('{"name": ')
    expect(malformedJson.status).toBe(400)
    expect(malformedJson.body.code).toBe('INVALID_JSON')

    const huge = await request(app)
      .post(`/api/test/validated/${validId}`)
      .set('Origin', 'http://localhost:3000')
      .send({ name: 'a'.repeat(1_200_000) })
    expect(huge.status).toBe(413)
    expect(huge.body.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('masks internal errors (500) and unknown routes (404) without leaking stack traces or SQL', async () => {
    const { app } = buildTestApp()

    const missing = await request(app).get('/api/does-not-exist')
    expect(missing.status).toBe(404)
    expect(missing.body.code).toBe('ROUTE_NOT_FOUND')

    const crashed = await request(app).get('/api/test/crash')
    expect(crashed.status).toBe(500)
    expect(crashed.body.code).toBe('INTERNAL_SERVER_ERROR')
    const serialized = JSON.stringify(crashed.body)
    expect(serialized).not.toContain('SELECT')
    expect(serialized).not.toContain('password_hash')
    expect(serialized).not.toContain('foundation.security.test')
  })

  it('enforces JWT HS256 requireAuth and RBAC requireRole(ADMIN)', async () => {
    const { app, env } = buildTestApp()
    const customerId = '11111111-1111-4111-8111-111111111111'
    const adminId = '22222222-2222-4222-8222-222222222222'

    const unauth = await request(app).get('/api/test/protected')
    expect(unauth.status).toBe(401)

    const unsignedToken = [
      Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
      Buffer.from(
        JSON.stringify({ sub: adminId, role: 'ADMIN', tv: 0, typ: 'access', iss: env.JWT_ISSUER }),
      ).toString('base64url'),
      '',
    ].join('.')
    const algNoneRes = await request(app)
      .get('/api/test/admin-only')
      .set('Authorization', `Bearer ${unsignedToken}`)
    expect(algNoneRes.status).toBe(401)

    const customerToken = jwt.sign(
      { sub: customerId, role: 'CUSTOMER', tv: 0, typ: 'access' },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', issuer: env.JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: '15m' },
    )
    const customerOk = await request(app)
      .get('/api/test/protected')
      .set('Cookie', `${ACCESS_COOKIE_NAME}=${customerToken}`)
    expect(customerOk.status).toBe(200)
    expect(customerOk.body.data.user.id).toBe(customerId)

    const customerEscalation = await request(app)
      .get('/api/test/admin-only')
      .set('Cookie', `${ACCESS_COOKIE_NAME}=${customerToken}`)
    expect(customerEscalation.status).toBe(403)
    expect(customerEscalation.body.code).toBe('FORBIDDEN')

    const adminToken = jwt.sign(
      { sub: adminId, role: 'ADMIN', tv: 0, typ: 'access' },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', issuer: env.JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: '15m' },
    )
    const adminOk = await request(app)
      .get('/api/test/admin-only')
      .set('Cookie', `${ACCESS_COOKIE_NAME}=${adminToken}`)
    expect(adminOk.status).toBe(200)
    expect(adminOk.body.data.user.role).toBe('ADMIN')
  })

  it('enforces API rate limiting with standard 429 JSON error envelope', async () => {
    const { app } = buildTestApp(2)

    const first = await request(app).get('/api/health')
    const second = await request(app).get('/api/health')
    const third = await request(app).get('/api/health')

    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(third.status).toBe(429)
    expect(third.body.success).toBe(false)
    expect(third.body.code).toBe('RATE_LIMIT_EXCEEDED')
  })

  it('sets strict Helmet API CSP (default-src none, frame-ancestors none) and no-referrer policy', async () => {
    const { app } = buildTestApp()

    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    const csp = res.headers['content-security-policy']
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).toContain("form-action 'none'")
    expect(csp).not.toContain('unsafe-inline')
    expect(csp).not.toContain('script-src')
    expect(res.headers['referrer-policy']).toBe('no-referrer')
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site')
  })
})

