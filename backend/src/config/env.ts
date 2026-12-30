import dotenv from 'dotenv'
import { z } from 'zod'

const BooleanFlagSchema = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true')

const OptionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
)

const OptionalUrlString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().url().optional(),
)

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    TRUST_PROXY: BooleanFlagSchema,
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().url('DATABASE_URL harus berupa URL PostgreSQL yang valid'),
    DIRECT_URL: OptionalUrlString,
    FRONTEND_ORIGIN: z
      .string()
      .url('FRONTEND_ORIGIN harus berupa URL origin yang valid')
      .transform((value) => new URL(value).origin),
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'JWT_ACCESS_SECRET wajib minimal 32 karakter'),
    JWT_REFRESH_SECRET: z
      .string()
      .min(32, 'JWT_REFRESH_SECRET wajib minimal 32 karakter'),
    JWT_ISSUER: z.string().min(2).default('hallopedia-api'),
    MIDTRANS_SERVER_KEY: z
      .string()
      .min(10, 'MIDTRANS_SERVER_KEY wajib diisi (minimal 10 karakter)'),
    MIDTRANS_CLIENT_KEY: z
      .string()
      .min(10, 'MIDTRANS_CLIENT_KEY wajib diisi (minimal 10 karakter)'),
    MIDTRANS_IS_PRODUCTION: BooleanFlagSchema,
    ORDER_PAYMENT_EXPIRY_HOURS: z.coerce.number().int().positive().max(168).default(12),
    STORAGE_DRIVER: z.enum(['b2', 'local', 'supabase']).default('local'),
    STORAGE_LOCAL_DIR: z.string().min(1).default('./storage'),
    B2_ENDPOINT: OptionalUrlString,
    B2_REGION: OptionalNonEmptyString,
    B2_BUCKET: OptionalNonEmptyString,
    B2_KEY_ID: OptionalNonEmptyString,
    B2_APP_KEY: OptionalNonEmptyString,
    GEMINI_API_KEY: OptionalNonEmptyString,
    GEMINI_MODEL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().min(3).max(80).default('gemini-3.5-flash-lite'),
    ),
    OPENAI_API_KEY: OptionalNonEmptyString,
    VAPID_PUBLIC_KEY: OptionalNonEmptyString,
    VAPID_PRIVATE_KEY: OptionalNonEmptyString,
    VAPID_SUBJECT: OptionalNonEmptyString,
  })
  .superRefine((data, ctx) => {
    if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_ACCESS_SECRET dan JWT_REFRESH_SECRET tidak boleh sama',
      })
    }

    if (data.STORAGE_DRIVER === 'b2') {
      const requiredB2Fields: ReadonlyArray<
        readonly [keyof Pick<typeof data, 'B2_ENDPOINT' | 'B2_REGION' | 'B2_BUCKET' | 'B2_KEY_ID' | 'B2_APP_KEY'>, string]
      > = [
        ['B2_ENDPOINT', 'B2_ENDPOINT wajib diisi saat STORAGE_DRIVER=b2'],
        ['B2_REGION', 'B2_REGION wajib diisi saat STORAGE_DRIVER=b2'],
        ['B2_BUCKET', 'B2_BUCKET wajib diisi saat STORAGE_DRIVER=b2'],
        ['B2_KEY_ID', 'B2_KEY_ID wajib diisi saat STORAGE_DRIVER=b2'],
        ['B2_APP_KEY', 'B2_APP_KEY wajib diisi saat STORAGE_DRIVER=b2'],
      ]

      for (const [field, message] of requiredB2Fields) {
        if (!data[field]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message,
          })
        }
      }
    }
  })

export type AppEnv = z.infer<typeof EnvSchema>

export function loadEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = EnvSchema.safeParse({
    NODE_ENV: raw.NODE_ENV,
    PORT: raw.PORT,
    TRUST_PROXY: raw.TRUST_PROXY,
    LOG_LEVEL: raw.LOG_LEVEL,
    DATABASE_URL: raw.DATABASE_URL,
    DIRECT_URL: raw.DIRECT_URL,
    FRONTEND_ORIGIN: raw.FRONTEND_ORIGIN,
    JWT_ACCESS_SECRET: raw.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: raw.JWT_REFRESH_SECRET,
    JWT_ISSUER: raw.JWT_ISSUER,
    MIDTRANS_SERVER_KEY: raw.MIDTRANS_SERVER_KEY,
    MIDTRANS_CLIENT_KEY: raw.MIDTRANS_CLIENT_KEY,
    MIDTRANS_IS_PRODUCTION: raw.MIDTRANS_IS_PRODUCTION,
    ORDER_PAYMENT_EXPIRY_HOURS: raw.ORDER_PAYMENT_EXPIRY_HOURS,
    STORAGE_DRIVER: raw.STORAGE_DRIVER,
    STORAGE_LOCAL_DIR: raw.STORAGE_LOCAL_DIR,
    B2_ENDPOINT: raw.B2_ENDPOINT,
    B2_REGION: raw.B2_REGION,
    B2_BUCKET: raw.B2_BUCKET,
    B2_KEY_ID: raw.B2_KEY_ID,
    B2_APP_KEY: raw.B2_APP_KEY,
    GEMINI_API_KEY: raw.GEMINI_API_KEY,
    GEMINI_MODEL: raw.GEMINI_MODEL,
    OPENAI_API_KEY: raw.OPENAI_API_KEY,
    VAPID_PUBLIC_KEY: raw.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: raw.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: raw.VAPID_SUBJECT,
  })

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid backend environment configuration: ${details}`)
  }

  return parsed.data
}

let cachedEnv: AppEnv | null = null

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    if (process.env.NODE_ENV !== 'test') {
      dotenv.config()
    }
    cachedEnv = loadEnv(process.env)
  }
  return cachedEnv
}
