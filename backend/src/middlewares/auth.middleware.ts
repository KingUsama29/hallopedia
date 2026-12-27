import type { Request, RequestHandler } from 'express'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'

export const ACCESS_COOKIE_NAME = 'hp_at'
export const REFRESH_COOKIE_NAME = 'hp_rt'
export const SESSION_HINT_COOKIE_NAME = 'hp_session'
export const JWT_AUDIENCE = 'hallopedia-web'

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

    let decoded: unknown
    try {
      decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        algorithms: ['HS256'],
        issuer: env.JWT_ISSUER,
        audience: JWT_AUDIENCE,
      })
    } catch {
      next(new AppError(401, 'INVALID_TOKEN', 'Token autentikasi tidak valid atau telah kedaluwarsa.'))
      return
    }

    const parsed = AccessTokenPayloadSchema.safeParse(decoded)
    if (!parsed.success) {
      next(new AppError(401, 'INVALID_TOKEN', 'Muatan token autentikasi tidak valid.'))
      return
    }

    const authUser: AuthUser = {
      id: parsed.data.sub,
      role: parsed.data.role,
      tokenVersion: parsed.data.tv,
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

