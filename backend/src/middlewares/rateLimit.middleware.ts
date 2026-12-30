import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit'
import type { ApiErrorResponse } from '../domain/errors.js'

export interface RateLimitProfile {
  windowMs: number
  limit: number
  message: string
  keyByUser?: boolean
}

export interface RateLimitOverrides {
  generalLimit?: number
  authLimit?: number
  registerLimit?: number
  adminLoginLimit?: number
  refreshLimit?: number
  logoutLimit?: number
  updateProfileLimit?: number
  changePasswordLimit?: number
  orderQuoteLimit?: number
  createOrderLimit?: number
  paymentInitLimit?: number
  invoiceReminderLimit?: number
  materialUploadLimit?: number
  webhookLimit?: number
  inquirySubmitLimit?: number
  inquiryReadLimit?: number
  inquiryMessageLimit?: number
  chatMessageLimit?: number
  typingLimit?: number
  pushSubscriptionLimit?: number
  chatbotReadLimit?: number
  chatbotAskLimit?: number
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
    ...(profile.keyByUser
      ? { keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : (req.ip ?? 'unknown')) }
      : {}),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: body,
  })
}

export function createDefaultRateLimiters(overrides?: RateLimitOverrides) {
  return {
    generalApi: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.generalLimit ?? 120,
      message: 'Terlalu banyak permintaan. Coba kembali dalam beberapa saat.',
    }),
    register: createRateLimiter({
      windowMs: 60 * 60_000,
      limit: overrides?.registerLimit ?? 5,
      message: 'Terlalu banyak percobaan pendaftaran. Coba lagi setelah 1 jam.',
    }),
    auth: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.authLimit ?? 10,
      message: 'Terlalu banyak percobaan masuk. Coba lagi setelah 15 menit.',
    }),
    adminLogin: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.adminLoginLimit ?? 5,
      message: 'Terlalu banyak percobaan masuk Admin. Coba lagi setelah 15 menit.',
    }),
    refresh: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.refreshLimit ?? 30,
      message: 'Terlalu banyak permintaan pembaruan sesi. Coba lagi nanti.',
    }),
    logout: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.logoutLimit ?? 30,
      message: 'Terlalu banyak permintaan keluar sesi. Coba lagi nanti.',
    }),
    updateProfile: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.updateProfileLimit ?? 20,
      message: 'Terlalu banyak pembaruan profil. Coba lagi dalam beberapa menit.',
      keyByUser: true,
    }),
    changePassword: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.changePasswordLimit ?? 5,
      message: 'Terlalu banyak percobaan ubah kata sandi. Coba lagi setelah 15 menit.',
      keyByUser: true,
    }),
    orderQuote: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.orderQuoteLimit ?? 60,
      message: 'Terlalu banyak permintaan kalkulasi harga. Coba lagi dalam 1 menit.',
    }),
    createOrder: createRateLimiter({
      windowMs: 60 * 60_000,
      limit: overrides?.createOrderLimit ?? 10,
      message: 'Batas pembuatan pesanan (10 pesanan/jam) terlampaui. Coba lagi nanti.',
      keyByUser: true,
    }),
    paymentInit: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.paymentInitLimit ?? 30,
      message: 'Terlalu banyak permintaan pembayaran. Tunggu beberapa menit sebelum mencoba lagi.',
      keyByUser: true,
    }),
    invoiceReminder: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.invoiceReminderLimit ?? 10,
      message: 'Batas pengiriman pengingat tagihan (10 kali per 15 menit) terlampaui.',
      keyByUser: true,
    }),
    materialUpload: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.materialUploadLimit ?? 30,
      message: 'Batas unggah materi terlampaui. Coba lagi dalam beberapa menit.',
      keyByUser: true,
    }),
    webhook: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.webhookLimit ?? 60,
      message: 'Batas permintaan webhook terlampaui.',
    }),
    inquirySubmit: createRateLimiter({
      windowMs: 60 * 60_000,
      limit: overrides?.inquirySubmitLimit ?? 5,
      message: 'Batas pengiriman pertanyaan pra-transaksi (5 pesan/jam) terlampaui. Coba lagi nanti.',
    }),
    inquiryRead: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.inquiryReadLimit ?? 60,
      message: 'Terlalu banyak permintaan riwayat pertanyaan. Coba lagi dalam 1 menit.',
    }),
    inquiryMessage: createRateLimiter({
      windowMs: 5 * 60_000,
      limit: overrides?.inquiryMessageLimit ?? 30,
      message: 'Terlalu banyak pesan chat Admin dalam 5 menit. Tunggu sebentar sebelum mengirim lagi.',
      keyByUser: true,
    }),
    chatMessage: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.chatMessageLimit ?? 60,
      message: 'Terlalu banyak pesan chat dalam 1 menit. Tunggu sebentar sebelum mengirim lagi.',
      keyByUser: true,
    }),
    typing: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.typingLimit ?? 60,
      message: 'Terlalu banyak pembaruan status mengetik.',
      keyByUser: true,
    }),
    pushSubscription: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.pushSubscriptionLimit ?? 30,
      message: 'Terlalu banyak permintaan sinkronisasi notifikasi. Coba lagi nanti.',
      keyByUser: true,
    }),
    chatbotRead: createRateLimiter({
      windowMs: 60_000,
      limit: overrides?.chatbotReadLimit ?? 60,
      message: 'Terlalu banyak permintaan daftar FAQ. Coba lagi dalam 1 menit.',
    }),
    chatbotAsk: createRateLimiter({
      windowMs: 15 * 60_000,
      limit: overrides?.chatbotAskLimit ?? 20,
      message:
        'Batas pertanyaan Asisten AI (20 pesan per 15 menit) terlampaui. Silakan tunggu sebentar atau gunakan tab Chat Admin.',
    }),
  }
}

export type AppRateLimiters = ReturnType<typeof createDefaultRateLimiters>
