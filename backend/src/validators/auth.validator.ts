import { z } from 'zod'

export const BCRYPT_MAX_BYTES = 72

const IndonesianWhatsappSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s\-().]/g, ''))
  .refine(
    (value) => /^(\+62|62|0)8[0-9]{7,12}$/.test(value),
    'Nomor WhatsApp harus aktif di Indonesia (misal: 081234567890).',
  )

const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(160, 'Alamat email maksimal 160 karakter.')
  .email('Format alamat email tidak valid.')

export const RegisterCustomerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Nama lengkap minimal 2 karakter.')
      .max(120, 'Nama lengkap maksimal 120 karakter.'),
    email: EmailSchema,
    whatsappNumber: IndonesianWhatsappSchema,
    brandName: z
      .string()
      .trim()
      .max(120, 'Nama brand maksimal 120 karakter.')
      .optional()
      .default(''),
    password: z
      .string()
      .min(8, 'Kata sandi minimal 8 karakter.')
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES,
        'Kata sandi maksimal 72 byte UTF-8.',
      ),
  })
  .strict()

export const LoginSchema = z
  .object({
    email: EmailSchema,
    password: z
      .string()
      .min(1, 'Kata sandi wajib diisi.')
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES,
        'Kata sandi maksimal 72 byte UTF-8.',
      ),
  })
  .strict()

export const LogoutSchema = z
  .object({
    allDevices: z.boolean().optional().default(false),
  })
  .strict()
  .optional()
  .default({ allDevices: false })

export const UpdateMeSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Nama lengkap minimal 2 karakter.')
      .max(120, 'Nama lengkap maksimal 120 karakter.')
      .optional(),
    whatsappNumber: IndonesianWhatsappSchema.optional(),
    brandName: z
      .string()
      .trim()
      .min(2, 'Nama brand minimal 2 karakter.')
      .max(120, 'Nama brand maksimal 120 karakter.')
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.fullName !== undefined ||
      data.whatsappNumber !== undefined ||
      data.brandName !== undefined,
    {
      message: 'Minimal satu field profil wajib diisi untuk pembaruan.',
    },
  )

export const ChangePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Kata sandi saat ini wajib diisi.')
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES,
        'Kata sandi maksimal 72 byte UTF-8.',
      ),
    newPassword: z
      .string()
      .min(8, 'Kata sandi baru minimal 8 karakter.')
      .refine(
        (value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES,
        'Kata sandi baru maksimal 72 byte UTF-8.',
      ),
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.',
    path: ['newPassword'],
  })

export type RegisterCustomerInput = z.infer<typeof RegisterCustomerSchema>
export type LoginInput = z.infer<typeof LoginSchema>
export type LogoutInput = z.infer<typeof LogoutSchema>
export type UpdateMeInput = z.infer<typeof UpdateMeSchema>
export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>

