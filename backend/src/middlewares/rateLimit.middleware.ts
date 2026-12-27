import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit'
import type { ApiErrorResponse } from '../domain/errors.js'

export interface RateLimitProfile {
  windowMs: number
  limit: number
  message: string
}

export function createRateLimiter(profile: RateLimitProfile): RateLimitRequestHandler {
  const body: ApiErrorResponse = {
    success: false,
    code: 'RATE_LIMIT_EXCEEDED',
    message: profile.message,
  }

  return rateLimit({
    windowMs: profile.windowMs,
    limit: profile.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: body,
  })
}

export function createDefaultRateLimiters(overrides?: {
  generalLimit?: number
  authLimit?: number
  webhookLimit?: number
}) {
  return {
    generalApi: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.generalLimit ?? 120,
      message: 'Terlalu banyak permintaan. Coba kembali dalam beberapa saat.',
    }),
    auth: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.authLimit ?? 10,
      message: 'Terlalu banyak percobaan autentikasi. Coba lagi setelah 15 menit.',
    }),
    webhook: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.webhookLimit ?? 60,
      message: 'Batas permintaan webhook terlampaui.',
    }),
  }
}

