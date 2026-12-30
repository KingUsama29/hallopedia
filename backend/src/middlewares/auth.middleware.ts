import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Request, RequestHandler } from 'express'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'

export const ACCESS_COOKIE_NAME = 'hp_at'
export const REFRESH_COOKIE_NAME = 'hp_rt'
export const SESSION_HINT_COOKIE_NAME = 'hp_session'
export const INQUIRY_COOKIE_NAME = 'hp_inq'
export const JWT_AUDIENCE = 'hallopedia-web'

const MAX_SIGNED_INQUIRY_IDS = 10
const UUID_ARRAY_SCHEMA = z.array(z.string().uuid()).max(MAX_SIGNED_INQUIRY_IDS)

export type UserRole = 'CUSTOMER' | 'ADMIN'

export interface AuthUser {
  id: string
  role: UserRole
  tokenVersion: number
}

export const AccessTokenPayloadSchema = z.object({
  sub: z.string().uuid(),
  role: z.enum(['CUSTOMER', 'ADMIN']),
  tv: z.number().int().nonnegative(),
  typ: z.literal('access'),
})

export const noStoreResponse: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Pragma', 'no-cache')
  next()
}

export function signInquiryIdsCookie(ids: readonly string[], secret: string): string {
  const uniqueValid = Array.from(
    new Set(ids.filter((id) => z.string().uuid().safeParse(id).success)),
  ).slice(0, MAX_SIGNED_INQUIRY_IDS)
  const payload = Buffer.from(JSON.stringify(uniqueValid), 'utf8').toString('base64url')
  const sig = createHmac('sha256', `hp-inq:${secret}`).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyInquiryIdsCookie(raw: unknown, secret: string): string[] {
  if (typeof raw !== 'string') return []
  const dotIdx = raw.indexOf('.')
  if (dotIdx <= 0 || dotIdx !== raw.lastIndexOf('.')) return []
  const payload = raw.slice(0, dotIdx)
  const sig = raw.slice(dotIdx + 1)
  if (!payload || !sig) return []

  const expected = createHmac('sha256', `hp-inq:${secret}`).update(payload).digest('base64url')
  const actualBuf = Buffer.from(sig, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return []
  }

  try {
    const decoded: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    const parsed = UUID_ARRAY_SCHEMA.safeParse(decoded)
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

function extractAccessToken(req: Request): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined
  const cookieToken = cookies?.[ACCESS_COOKIE_NAME]
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return cookieToken.trim()
  }

  const authHeader = req.get('authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim()
    return bearer.length > 0 ? bearer : null
  }

  return null
}

function parseVerifiedAccessUser(
  token: string,
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'JWT_ISSUER'>,
): AuthUser | null {
  let decoded: unknown
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: JWT_AUDIENCE,
    })
  } catch {
    return null
  }

  const parsed = AccessTokenPayloadSchema.safeParse(decoded)
  if (!parsed.success) return null

  return {
    id: parsed.data.sub,
    role: parsed.data.role,
    tokenVersion: parsed.data.tv,
  }
}

export function createOptionalAuth(
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'JWT_ISSUER'>,
  verifyTokenVersion?: (user: AuthUser) => Promise<boolean>,
): RequestHandler {
  return (req, _res, next) => {
    const token = extractAccessToken(req)
    if (!token) {
      next()
      return
    }

    const authUser = parseVerifiedAccessUser(token, env)
    if (!authUser) {
      next()
      return
    }

    if (!verifyTokenVersion) {
      req.user = authUser
      next()
      return
    }

    void verifyTokenVersion(authUser)
      .then((isValid) => {
        if (isValid) {
          req.user = authUser
        }
        next()
      })
      .catch(() => {
        next()
      })
  }
}

export function createRequireAuth(
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'JWT_ISSUER'>,
  verifyTokenVersion?: (user: AuthUser) => Promise<boolean>,
): RequestHandler {
  return (req, _res, next) => {
    const token = extractAccessToken(req)
    if (!token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sesi login diperlukan untuk mengakses sumber daya ini.'))
      return
    }

    const authUser = parseVerifiedAccessUser(token, env)
    if (!authUser) {
      next(new AppError(401, 'INVALID_TOKEN', 'Token autentikasi tidak valid atau telah kedaluwarsa.'))
      return
    }

    if (!verifyTokenVersion) {
      req.user = authUser
      next()
      return
    }

    void verifyTokenVersion(authUser)
      .then((isValid) => {
        if (!isValid) {
          next(new AppError(401, 'SESSION_REVOKED', 'Sesi telah dicabut. Silakan masuk kembali.'))
          return
        }
        req.user = authUser
        next()
      })
      .catch(next)
  }
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.'))
      return
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin untuk mengakses sumber daya ini.'))
      return
    }

    next()
  }
}

