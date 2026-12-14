import {
  normalizeNotaDraft,
  type CatalogPackage,
  type MediaAccount,
  type OrderLineItem,
  type OrderNotaDraft,
} from './catalog.ts'
import type { OrderRecord } from './order-types.ts'

export const ORDER_PAYMENT_EXPIRY_HOURS = 12
export const ORDER_PAYMENT_EXPIRY_MS = ORDER_PAYMENT_EXPIRY_HOURS * 60 * 60 * 1000

export function computePaymentExpiryIso(
  createdAtIso: string,
  hours: number = ORDER_PAYMENT_EXPIRY_HOURS,
): string {
  const baseMs = Date.parse(createdAtIso)
  const validBase = Number.isNaN(baseMs) ? Date.now() : baseMs
  return new Date(validBase + hours * 60 * 60 * 1000).toISOString()
}

export function isOrderSubjectToPaymentExpiry(
  order: Pick<OrderRecord, 'status' | 'paymentSummary'>,
): boolean {
  return (
    order.status === 'PENDING_PAYMENT' &&
    order.paymentSummary.scheme !== 'INVOICE' &&
    order.paymentSummary.paidIdr === 0
  )
}

export function resolveEffectivePaymentExpiryIso(
  order: Pick<OrderRecord, 'status' | 'paymentSummary' | 'paymentExpiresAt' | 'createdAt'>,
): string | null {
  if (!isOrderSubjectToPaymentExpiry(order)) return null
  if (order.paymentExpiresAt && !Number.isNaN(Date.parse(order.paymentExpiresAt))) {
    return order.paymentExpiresAt
  }
  return computePaymentExpiryIso(order.createdAt)
}

export function isOrderPaymentExpired(
  order: Pick<OrderRecord, 'status' | 'paymentSummary' | 'paymentExpiresAt' | 'createdAt'>,
  nowMs: number = Date.now(),
): boolean {
  if (order.status === 'EXPIRED') return true
  const expiryIso = resolveEffectivePaymentExpiryIso(order)
  if (!expiryIso) return false
  return Date.parse(expiryIso) <= nowMs
}

export function applyPaymentExpiryIfDue(
  order: OrderRecord,
  nowMs: number = Date.now(),
  options: { force?: boolean } = {},
): OrderRecord {
  if (!isOrderSubjectToPaymentExpiry(order)) return order
  const expiryIso = resolveEffectivePaymentExpiryIso(order)
  if (!options.force && (!expiryIso || Date.parse(expiryIso) > nowMs)) {
    return order.paymentExpiresAt === expiryIso
      ? order
      : { ...order, paymentExpiresAt: expiryIso }
  }

  const nowIso = new Date(nowMs).toISOString()
  const note = `Batas waktu pembayaran ${ORDER_PAYMENT_EXPIRY_HOURS} jam terlewati sebelum konfirmasi pembayaran diterima. Pesanan otomatis kedaluwarsa — gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.`
  const suffix = Math.random().toString(36).slice(2, 6)

  return {
    ...order,
    status: 'EXPIRED',
    paymentExpiresAt: options.force ? nowIso : (expiryIso ?? nowIso),
    updatedAt: nowIso,
    statusLogs: [
      { id: `log-exp-${nowMs}-${suffix}`, status: 'EXPIRED', note, createdAt: nowIso },
      ...order.statusLogs,
    ],
    messages: [
      ...order.messages,
      {
        id: `msg-exp-${nowMs}-${suffix}`,
        senderRole: 'SYSTEM',
        senderName: 'Sistem Pembayaran Hallopedia',
        text: note,
        sentAt: nowIso,
        readByCustomer: true,
        readByAdmin: true,
      },
    ],
  }
}

export function formatWitaExpiryTimestamp(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null
  const ts = Date.parse(isoDate)
  if (Number.isNaN(ts)) return null
  const datePart = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Makassar',
  }).format(new Date(ts))
  const timePart = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar',
  })
    .format(new Date(ts))
    .replace(':', '.')
  return `${datePart} · ${timePart} WITA`
}

export function formatRemainingPaymentWindow(
  expiresAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): { isExpired: boolean; isUrgent: boolean; label: string } | null {
  if (!expiresAtIso) return null
  const expiryMs = Date.parse(expiresAtIso)
  if (Number.isNaN(expiryMs)) return null
  const diffMs = expiryMs - nowMs
  if (diffMs <= 0) {
    return { isExpired: true, isUrgent: true, label: 'Batas bayar berakhir' }
  }
  const totalMinutes = Math.ceil(diffMs / 60_000)
  if (totalMinutes < 60) {
    return {
      isExpired: false,
      isUrgent: true,
      label: totalMinutes <= 1 ? 'Kurang dari 1 menit lagi' : `Sisa ${totalMinutes} menit`,
    }
  }
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return {
    isExpired: false,
    isUrgent: false,
    label: minutes > 0 ? `Sisa ${hours} jam ${minutes} mnt` : `Sisa ${hours} jam`,
  }
}

export type RecreateDraftResult =
  | {
      ok: true
      draft: OrderNotaDraft
      priceChanged: boolean
      previousTotalIdr: number
      droppedItemsCount: number
    }
  | { ok: false; error: string }

export function buildRepricedDraftFromOrder(
  order: OrderRecord,
  activeAccounts: readonly MediaAccount[],
  activePackages: readonly CatalogPackage[],
): RecreateDraftResult {
  const rawItems: OrderLineItem[] = []

  if (order.itemsSnapshot && order.itemsSnapshot.length > 0) {
    for (const snap of order.itemsSnapshot) {
      const accountIds = snap.accounts.map((a) => a.id)
      const freshId = `re-${snap.itemKind.toLowerCase()}-${Math.random().toString(36).slice(2, 6)}`
      if (snap.itemKind === 'A_LA_CARTE') {
        rawItems.push({
          id: freshId,
          itemKind: 'A_LA_CARTE',
          contentFormat: snap.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
          publicationStyle: snap.contentFormat === 'INSTASTORY' ? 'SEPARATE' : (snap.publicationStyle ?? 'SEPARATE'),
          selectedAccountIds: accountIds,
        })
      } else if (snap.itemKind === 'ALL_IN_BUNDLE' && snap.packageId && snap.packageSku) {
        rawItems.push({
          id: freshId,
          itemKind: 'ALL_IN_BUNDLE',
          packageId: snap.packageId,
          packageSku: snap.packageSku,
          contentFormat: snap.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
          publicationStyle: snap.contentFormat === 'INSTASTORY' ? 'SEPARATE' : (snap.publicationStyle ?? 'SEPARATE'),
          selectedAccountIds: accountIds,
        })
      } else if (snap.itemKind === 'VISIT_PACKAGE' && snap.packageId && snap.packageSku) {
        rawItems.push({
          id: freshId,
          itemKind: 'VISIT_PACKAGE',
          packageId: snap.packageId,
          packageSku: snap.packageSku,
          selectedAccountIds: accountIds,
        })
      }
    }
  } else if (order.accountsSnapshot.length > 0) {
    const matchedVisitPkg =
      order.serviceType === 'VISIT_PRODUCTION'
        ? activePackages.find(
            (p) =>
              p.serviceType === 'VISIT_PRODUCTION' &&
              ((order.sourcePackageId && p.id === order.sourcePackageId) ||
                (order.sourcePackageSku && p.sku === order.sourcePackageSku)),
          ) ?? activePackages.find((p) => p.serviceType === 'VISIT_PRODUCTION')
        : undefined
    if (matchedVisitPkg) {
      rawItems.push({
        id: `re-visit-legacy-${Math.random().toString(36).slice(2, 6)}`,
        itemKind: 'VISIT_PACKAGE',
        packageId: matchedVisitPkg.id,
        packageSku: matchedVisitPkg.sku,
        selectedAccountIds: [...matchedVisitPkg.includedAccountIds],
      })
    } else {
      rawItems.push({
        id: `re-legacy-${Math.random().toString(36).slice(2, 6)}`,
        itemKind: 'A_LA_CARTE',
        contentFormat: 'FEED_REELS',
        publicationStyle: order.distributionMode === 'COLLAB_POST' ? 'COLLAB' : 'SEPARATE',
        selectedAccountIds: order.accountsSnapshot.map((a) => a.id),
      })
    }
  }

  if (rawItems.length === 0) {
    return {
      ok: false,
      error: 'Komposisi nota pesanan ini tidak dapat dimuat ulang. Silakan pilih paket langsung di katalog.',
    }
  }

  const normalized = normalizeNotaDraft(
    { items: rawItems, paymentScheme: order.paymentSummary.scheme },
    activeAccounts,
    activePackages,
  )

  if (normalized.items.length === 0 || normalized.totalPriceIdr <= 0) {
    return {
      ok: false,
      error: 'Paket atau akun pada pesanan lama sudah tidak tersedia di katalog aktif. Silakan pilih ulang di katalog.',
    }
  }

  return {
    ok: true,
    draft: normalized,
    priceChanged: normalized.totalPriceIdr !== order.paymentSummary.totalIdr,
    previousTotalIdr: order.paymentSummary.totalIdr,
    droppedItemsCount: Math.max(0, rawItems.length - normalized.items.length),
  }
}

