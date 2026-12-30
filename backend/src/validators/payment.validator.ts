import { z } from 'zod'

function getCurrentWitaDateIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

const OptionalFutureWitaDateSchema = z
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
    if (
      parsed.getUTCFullYear() !== y ||
      parsed.getUTCMonth() !== m! - 1 ||
      parsed.getUTCDate() !== d
    ) {
      return false
    }
    return value >= getCurrentWitaDateIso()
  }, 'Tanggal jatuh tempo Invoice harus berupa YYYY-MM-DD yang valid dan tidak di masa lalu (WITA).')

export const CreateOrderPaymentSchema = z
  .object({
    purpose: z.enum(['INITIAL', 'DP_SETTLEMENT', 'INVOICE_SETTLEMENT']).optional().default('INITIAL'),
    channel: z.enum(['QRIS', 'VA_BCA', 'VA_BRI', 'VA_MANDIRI', 'EWALLET']).optional(),
  })
  .strict()
  .optional()
  .default({ purpose: 'INITIAL' })

export const OrderPaymentParamSchema = z
  .object({
    id: z.string().uuid('ID pesanan harus berupa UUID yang valid.'),
    paymentId: z.string().uuid('ID pembayaran harus berupa UUID yang valid.'),
  })
  .strict()

// Webhook payloads from Midtrans include provider-specific dynamic fields (va_numbers, biller_code, etc.),
// so pass-through is intentional while cryptographic signature_key verification happens unconditionally in PaymentService.
export const MidtransNotificationSchema = z
  .object({
    order_id: z.string().trim().min(3).max(64),
    status_code: z.string().trim().min(1).max(16),
    gross_amount: z.string().trim().min(1).max(32),
    signature_key: z.string().trim().optional(),
    transaction_status: z.string().trim().min(1).max(40),
    transaction_id: z.string().trim().max(128).optional(),
    fraud_status: z.string().trim().max(40).optional(),
    payment_type: z.string().trim().max(40).optional(),
  })
  .passthrough()

export const AdminInvoiceActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('APPROVE'),
      dueAt: OptionalFutureWitaDateSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal('SETTLE'),
    })
    .strict(),
  z
    .object({
      action: z.literal('REJECT'),
      reason: z
        .string()
        .trim()
        .min(10, 'Alasan penolakan Invoice wajib diisi minimal 10 karakter.')
        .max(240, 'Alasan penolakan maksimal 240 karakter.'),
    })
    .strict(),
])

export const AdminInvoiceReminderSchema = z
  .object({
    note: z
      .string()
      .trim()
      .max(240, 'Catatan tambahan pengingat maksimal 240 karakter.')
      .optional(),
  })
  .strict()
  .optional()
  .default({})

export type CreateOrderPaymentInput = z.infer<typeof CreateOrderPaymentSchema>
export type OrderPaymentParamInput = z.infer<typeof OrderPaymentParamSchema>
export type MidtransNotificationInput = z.infer<typeof MidtransNotificationSchema>
export type AdminInvoiceActionInput = z.infer<typeof AdminInvoiceActionSchema>
export type AdminInvoiceReminderInput = z.infer<typeof AdminInvoiceReminderSchema>
