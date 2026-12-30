import { ApiClientError, useApiClient } from '~/composables/useApiClient'
import { useOrderPortal } from '~/composables/useOrderPortal'
import type { OrderRecord, PaymentChannel } from '~/data/orders'

export interface InitiatedMidtransPayment {
  paymentId: string
  orderId: string
  orderCode: string
  midtransOrderId: string
  paymentPurpose: 'FULL' | 'DP_INITIAL' | 'DP_SETTLEMENT' | 'INVOICE_SETTLEMENT'
  channel: PaymentChannel
  amountIdr: number
  snapToken: string
  redirectUrl: string | null
  snapScriptUrl: string
  clientKey: string
  isProduction: boolean
  expiresAt: string | null
  reused: boolean
}

export interface ReconciledMidtransPayment {
  order: OrderRecord
  paymentStatus: 'PENDING' | 'SETTLED' | 'FAILED' | 'EXPIRED' | 'CANCELLED'
  midtransStatus: string
  reconciliationFlag: boolean
}

interface MidtransSnapCallbacks {
  onSuccess?: (result: unknown) => void
  onPending?: (result: unknown) => void
  onError?: (result: unknown) => void
  onClose?: () => void
}

interface MidtransSnapGlobal {
  pay: (token: string, callbacks?: MidtransSnapCallbacks) => void
}

const ALLOWED_SNAP_HOSTS = new Set(['app.sandbox.midtrans.com', 'app.midtrans.com'])
let snapLoadPromise: Promise<MidtransSnapGlobal> | null = null
let loadedSnapUrl = ''

function isAllowedSnapScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'https:' && ALLOWED_SNAP_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

function getWindowSnap(): MidtransSnapGlobal | null {
  if (!import.meta.client) return null
  const snap = (window as unknown as { snap?: MidtransSnapGlobal }).snap
  return snap && typeof snap.pay === 'function' ? snap : null
}

function loadSnapScript(scriptUrl: string, clientKey: string): Promise<MidtransSnapGlobal> {
  if (!import.meta.client) {
    return Promise.reject(new Error('Midtrans Snap hanya dapat dijalankan di browser.'))
  }
  if (!isAllowedSnapScriptUrl(scriptUrl)) {
    return Promise.reject(new Error('URL skrip Midtrans Snap tidak dikenali.'))
  }

  const existing = getWindowSnap()
  if (existing && loadedSnapUrl === scriptUrl) {
    return Promise.resolve(existing)
  }
  if (snapLoadPromise && loadedSnapUrl === scriptUrl) {
    return snapLoadPromise
  }

  loadedSnapUrl = scriptUrl
  snapLoadPromise = new Promise<MidtransSnapGlobal>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = scriptUrl
    script.async = true
    script.setAttribute('data-client-key', clientKey)
    script.onload = () => {
      const snap = getWindowSnap()
      if (snap) {
        resolve(snap)
      } else {
        snapLoadPromise = null
        reject(new Error('Skrip Midtrans Snap dimuat tetapi objek pembayaran tidak tersedia.'))
      }
    }
    script.onerror = () => {
      snapLoadPromise = null
      reject(new Error('Gagal memuat popup Midtrans Snap. Periksa koneksi internet Anda.'))
    }
    document.head.appendChild(script)
  })

  return snapLoadPromise
}

export function resolvePaymentPurpose(
  order: OrderRecord,
): 'INITIAL' | 'DP_SETTLEMENT' | 'INVOICE_SETTLEMENT' {
  if (order.paymentSummary.scheme === 'INVOICE') {
    return 'INVOICE_SETTLEMENT'
  }
  if (order.paymentSummary.scheme === 'DP' && order.paymentSummary.paidIdr > 0) {
    return 'DP_SETTLEMENT'
  }
  return 'INITIAL'
}

export function useMidtransSnap() {
  const { apiFetch } = useApiClient()
  const { upsertOrderDetail } = useOrderPortal()

  async function initiateOrderPayment(
    order: OrderRecord,
    channel?: Exclude<PaymentChannel, 'INVOICE'>,
  ): Promise<{ ok: true; payment: InitiatedMidtransPayment } | { ok: false; error: string }> {
    const purpose = resolvePaymentPurpose(order)
    try {
      const res = await apiFetch<InitiatedMidtransPayment>(
        `/orders/${encodeURIComponent(order.id)}/payments`,
        {
          method: 'POST',
          body: {
            purpose,
            ...(channel ? { channel } : {}),
          },
        },
      )
      return { ok: true, payment: res.data }
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof ApiClientError
            ? error.message
            : 'Gagal memulai sesi pembayaran Midtrans.',
      }
    }
  }

  async function reconcileOrderPayment(
    orderId: string,
    paymentId: string,
  ): Promise<{ ok: true; data: ReconciledMidtransPayment } | { ok: false; error: string }> {
    try {
      const res = await apiFetch<ReconciledMidtransPayment>(
        `/orders/${encodeURIComponent(orderId)}/payments/${encodeURIComponent(paymentId)}/reconciliation`,
        { method: 'POST', body: {} },
      )
      upsertOrderDetail(res.data.order)
      return { ok: true, data: res.data }
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof ApiClientError
            ? error.message
            : 'Gagal memverifikasi status pembayaran ke server.',
      }
    }
  }

  async function openSnapPopup(
    payment: InitiatedMidtransPayment,
  ): Promise<'SUCCESS' | 'PENDING' | 'CLOSED' | 'ERROR'> {
    const snap = await loadSnapScript(payment.snapScriptUrl, payment.clientKey)
    return new Promise((resolve) => {
      let settled = false
      const finish = (outcome: 'SUCCESS' | 'PENDING' | 'CLOSED' | 'ERROR') => {
        if (settled) return
        settled = true
        resolve(outcome)
      }
      snap.pay(payment.snapToken, {
        onSuccess: () => finish('SUCCESS'),
        onPending: () => finish('PENDING'),
        onError: () => finish('ERROR'),
        onClose: () => finish('CLOSED'),
      })
    })
  }

  return {
    initiateOrderPayment,
    reconcileOrderPayment,
    openSnapPopup,
  }
}
