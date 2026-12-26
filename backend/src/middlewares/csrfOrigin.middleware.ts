import type { RequestHandler } from 'express'
import { AppError } from '../domain/errors.js'
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from './auth.middleware.js'

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const SAFE_FETCH_SITES = new Set(['same-origin', 'same-site', 'none'])
const WEBHOOK_EXEMPT_PATHS = new Set(['/api/payments/midtrans/notifications'])

function parseOrigin(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).origin
  } catch {
    return null
  }
}

export function createCsrfOriginGuard(allowedOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (!UNSAFE_METHODS.has(req.method.toUpperCase())) {
      next()
      return
    }

    if (WEBHOOK_EXEMPT_PATHS.has(req.path)) {
      next()
      return
    }

    const originHeader = req.get('origin')
    if (originHeader !== undefined) {
      if (parseOrigin(originHeader) !== allowedOrigin) {
        next(new AppError(403, 'CSRF_ORIGIN_REJECTED', 'Origin permintaan tidak diizinkan.'))
        return
      }
      next()
      return
    }

    const fetchSite = req.get('sec-fetch-site')?.toLowerCase()
    if (fetchSite !== undefined && !SAFE_FETCH_SITES.has(fetchSite)) {
      next(new AppError(403, 'CSRF_ORIGIN_REJECTED', 'Permintaan lintas situs ditolak.'))
      return
    }

    const refererHeader = req.get('referer')
    if (refererHeader !== undefined && parseOrigin(refererHeader) !== allowedOrigin) {
      next(new AppError(403, 'CSRF_ORIGIN_REJECTED', 'Referer permintaan tidak diizinkan.'))
      return
    }

    const cookies = req.cookies as Record<string, unknown> | undefined
    const hasSessionCookie =
      typeof cookies?.[ACCESS_COOKIE_NAME] === 'string' ||
      typeof cookies?.[REFRESH_COOKIE_NAME] === 'string'

    if (hasSessionCookie && !req.get('x-requested-with')) {
      next(
        new AppError(
          403,
          'CSRF_HEADER_REQUIRED',
          'Header pengaman CSRF wajib disertakan untuk mutasi berbasis cookie.',
        ),
      )
      return
    }

    next()
  }
}

