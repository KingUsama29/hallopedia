import { z } from 'zod'

export const MIN_CATALOG_PRICE_IDR = 50_000
export const MAX_CATALOG_PRICE_IDR = 500_000_000

export const UuidParamSchema = z
  .object({
    id: z.string().uuid('ID sumber daya harus berupa UUID yang valid.'),
  })
  .strict()

const HttpsUrlSchema = z
  .string()
  .trim()
  .max(255, 'URL profil maksimal 255 karakter.')
  .refine((raw) => {
    try {
      const parsed = new URL(raw)
      return parsed.protocol === 'https:'
    } catch {
      return false
    }
  }, 'URL profil akun wajib menggunakan tautan https:// yang valid.')

const HandleSchema = z
  .string()
  .trim()
  .transform((raw) => {
    const cleaned = raw.replace(/^@+/, '').replace(/\s+/g, '').toLowerCase()
    return cleaned ? `@${cleaned}` : ''
  })
  .refine(
    (value) => /^@[a-z0-9._]{2,40}$/.test(value),
    'Handle Instagram tidak valid (contoh: @hallopedia.id).',
  )

const RegionCodeSchema = z
  .string()
  .trim()
  .transform((raw) => raw.toUpperCase())
  .refine(
    (value) => /^[A-Z0-9_]{2,32}$/.test(value),
    'Kode wilayah hanya boleh berisi huruf kapital, angka, atau garis bawah.',
  )

const OptionalMonogramSchema = z
  .string()
  .trim()
  .max(4, 'Monogram maksimal 4 karakter.')
  .optional()
  .transform((raw) => {
    if (!raw) return undefined
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2)
    return cleaned.length > 0 ? cleaned : undefined
  })

const CatalogPriceSchema = z
  .number()
  .finite('Tarif harus berupa angka yang valid.')
  .int('Tarif harus berupa bilangan bulat IDR.')
  .min(
    MIN_CATALOG_PRICE_IDR,
    `Tarif minimal Rp ${MIN_CATALOG_PRICE_IDR.toLocaleString('id-ID')}.`,
  )
  .max(MAX_CATALOG_PRICE_IDR, 'Tarif melebihi batas maksimal yang diizinkan.')

const NullableCatalogPriceSchema = CatalogPriceSchema.nullable()

const BaseMediaAccountObjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Nama akun media minimal 2 karakter.')
      .max(100, 'Nama akun media maksimal 100 karakter.'),
    handle: HandleSchema,
    platform: z.enum(['INSTAGRAM', 'TIKTOK', 'YOUTUBE']).optional().default('INSTAGRAM'),
    profileUrl: HttpsUrlSchema,
    regionCode: RegionCodeSchema,
    regionLabel: z.string().trim().min(2).max(64).optional(),
    monogram: OptionalMonogramSchema,
    isActive: z.boolean().optional().default(true),
    isSellable: z.boolean().optional().default(true),
    feedReelsPriceIdr: NullableCatalogPriceSchema.optional().default(null),
    instastoryPriceIdr: NullableCatalogPriceSchema.optional().default(null),
    brandNote: z
      .string()
      .trim()
      .max(500, 'Catatan akun maksimal 500 karakter.')
      .nullable()
      .optional(),
  })
  .strict()

function refineSellablePrices(
  data: {
    isSellable: boolean
    feedReelsPriceIdr: number | null
    instastoryPriceIdr: number | null
  },
  ctx: z.RefinementCtx,
): void {
  if (
    data.isSellable &&
    data.feedReelsPriceIdr === null &&
    data.instastoryPriceIdr === null
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['feedReelsPriceIdr'],
      message:
        'Akun berstatus Siap Jual wajib memiliki minimal satu tarif (Feed/Reels atau Instastory).',
    })
  }
}

export const CreateMediaAccountSchema = BaseMediaAccountObjectSchema.superRefine(
  refineSellablePrices,
)

export const UpdateMediaAccountSchema = BaseMediaAccountObjectSchema.superRefine(
  refineSellablePrices,
)

export const UpdateMediaAccountStatusSchema = z
  .object({
    isActive: z.boolean().optional(),
    isSellable: z.boolean().optional(),
    feedReelsPriceIdr: NullableCatalogPriceSchema.optional(),
    instastoryPriceIdr: NullableCatalogPriceSchema.optional(),
  })
  .strict()
  .refine(
    (data) => data.isActive !== undefined || data.isSellable !== undefined,
    'Minimal salah satu status (isActive atau isSellable) wajib disertakan.',
  )

const PaymentSchemeEnum = z.enum(['FULL', 'DP', 'INVOICE'])

const BasePackageFields = {
  sku: z
    .string()
    .trim()
    .transform((raw) => raw.toUpperCase())
    .refine(
      (value) => /^[A-Z0-9-]{4,24}$/.test(value),
      'Kode SKU wajib 4–24 karakter huruf kapital, angka, atau tanda hubung.',
    ),
  badgeLabel: z
    .string()
    .trim()
    .min(2, 'Label badge minimal 2 karakter.')
    .max(48, 'Label badge maksimal 48 karakter.')
    .optional(),
  name: z
    .string()
    .trim()
    .min(4, 'Nama paket minimal 4 karakter.')
    .max(120, 'Nama paket maksimal 120 karakter.'),
  tagline: z
    .string()
    .trim()
    .min(8, 'Deskripsi singkat paket minimal 8 karakter.')
    .max(500, 'Deskripsi singkat paket maksimal 500 karakter.'),
  priceIdr: CatalogPriceSchema,
  priceNote: z.string().trim().max(200, 'Catatan harga maksimal 200 karakter.').optional(),
  reachHeadline: z.string().trim().max(120).nullable().optional(),
  bonusMirroringNote: z.string().trim().max(160).nullable().optional(),
  deliverables: z
    .array(z.string().trim().min(2, 'Setiap poin deliverables minimal 2 karakter.').max(240))
    .min(1, 'Tambahkan minimal 1 rincian deliverables paket.')
    .max(20, 'Maksimal 20 poin deliverables per paket.'),
  paymentSchemes: z
    .array(PaymentSchemeEnum)
    .min(1, 'Pilih minimal 1 skema pembayaran (FULL, DP, atau INVOICE).')
    .max(3)
    .transform((items) => Array.from(new Set(items))),
  includedAccountIds: z
    .array(z.string().uuid('Setiap ID akun dalam paket harus berupa UUID yang valid.'))
    .min(1, 'Pilih minimal 1 akun media untuk paket.')
    .max(20, 'Maksimal 20 akun media dalam satu paket.'),
  featured: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
} as const

const PickNBundlePackageSchema = z
  .object({
    ...BasePackageFields,
    pricingStrategy: z.literal('PICK_N_BUNDLE'),
    serviceType: z.literal('DIRECT_POST'),
    contentFormat: z.enum(['FEED_REELS', 'INSTASTORY']),
    regionalScope: z.string().trim().min(2).max(32).optional().default('ALL_REGIONS'),
    regionalLabel: z.string().trim().min(2).max(80).optional(),
    requiredAccountCount: z.number().int().min(1).max(20),
    allowCustomAccounts: z.boolean().optional().default(true),
  })
  .strict()

const FixedPackageSchema = z
  .object({
    ...BasePackageFields,
    pricingStrategy: z.literal('FIXED_PACKAGE'),
    serviceType: z.literal('VISIT_PRODUCTION'),
    contentFormat: z.literal('VISIT_BUNDLE'),
    regionalScope: z.string().trim().min(2).max(32).optional().default('SAMARINDA'),
    regionalLabel: z.string().trim().min(2).max(80).optional(),
    requiredAccountCount: z.number().int().min(1).max(20),
    allowCustomAccounts: z.boolean().optional().default(false),
  })
  .strict()

export const UpsertPackageSchema = z
  .discriminatedUnion('pricingStrategy', [PickNBundlePackageSchema, FixedPackageSchema])
  .superRefine((data, ctx) => {
    const uniqueCount = new Set(data.includedAccountIds).size
    if (uniqueCount !== data.includedAccountIds.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['includedAccountIds'],
        message: 'Daftar akun dalam paket tidak boleh mengandung ID duplikat.',
      })
    }

    if (
      data.pricingStrategy === 'FIXED_PACKAGE' &&
      data.includedAccountIds.length !== data.requiredAccountCount
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['includedAccountIds'],
        message: `Paket FIXED_PACKAGE wajib memiliki jumlah includedAccountIds (${data.includedAccountIds.length}) sama dengan requiredAccountCount (${data.requiredAccountCount}).`,
      })
    }

    if (
      data.pricingStrategy === 'PICK_N_BUNDLE' &&
      data.includedAccountIds.length < data.requiredAccountCount
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['includedAccountIds'],
        message: `Paket PICK_N_BUNDLE wajib menyertakan minimal ${data.requiredAccountCount} akun rekomendasi yang kompatibel.`,
      })
    }
  })

export const UpdatePackageStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict()

export type UuidParamInput = z.infer<typeof UuidParamSchema>
export type CreateMediaAccountInput = z.infer<typeof CreateMediaAccountSchema>
export type UpdateMediaAccountInput = z.infer<typeof UpdateMediaAccountSchema>
export type UpdateMediaAccountStatusInput = z.infer<typeof UpdateMediaAccountStatusSchema>
export type UpsertPackageInput = z.infer<typeof UpsertPackageSchema>
export type UpdatePackageStatusInput = z.infer<typeof UpdatePackageStatusSchema>
