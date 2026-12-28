import { z } from 'zod'

const ORDER_STATUS_VALUES = [
  'PENDING_PAYMENT',
  'WAITING_INVOICE_APPROVAL',
  'DP_PAID',
  'PAID',
  'INVOICE_APPROVED',
  'BRIEF_SUBMITTED',
  'SCHEDULED',
  'PUBLISHED',
  'EXPIRED',
  'CANCELLED',
] as const

const IndonesianWhatsappSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s\-().]/g, ''))
  .refine(
    (value) => /^(\+62|62|0)8[0-9]{7,12}$/.test(value),
    'Nomor WhatsApp aktif tidak valid (contoh: 081234567890).',
  )

const OptionalHttpsUrlSchema = z
  .string()
  .trim()
  .max(255, 'Tautan maksimal 255 karakter.')
  .nullable()
  .optional()
  .transform((raw) => (raw && raw.length > 0 ? raw : null))
  .refine((value) => {
    if (value === null) return true
    try {
      const parsed = new URL(value)
      return parsed.protocol === 'https:'
    } catch {
      return false
    }
  }, 'Tautan Google Maps lokasi pertemuan wajib diawali https:// yang valid.')

const OptionalIsoDateSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((raw) => (raw && raw.length > 0 ? raw : null))
  .refine((value) => {
    if (value === null) return true
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const [y, m, d] = value.split('-').map(Number)
    const parsed = new Date(Date.UTC(y!, m! - 1, d!))
    return (
      parsed.getUTCFullYear() === y &&
      parsed.getUTCMonth() === m! - 1 &&
      parsed.getUTCDate() === d
    )
  }, 'Format tanggal target tidak valid (gunakan YYYY-MM-DD).')

const OptionalTimeWitaSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((raw) => (raw && raw.length > 0 ? raw : null))
  .refine(
    (value) => value === null || /^([01]\d|2[0-3]):([0-5]\d)$/.test(value),
    'Format jam target tidak valid (gunakan HH:mm WITA).',
  )

function getCurrentWitaDateAndTime(now: Date = new Date()): { dateIso: string; timeHHmm: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  const hour = get('hour') === '24' ? '00' : get('hour')
  return {
    dateIso: `${get('year')}-${get('month')}-${get('day')}`,
    timeHHmm: `${hour}:${get('minute')}`,
  }
}

const AccountIdsArraySchema = z
  .array(z.string().uuid('Setiap ID akun media harus berupa UUID yang valid.'))
  .min(1, 'Minimal pilih 1 akun media.')
  .max(20, 'Maksimal 20 akun media per item.')
  .refine(
    (ids) => new Set(ids).size === ids.length,
    'Daftar akun media dalam satu item tidak boleh mengandung ID duplikat.',
  )

export const OrderItemInputSchema = z.discriminatedUnion('itemKind', [
  z
    .object({
      itemKind: z.literal('A_LA_CARTE'),
      contentFormat: z.enum(['FEED_REELS', 'INSTASTORY']),
      publicationStyle: z.enum(['SEPARATE', 'COLLAB']),
      accountIds: AccountIdsArraySchema,
    })
    .strict(),
  z
    .object({
      itemKind: z.literal('ALL_IN_BUNDLE'),
      packageId: z.string().uuid('packageId harus berupa UUID yang valid.'),
      publicationStyle: z.enum(['SEPARATE', 'COLLAB']),
      accountIds: AccountIdsArraySchema,
    })
    .strict(),
  z
    .object({
      itemKind: z.literal('VISIT_PACKAGE'),
      packageId: z.string().uuid('packageId harus berupa UUID yang valid.'),
    })
    .strict(),
])

export const PaymentSchemeInputSchema = z.discriminatedUnion('scheme', [
  z.object({ scheme: z.literal('FULL') }).strict(),
  z.object({ scheme: z.literal('DP') }).strict(),
  z
    .object({
      scheme: z.literal('INVOICE'),
      companyName: z
        .string()
        .trim()
        .min(2, 'Nama Perusahaan / Instansi wajib diisi (minimal 2 karakter).')
        .max(160, 'Nama Perusahaan / Instansi maksimal 160 karakter.'),
      poNumber: z
        .string()
        .trim()
        .max(80, 'Nomor PO / catatan termin maksimal 80 karakter.')
        .optional()
        .default(''),
    })
    .strict(),
])

export const SchedulePreferenceInputSchema = z
  .discriminatedUnion('serviceType', [
    z
      .object({
        serviceType: z.literal('DIRECT_POST'),
        preferredDate: OptionalIsoDateSchema,
        preferredTimeWita: OptionalTimeWitaSchema,
      })
      .strict(),
    z
      .object({
        serviceType: z.literal('VISIT_PRODUCTION'),
        preferredDate: OptionalIsoDateSchema,
        preferredTimeWita: OptionalTimeWitaSchema,
        meetingLocation: z
          .string()
          .trim()
          .max(500, 'Lokasi pertemuan maksimal 500 karakter.')
          .optional()
          .default(''),
        meetingMapsUrl: OptionalHttpsUrlSchema,
      })
      .strict(),
  ])
  .superRefine((data, ctx) => {
    if (data.preferredTimeWita && !data.preferredDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['preferredDate'],
        message: 'Pilih tanggal target terlebih dahulu sebelum menentukan jam WITA.',
      })
      return
    }
    if (data.preferredDate) {
      const nowWita = getCurrentWitaDateAndTime()
      if (data.preferredDate < nowWita.dateIso) {
        ctx.addIssue({
          code: 'custom',
          path: ['preferredDate'],
          message: 'Tanggal target tidak boleh berada di masa lalu (zona WITA).',
        })
        return
      }
      if (
        data.preferredDate === nowWita.dateIso &&
        data.preferredTimeWita &&
        data.preferredTimeWita < nowWita.timeHHmm
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['preferredTimeWita'],
          message: 'Jam target pada hari ini tidak boleh berada di masa lalu (zona WITA).',
        })
      }
    }
  })

export const OrderQuoteSchema = z
  .object({
    items: z
      .array(OrderItemInputSchema)
      .min(1, 'Nota pesanan wajib memiliki minimal 1 item layanan.')
      .max(20, 'Maksimal 20 item layanan per nota pesanan.'),
    paymentScheme: z.enum(['FULL', 'DP', 'INVOICE']).optional().default('FULL'),
  })
  .strict()

export const CreateOrderSchema = z
  .object({
    brandName: z
      .string()
      .trim()
      .min(2, 'Nama brand atau pemesan minimal 2 karakter.')
      .max(120, 'Nama brand maksimal 120 karakter.'),
    contactWhatsapp: IndonesianWhatsappSchema,
    items: z
      .array(OrderItemInputSchema)
      .min(1, 'Nota pesanan wajib memiliki minimal 1 item layanan.')
      .max(20, 'Maksimal 20 item layanan per nota pesanan.'),
    paymentScheme: PaymentSchemeInputSchema,
    schedulePreference: SchedulePreferenceInputSchema,
    initialNotes: z
      .string()
      .trim()
      .max(1000, 'Catatan awal maksimal 1000 karakter.')
      .optional()
      .default(''),
  })
  .strict()

export const ListOrdersQuerySchema = z
  .object({
    status: z.enum(ORDER_STATUS_VALUES).optional(),
    page: z.coerce
      .number()
      .int('Parameter page harus bilangan bulat.')
      .min(1, 'Parameter page minimal 1.')
      .max(1000, 'Parameter page maksimal 1000.')
      .optional()
      .default(1),
    limit: z.coerce
      .number()
      .int('Parameter limit harus bilangan bulat.')
      .min(1, 'Parameter limit minimal 1.')
      .max(50, 'Parameter limit maksimal 50.')
      .optional()
      .default(20),
  })
  .strict()

export const AdminListOrdersQuerySchema = z
  .object({
    status: z.enum(ORDER_STATUS_VALUES).optional(),
    scheme: z.enum(['FULL', 'DP', 'INVOICE']).optional(),
    q: z.string().trim().max(120).optional(),
    page: z.coerce
      .number()
      .int('Parameter page harus bilangan bulat.')
      .min(1, 'Parameter page minimal 1.')
      .max(1000, 'Parameter page maksimal 1000.')
      .optional()
      .default(1),
    limit: z.coerce
      .number()
      .int('Parameter limit harus bilangan bulat.')
      .min(1, 'Parameter limit minimal 1.')
      .max(50, 'Parameter limit maksimal 50.')
      .optional()
      .default(20),
  })
  .strict()

export const CancelOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(240, 'Alasan pembatalan maksimal 240 karakter.')
      .optional()
      .default(''),
  })
  .strict()
  .optional()
  .default({ reason: '' })

export const EmptyBodySchema = z.object({}).strict().optional().default({})

export type OrderItemInput = z.infer<typeof OrderItemInputSchema>
export type PaymentSchemeInput = z.infer<typeof PaymentSchemeInputSchema>
export type SchedulePreferenceInput = z.infer<typeof SchedulePreferenceInputSchema>
export type OrderQuoteInput = z.infer<typeof OrderQuoteSchema>
export type CreateOrderInput = z.infer<typeof CreateOrderSchema>
export type ListOrdersQueryInput = z.infer<typeof ListOrdersQuerySchema>
export type AdminListOrdersQueryInput = z.infer<typeof AdminListOrdersQuerySchema>
export type CancelOrderInput = z.infer<typeof CancelOrderSchema>
