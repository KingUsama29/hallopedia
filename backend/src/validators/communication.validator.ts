import { z } from 'zod'

const ALLOWED_EXACT_PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
])

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.apple.com',
] as const

export function isAllowedPushEndpointUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    if (parsed.port && parsed.port !== '443') return false

    const host = parsed.hostname.toLowerCase()
    if (ALLOWED_EXACT_PUSH_HOSTS.has(host)) return true
    return ALLOWED_PUSH_HOST_SUFFIXES.some(
      (suffix) => host.length > suffix.length && host.endsWith(suffix),
    )
  } catch {
    return false
  }
}

const PushEndpointUrlSchema = z
  .string()
  .trim()
  .min(16, 'Endpoint Web Push tidak valid.')
  .max(1000, 'Endpoint Web Push terlalu panjang.')
  .refine(isAllowedPushEndpointUrl, {
    message:
      'Endpoint Web Push harus menggunakan HTTPS dari penyedia resmi browser (FCM, Mozilla, Windows, atau Apple Push).',
  })

export const SendChatMessageSchema = z
  .object({
    content: z
      .string()
      .trim()
      .min(1, 'Isi pesan tidak boleh kosong.')
      .max(2000, 'Isi pesan maksimal 2.000 karakter.'),
  })
  .strict()

export const CreateInquirySchema = z
  .object({
    contact: z
      .string()
      .trim()
      .max(120, 'Kontak maksimal 120 karakter.')
      .optional(),
    packageContext: z
      .string()
      .trim()
      .max(160, 'Konteks paket maksimal 160 karakter.')
      .nullable()
      .optional(),
    message: z
      .string()
      .trim()
      .min(2, 'Pertanyaan minimal 2 karakter.')
      .max(1500, 'Pertanyaan maksimal 1.500 karakter.'),
    // Hidden anti-bot honeypot field — human clients always leave empty/undefined
    website: z.string().max(200).optional(),
  })
  .strict()

export const SendInquiryMessageSchema = z
  .object({
    content: z
      .string()
      .trim()
      .min(1, 'Isi pesan tidak boleh kosong.')
      .max(1500, 'Isi pesan maksimal 1.500 karakter.'),
    contact: z
      .string()
      .trim()
      .min(3, 'Kontak WhatsApp atau email minimal 3 karakter.')
      .max(120, 'Kontak maksimal 120 karakter.')
      .optional(),
    packageContext: z
      .string()
      .trim()
      .max(160, 'Konteks paket maksimal 160 karakter.')
      .nullable()
      .optional(),
  })
  .strict()

export const ResolveInquirySchema = z
  .object({
    adminReply: z
      .string()
      .trim()
      .max(1500, 'Catatan balasan Admin maksimal 1.500 karakter.')
      .optional(),
    status: z.enum(['WAITING_ADMIN', 'RESOLVED']).optional(),
  })
  .strict()

export const TypingIndicatorSchema = z
  .object({
    isTyping: z.boolean(),
  })
  .strict()

const BASE64URL_KEY_REGEX = /^[A-Za-z0-9_-]+={0,2}$/

export const PushSubscriptionSchema = z
  .object({
    endpoint: PushEndpointUrlSchema,
    keys: z
      .object({
        p256dh: z
          .string()
          .trim()
          .min(16, 'Kunci p256dh tidak valid.')
          .max(512, 'Kunci p256dh terlalu panjang.')
          .regex(BASE64URL_KEY_REGEX, 'Format kunci p256dh harus base64url yang valid.'),
        auth: z
          .string()
          .trim()
          .min(8, 'Kunci auth tidak valid.')
          .max(256, 'Kunci auth terlalu panjang.')
          .regex(BASE64URL_KEY_REGEX, 'Format kunci auth harus base64url yang valid.'),
      })
      .strict(),
    userAgent: z.string().trim().max(255).optional(),
  })
  .strict()

export const DeletePushSubscriptionSchema = z
  .object({
    endpoint: PushEndpointUrlSchema,
  })
  .strict()

export const AdminConversationsQuerySchema = z
  .object({
    status: z.enum(['OPEN', 'CLOSED']).optional(),
    unreadOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(50),
  })
  .strict()

export const AdminInquiriesQuerySchema = z
  .object({
    status: z.enum(['WAITING_ADMIN', 'RESOLVED']).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(50),
  })
  .strict()

const ChatbotHistoryTurnSchema = z
  .object({
    role: z.enum(['user', 'model']),
    text: z
      .string()
      .trim()
      .min(1, 'Isi riwayat percakapan tidak boleh kosong.')
      .max(600, 'Tiap pesan riwayat maksimal 600 karakter.'),
  })
  .strict()

export const AskChatbotSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(2, 'Pertanyaan minimal 2 karakter.')
      .max(500, 'Pertanyaan maksimal 500 karakter.'),
    history: z
      .array(ChatbotHistoryTurnSchema)
      .max(6, 'Riwayat percakapan maksimal 6 pesan terakhir.')
      .optional()
      .default([]),
  })
  .strict()

export type SendChatMessageInput = z.infer<typeof SendChatMessageSchema>
export type CreateInquiryInput = z.infer<typeof CreateInquirySchema>
export type SendInquiryMessageInput = z.infer<typeof SendInquiryMessageSchema>
export type ResolveInquiryInput = z.infer<typeof ResolveInquirySchema>
export type TypingIndicatorInput = z.infer<typeof TypingIndicatorSchema>
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionSchema>
export type DeletePushSubscriptionInput = z.infer<typeof DeletePushSubscriptionSchema>
export type AdminConversationsQueryInput = z.infer<typeof AdminConversationsQuerySchema>
export type AdminInquiriesQueryInput = z.infer<typeof AdminInquiriesQuerySchema>
export type AskChatbotInput = z.infer<typeof AskChatbotSchema>
