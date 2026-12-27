import type { PaymentChannel } from '@prisma/client'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'

export interface CreateSnapTransactionInput {
  midtransOrderId: string
  grossAmount: number
  customer: {
    firstName: string
    email: string
    phone: string
  }
  itemDetails: Array<{
    id: string
    name: string
    price: number
    quantity: number
  }>
  expiryMinutes?: number
  preferredChannel?: Exclude<PaymentChannel, 'INVOICE'>
}

export interface CreateSnapTransactionResult {
  token: string
  redirectUrl: string
}

export interface MidtransTransactionStatus {
  orderId: string
  transactionId: string | null
  statusCode: string
  grossAmount: string
  transactionStatus: string
  fraudStatus: string | null
  paymentType: string | null
  vaBank: string | null
  rawPayload: Record<string, unknown>
}

export interface MidtransAdapter {
  readonly clientKey: string
  readonly isProduction: boolean
  readonly snapScriptUrl: string
  createSnapTransaction(input: CreateSnapTransactionInput): Promise<CreateSnapTransactionResult>
  getTransactionStatus(midtransOrderId: string): Promise<MidtransTransactionStatus>
}

const REQUEST_TIMEOUT_MS = 15_000

function toEnabledPayments(channel?: Exclude<PaymentChannel, 'INVOICE'>): string[] | undefined {
  if (!channel) return undefined
  switch (channel) {
    case 'QRIS':
      return ['other_qris', 'gopay', 'shopeepay']
    case 'VA_BCA':
      return ['bca_va']
    case 'VA_BRI':
      return ['bri_va']
    case 'VA_MANDIRI':
      return ['echannel']
    case 'EWALLET':
      return ['gopay', 'shopeepay']
  }
}

export function mapMidtransPaymentTypeToChannel(
  paymentType: string | null,
  vaBank: string | null,
  fallback: PaymentChannel = 'QRIS',
): PaymentChannel {
  const normalizedType = (paymentType ?? '').toLowerCase()
  const normalizedBank = (vaBank ?? '').toLowerCase()

  if (normalizedType === 'qris' || normalizedType === 'other_qris') return 'QRIS'
  if (normalizedType === 'echannel') return 'VA_MANDIRI'
  if (normalizedType === 'gopay' || normalizedType === 'shopeepay') return 'EWALLET'
  if (normalizedType === 'bank_transfer' || normalizedType === 'bca_va' || normalizedType === 'bri_va') {
    if (normalizedBank === 'bca' || normalizedType === 'bca_va') return 'VA_BCA'
    if (normalizedBank === 'bri' || normalizedType === 'bri_va') return 'VA_BRI'
    if (normalizedBank === 'mandiri') return 'VA_MANDIRI'
  }
  return fallback
}

function truncateItemName(raw: string): string {
  const trimmed = raw.trim()
  return trimmed.length <= 50 ? trimmed : `${trimmed.slice(0, 47)}...`
}

export class HttpMidtransAdapter implements MidtransAdapter {
  public readonly clientKey: string
  public readonly isProduction: boolean
  public readonly snapScriptUrl: string
  private readonly snapBaseUrl: string
  private readonly coreApiBaseUrl: string
  private readonly authHeader: string

  constructor(
    env: Pick<AppEnv, 'MIDTRANS_SERVER_KEY' | 'MIDTRANS_CLIENT_KEY' | 'MIDTRANS_IS_PRODUCTION'>,
  ) {
    this.clientKey = env.MIDTRANS_CLIENT_KEY
    this.isProduction = env.MIDTRANS_IS_PRODUCTION
    this.snapBaseUrl = env.MIDTRANS_IS_PRODUCTION
      ? 'https://app.midtrans.com'
      : 'https://app.sandbox.midtrans.com'
    this.coreApiBaseUrl = env.MIDTRANS_IS_PRODUCTION
      ? 'https://api.midtrans.com'
      : 'https://api.sandbox.midtrans.com'
    this.snapScriptUrl = `${this.snapBaseUrl}/snap/snap.js`
    this.authHeader = `Basic ${Buffer.from(`${env.MIDTRANS_SERVER_KEY}:`).toString('base64')}`
  }

  async createSnapTransaction(
    input: CreateSnapTransactionInput,
  ): Promise<CreateSnapTransactionResult> {
    const enabledPayments = toEnabledPayments(input.preferredChannel)
    const body: Record<string, unknown> = {
      transaction_details: {
        order_id: input.midtransOrderId,
        gross_amount: Math.round(input.grossAmount),
      },
      item_details: input.itemDetails.map((item) => ({
        id: item.id.slice(0, 50),
        name: truncateItemName(item.name),
        price: Math.round(item.price),
        quantity: item.quantity,
      })),
      customer_details: {
        first_name: input.customer.firstName.slice(0, 60),
        email: input.customer.email,
        phone: input.customer.phone,
      },
      ...(enabledPayments ? { enabled_payments: enabledPayments } : {}),
      ...(input.expiryMinutes && input.expiryMinutes > 0
        ? {
            expiry: {
              unit: 'minutes',
              duration: Math.max(1, Math.min(1440, Math.floor(input.expiryMinutes))),
            },
          }
        : {}),
    }

    let response: Response
    try {
      response = await fetch(`${this.snapBaseUrl}/snap/v1/transactions`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: this.authHeader,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_UNAVAILABLE',
        'Tidak dapat terhubung ke layanan pembayaran Midtrans. Silakan coba beberapa saat lagi.',
      )
    }

    const parsed = (await response.json().catch(() => null)) as {
      token?: unknown
      redirect_url?: unknown
      error_messages?: unknown
    } | null

    if (
      !response.ok ||
      !parsed ||
      typeof parsed.token !== 'string' ||
      typeof parsed.redirect_url !== 'string'
    ) {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_ERROR',
        'Permintaan pembuatan sesi pembayaran Midtrans gagal diproses.',
      )
    }

    return {
      token: parsed.token,
      redirectUrl: parsed.redirect_url,
    }
  }

  async getTransactionStatus(midtransOrderId: string): Promise<MidtransTransactionStatus> {
    let response: Response
    try {
      response = await fetch(
        `${this.coreApiBaseUrl}/v2/${encodeURIComponent(midtransOrderId)}/status`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: this.authHeader,
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      )
    } catch {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_UNAVAILABLE',
        'Tidak dapat memverifikasi status transaksi ke Midtrans saat ini.',
      )
    }

    const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_ERROR',
        'Respons status pembayaran Midtrans tidak valid.',
      )
    }

    const statusCode = typeof raw.status_code === 'string' ? raw.status_code : String(response.status)
    if (statusCode === '404' || response.status === 404) {
      return {
        orderId: midtransOrderId,
        transactionId: null,
        statusCode: '404',
        grossAmount: '0.00',
        transactionStatus: 'not_found',
        fraudStatus: null,
        paymentType: null,
        vaBank: null,
        rawPayload: raw,
      }
    }

    if (!response.ok || typeof raw.transaction_status !== 'string' || typeof raw.gross_amount !== 'string') {
      throw new AppError(
        502,
        'PAYMENT_GATEWAY_ERROR',
        'Gagal membaca status verifikasi transaksi dari Midtrans.',
      )
    }

    const vaNumbers = Array.isArray(raw.va_numbers) ? raw.va_numbers : []
    const firstVa = vaNumbers[0] as { bank?: unknown } | undefined
    const vaBank = typeof firstVa?.bank === 'string' ? firstVa.bank : null

    return {
      orderId: typeof raw.order_id === 'string' ? raw.order_id : midtransOrderId,
      transactionId: typeof raw.transaction_id === 'string' ? raw.transaction_id : null,
      statusCode,
      grossAmount: raw.gross_amount,
      transactionStatus: raw.transaction_status,
      fraudStatus: typeof raw.fraud_status === 'string' ? raw.fraud_status : null,
      paymentType: typeof raw.payment_type === 'string' ? raw.payment_type : null,
      vaBank,
      rawPayload: raw,
    }
  }
}
