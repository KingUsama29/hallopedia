import { z } from 'zod'

const ALLOWED_DRIVE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com',
])

const ALLOWED_INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com'])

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

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(y!, m! - 1, d!))
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m! - 1 &&
    parsed.getUTCDate() === d
  )
}

function isValidTimeWita(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value)
}

const RequiredIsoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Format tanggal tidak valid (gunakan YYYY-MM-DD).')

const OptionalIsoDateSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((raw) => (raw && raw.length > 0 ? raw : null))
  .refine(
    (value) => value === null || isValidIsoDate(value),
    'Format tanggal tidak valid (gunakan YYYY-MM-DD).',
  )

const RequiredTimeWitaSchema = z
  .string()
  .trim()
  .refine(isValidTimeWita, 'Format jam WITA tidak valid (gunakan HH:mm).')

const OptionalTimeWitaSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((raw) => (raw && raw.length > 0 ? raw : null))
  .refine(
    (value) => value === null || isValidTimeWita(value),
    'Format jam WITA tidak valid (gunakan HH:mm).',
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
      return new URL(value).protocol === 'https:'
    } catch {
      return false
    }
  }, 'Tautan wajib diawali https:// yang valid.')

const IndonesianWhatsappSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s\-().]/g, ''))
  .refine(
    (value) => /^(\+62|62|0)8[0-9]{7,12}$/.test(value),
    'Nomor WhatsApp PIC lokasi tidak valid (contoh: 0812xxxxxxxx).',
  )

export const SubmitOrderBriefSchema = z
  .discriminatedUnion('serviceType', [
    z
      .object({
        serviceType: z.literal('DIRECT_POST'),
        caption: z
          .string()
          .trim()
          .min(5, 'Caption publikasi wajib diisi minimal 5 karakter.')
          .max(4000, 'Caption publikasi maksimal 4000 karakter.'),
        mentionHandles: z
          .string()
          .trim()
          .max(255, 'Tag / mention maksimal 255 karakter.')
          .optional()
          .default(''),
        ctaLink: OptionalHttpsUrlSchema,
        preferredPublishDate: OptionalIsoDateSchema,
        preferredPublishTimeWita: OptionalTimeWitaSchema,
        notes: z
          .string()
          .trim()
          .max(2000, 'Catatan penayangan maksimal 2000 karakter.')
          .optional()
          .default(''),
      })
      .strict(),
    z
      .object({
        serviceType: z.literal('VISIT_PRODUCTION'),
        locationAddress: z
          .string()
          .trim()
          .min(5, 'Alamat/lokasi pertemuan Visit wajib diisi minimal 5 karakter.')
          .max(1000, 'Alamat lokasi maksimal 1000 karakter.'),
        meetingMapsUrl: OptionalHttpsUrlSchema,
        picName: z
          .string()
          .trim()
          .min(2, 'Nama PIC lokasi wajib diisi minimal 2 karakter.')
          .max(120, 'Nama PIC lokasi maksimal 120 karakter.'),
        picPhone: IndonesianWhatsappSchema,
        preferredVisitDate: RequiredIsoDateSchema,
        preferredVisitTimeWita: RequiredTimeWitaSchema,
        keyHighlights: z
          .string()
          .trim()
          .max(2000, 'Arahan produksi maksimal 2000 karakter.')
          .optional()
          .default(''),
      })
      .strict(),
  ])
  .superRefine((data, ctx) => {
    const nowWita = getCurrentWitaDateAndTime()
    if (data.serviceType === 'DIRECT_POST') {
      if (data.preferredPublishTimeWita && !data.preferredPublishDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['preferredPublishDate'],
          message: 'Pilih tanggal tayang terlebih dahulu sebelum menentukan jam WITA.',
        })
        return
      }
      if (data.preferredPublishDate) {
        if (data.preferredPublishDate < nowWita.dateIso) {
          ctx.addIssue({
            code: 'custom',
            path: ['preferredPublishDate'],
            message: 'Tanggal tayang tidak boleh berada di masa lalu (zona WITA).',
          })
          return
        }
        if (
          data.preferredPublishDate === nowWita.dateIso &&
          data.preferredPublishTimeWita &&
          data.preferredPublishTimeWita < nowWita.timeHHmm
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['preferredPublishTimeWita'],
            message: 'Jam tayang pada hari ini tidak boleh berada di masa lalu (zona WITA).',
          })
        }
      }
    } else {
      if (data.preferredVisitDate < nowWita.dateIso) {
        ctx.addIssue({
          code: 'custom',
          path: ['preferredVisitDate'],
          message: 'Tanggal pertemuan Visit tidak boleh berada di masa lalu (zona WITA).',
        })
        return
      }
      if (
        data.preferredVisitDate === nowWita.dateIso &&
        data.preferredVisitTimeWita < nowWita.timeHHmm
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['preferredVisitTimeWita'],
          message: 'Jam pertemuan Visit pada hari ini tidak boleh berada di masa lalu (zona WITA).',
        })
      }
    }
  })

export const CreateDriveMaterialSchema = z
  .object({
    kind: z.literal('GOOGLE_DRIVE').optional().default('GOOGLE_DRIVE'),
    label: z
      .string()
      .trim()
      .max(120, 'Label materi maksimal 120 karakter.')
      .optional()
      .transform((val) => (val && val.length > 0 ? val : 'Tautan Materi Google Drive')),
    url: z
      .string()
      .trim()
      .min(10, 'Tautan Google Drive wajib diisi.')
      .max(500, 'Tautan Google Drive maksimal 500 karakter.')
      .refine((raw) => {
        try {
          const parsed = new URL(raw)
          return (
            parsed.protocol === 'https:' &&
            ALLOWED_DRIVE_HOSTS.has(parsed.hostname.toLowerCase())
          )
        } catch {
          return false
        }
      }, 'Tautan materi wajib menggunakan https:// dari domain resmi Google Drive (drive.google.com atau docs.google.com).'),
  })
  .strict()

export const OrderMaterialParamSchema = z
  .object({
    id: z.string().uuid('ID pesanan harus berupa UUID yang valid.'),
    materialId: z.string().uuid('ID materi harus berupa UUID yang valid.'),
  })
  .strict()

export const MaterialUrlQuerySchema = z
  .object({
    download: z.enum(['0', '1']).optional(),
    disposition: z.enum(['inline', 'attachment']).optional(),
  })
  .strict()

export const AdminConfirmScheduleSchema = z
  .object({
    date: RequiredIsoDateSchema,
    timeWita: RequiredTimeWitaSchema,
    meetingLocation: z
      .string()
      .trim()
      .max(1000, 'Lokasi pertemuan maksimal 1000 karakter.')
      .optional(),
    force: z.boolean().optional().default(false),
    forceReason: z
      .string()
      .trim()
      .max(240, 'Alasan override bentrok maksimal 240 karakter.')
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const nowWita = getCurrentWitaDateAndTime()
    if (data.date < nowWita.dateIso) {
      ctx.addIssue({
        code: 'custom',
        path: ['date'],
        message: 'Tanggal konfirmasi jadwal WITA tidak boleh di masa lalu.',
      })
      return
    }
    if (data.date === nowWita.dateIso && data.timeWita < nowWita.timeHHmm) {
      ctx.addIssue({
        code: 'custom',
        path: ['timeWita'],
        message: 'Jam konfirmasi jadwal WITA pada hari ini tidak boleh di masa lalu.',
      })
    }
    if (data.force && (!data.forceReason || data.forceReason.length < 5)) {
      ctx.addIssue({
        code: 'custom',
        path: ['forceReason'],
        message: 'Alasan override bentrok jadwal wajib diisi minimal 5 karakter saat menggunakan force.',
      })
    }
  })

const InstagramUrlSchema = z
  .string()
  .trim()
  .min(20, 'Tautan bukti tayang Instagram wajib diisi.')
  .max(255, 'Tautan bukti tayang maksimal 255 karakter.')
  .refine((raw) => {
    try {
      const parsed = new URL(raw)
      return (
        parsed.protocol === 'https:' &&
        ALLOWED_INSTAGRAM_HOSTS.has(parsed.hostname.toLowerCase()) &&
        parsed.pathname.length > 2
      )
    } catch {
      return false
    }
  }, 'Tautan bukti tayang wajib berupa tautan https://www.instagram.com/... yang valid.')

const SlotPermalinkItemSchema = z
  .object({
    scheduleId: z.string().uuid('ID slot jadwal harus berupa UUID yang valid.'),
    instagramUrl: InstagramUrlSchema,
  })
  .strict()

export const AdminPublishOrderSchema = z
  .object({
    instagramUrl: InstagramUrlSchema.optional(),
    slotPermalinks: z
      .array(SlotPermalinkItemSchema)
      .min(1, 'Minimal 1 tautan bukti tayang per akun wajib diisi.')
      .max(50, 'Maksimal 50 slot bukti tayang per pesanan.')
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasSharedUrl = Boolean(data.instagramUrl)
    const hasSlots = Boolean(data.slotPermalinks && data.slotPermalinks.length > 0)
    if (!hasSharedUrl && !hasSlots) {
      ctx.addIssue({
        code: 'custom',
        path: ['instagramUrl'],
        message: 'Isi tautan bukti tayang Instagram utama atau tautan per akun media.',
      })
      return
    }
    if (data.slotPermalinks) {
      const seen = new Set<string>()
      for (let i = 0; i < data.slotPermalinks.length; i += 1) {
        const id = data.slotPermalinks[i]!.scheduleId
        if (seen.has(id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['slotPermalinks', i, 'scheduleId'],
            message: 'Terdapat duplikasi ID slot jadwal pada daftar tautan.',
          })
          return
        }
        seen.add(id)
      }
    }
  })

export const AdminCancelOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(10, 'Alasan pembatalan oleh Admin wajib diisi minimal 10 karakter.')
      .max(240, 'Alasan pembatalan maksimal 240 karakter.'),
  })
  .strict()

export const AdminSchedulesQuerySchema = z
  .object({
    from: OptionalIsoDateSchema,
    to: OptionalIsoDateSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.from && data.to && data.from > data.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'Tanggal akhir (to) tidak boleh lebih awal dari tanggal awal (from).',
      })
    }
  })

export const AdminAnalyticsQuerySchema = z
  .object({
    range: z.enum(['ALL', 'TODAY', '7D', '30D', '90D']).optional().default('ALL'),
  })
  .strict()

export type SubmitOrderBriefInput = z.infer<typeof SubmitOrderBriefSchema>
export type CreateDriveMaterialInput = z.infer<typeof CreateDriveMaterialSchema>
export type OrderMaterialParamInput = z.infer<typeof OrderMaterialParamSchema>
export type MaterialUrlQueryInput = z.infer<typeof MaterialUrlQuerySchema>
export type AdminConfirmScheduleInput = z.infer<typeof AdminConfirmScheduleSchema>
export type AdminPublishOrderInput = z.infer<typeof AdminPublishOrderSchema>
export type AdminCancelOrderInput = z.infer<typeof AdminCancelOrderSchema>
export type AdminSchedulesQueryInput = z.infer<typeof AdminSchedulesQuerySchema>
export type AdminAnalyticsQueryInput = z.infer<typeof AdminAnalyticsQuerySchema>
