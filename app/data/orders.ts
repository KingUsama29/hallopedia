import {
  ALL_PAYMENT_SCHEMES,
  CONTENT_FORMAT_LABELS,
  PAYMENT_SCHEME_LABELS,
  SERVICE_TYPE_LABELS,
  buildNotaSummaryTitle,
  calculatePayNowAmount,
  deriveNotaServiceType,
  resolveNotaLineItems,
  type CatalogPackage,
  type DistributionMode,
  type MediaAccount,
  type OrderNotaDraft,
  type PackagePricingStrategy,
  type PaymentScheme,
} from './catalog.ts'
import {
  formatPaymentChannelLabel, isValidEmail, isValidIndonesianWhatsapp, normalizeWhatsappNumber, resolveCheckoutSchedulePreference,
  type CustomerProfile, type OrderAccountSnapshot, type OrderLineItemSnapshot, type OrderPaymentSummary, type OrderRecord, type OrderStatus, type PaymentChannel,
} from './order-types.ts'
import { applyPaymentExpiryIfDue, computePaymentExpiryIso, isOrderPaymentExpired } from './order-expiry.ts'

export * from './order-types.ts'
export * from './order-expiry.ts'

export interface CheckoutOrderInput {
  customer: CustomerProfile
  draft: OrderNotaDraft
  brandName: string
  contactWhatsapp: string
  paymentScheme: PaymentScheme
  invoiceCompanyName: string
  invoicePoNumber: string
  targetPublishDate: string
  targetPublishTimeWita?: string
  visitMeetingLocation?: string
  visitMeetingMapsUrl?: string
  initialNotes: string
}

export type CheckoutOrderResult =
  | { ok: true; order: OrderRecord }
  | { ok: false; error: string }

export function resolveCheckoutPricing(
  draft: OrderNotaDraft,
  activeAccounts: readonly MediaAccount[],
  activePackages: readonly CatalogPackage[],
  requestedScheme?: PaymentScheme,
) {
  const resolvedLines = resolveNotaLineItems(draft.items, activeAccounts, activePackages)
  const allowedSchemes = ALL_PAYMENT_SCHEMES
  const chosen = requestedScheme ?? draft.paymentScheme
  const effectiveScheme = allowedSchemes.includes(chosen) ? chosen : allowedSchemes[0]!

  const totalIdr = resolvedLines.reduce((sum, line) => sum + line.subtotalIdr, 0)
  const payNowIdr = calculatePayNowAmount(totalIdr, effectiveScheme)
  const remainingIdr =
    effectiveScheme === 'FULL'
      ? 0
      : effectiveScheme === 'DP'
        ? Math.max(0, totalIdr - payNowIdr)
        : totalIdr

  const seenAccIds = new Set<string>()
  const resolvedAccounts: MediaAccount[] = []
  for (const line of resolvedLines) {
    for (const entry of line.accounts) {
      if (seenAccIds.has(entry.account.id)) continue
      seenAccIds.add(entry.account.id)
      resolvedAccounts.push(entry.account)
    }
  }

  const serviceType = deriveNotaServiceType(draft.items)
  const sourceName = buildNotaSummaryTitle(draft.items, activeAccounts, activePackages)
  const singleLine = resolvedLines.length === 1 ? resolvedLines[0]! : null
  const sourcePackageId = singleLine?.packageId ?? null
  const sourcePackageSku = singleLine?.packageSku ?? null
  const pricingStrategy: PackagePricingStrategy =
    singleLine?.itemKind === 'VISIT_PACKAGE'
      ? 'FIXED_PACKAGE'
      : singleLine?.itemKind === 'ALL_IN_BUNDLE'
        ? 'PICK_N_BUNDLE'
        : 'CUSTOM_PER_ACCOUNT'
  const distributionMode: DistributionMode =
    singleLine?.publicationStyle === 'COLLAB'
      ? 'COLLAB_POST'
      : resolvedAccounts.length === 1
        ? 'SINGLE_ACCOUNT'
        : 'SEPARATE_POSTS'

  return {
    resolvedLines,
    allowedSchemes,
    effectiveScheme,
    totalIdr,
    visitBaseFeeIdr: 0,
    accountsSubtotalIdr: totalIdr,
    payNowIdr,
    remainingIdr,
    resolvedAccounts,
    serviceType,
    sourceName,
    sourcePackageId,
    sourcePackageSku,
    pricingStrategy,
    distributionMode,
  }
}

export function createOrderRecordFromCheckout(
  input: CheckoutOrderInput,
  activeAccounts: readonly MediaAccount[],
  activePackages: readonly CatalogPackage[],
): CheckoutOrderResult {
  if (!input.customer.id || !isValidEmail(input.customer.email)) {
    return { ok: false, error: 'Sesi pelanggan tidak valid. Silakan masuk ulang.' }
  }

  const brandName = input.brandName.trim() || input.customer.brandName.trim() || input.customer.fullName.trim()
  if (brandName.length < 2) {
    return { ok: false, error: 'Nama brand atau pemesan minimal 2 karakter.' }
  }
  if (!isValidIndonesianWhatsapp(input.contactWhatsapp)) {
    return { ok: false, error: 'Nomor WhatsApp aktif tidak valid (contoh: 081234567890).' }
  }

  const pricing = resolveCheckoutPricing(input.draft, activeAccounts, activePackages, input.paymentScheme)
  if (!pricing.resolvedLines.length || !pricing.resolvedAccounts.length || pricing.totalIdr <= 0) {
    return { ok: false, error: 'Komposisi nota pesanan tidak valid atau kosong.' }
  }

  const scheduleRes = resolveCheckoutSchedulePreference(pricing.serviceType, input)
  if (!scheduleRes.ok) {
    return { ok: false, error: scheduleRes.error }
  }

  const companyName = input.invoiceCompanyName.trim()
  if (pricing.effectiveScheme === 'INVOICE' && companyName.length < 2) {
    return { ok: false, error: 'Nama Perusahaan / Instansi wajib diisi untuk pengajuan Invoice Resmi.' }
  }

  const itemsSnapshot: OrderLineItemSnapshot[] = pricing.resolvedLines.map((line) => ({
    id: line.id,
    itemKind: line.itemKind,
    contentFormat: line.contentFormat,
    publicationStyle: line.publicationStyle,
    packageId: line.packageId,
    packageSku: line.packageSku,
    label: line.label,
    sublabel: line.sublabel,
    bonusMirroringNote: line.bonusMirroringNote,
    subtotalIdr: line.subtotalIdr,
    accounts: line.accounts.map((entry) => ({
      id: entry.account.id,
      name: entry.account.name,
      handle: entry.account.handle,
      regionLabel: entry.account.regionLabel,
      monogram: entry.account.monogram,
      logoPath: entry.account.logoPath,
      contentFormat: line.contentFormat,
      appliedUnitPriceIdr: entry.unitPriceIdr,
    })),
  }))

  const accountsSnapshot: OrderAccountSnapshot[] = itemsSnapshot.flatMap((item) => item.accounts)

  const nowIso = new Date().toISOString()
  const stamp = nowIso.slice(2, 10).replace(/-/g, '')
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase()
  const orderId = `ord-${Date.now()}-${suffix.toLowerCase()}`
  const orderCode = `HLP-${stamp}-${suffix}`

  const isInvoice = pricing.effectiveScheme === 'INVOICE'
  const status: OrderStatus = isInvoice ? 'WAITING_INVOICE_APPROVAL' : 'PENDING_PAYMENT'

  let paymentSummary: OrderPaymentSummary
  if (pricing.effectiveScheme === 'FULL') {
    paymentSummary = {
      scheme: 'FULL',
      totalIdr: pricing.totalIdr,
      paidIdr: 0,
      remainingIdr: pricing.totalIdr,
      lastChannel: null,
      paidAt: null,
    }
  } else if (pricing.effectiveScheme === 'DP') {
    paymentSummary = {
      scheme: 'DP',
      totalIdr: pricing.totalIdr,
      dpAmountIdr: pricing.payNowIdr,
      paidIdr: 0,
      remainingIdr: pricing.totalIdr,
      lastChannel: null,
      dpPaidAt: null,
      settledAt: null,
    }
  } else {
    paymentSummary = {
      scheme: 'INVOICE',
      totalIdr: pricing.totalIdr,
      companyName,
      poNumber: input.invoicePoNumber.trim(),
      approvalStatus: 'PENDING_REVIEW',
      paidIdr: 0,
      remainingIdr: pricing.totalIdr,
      paidAt: null,
    }
  }

  const formatSummary = Array.from(
    new Set(itemsSnapshot.map((item) => CONTENT_FORMAT_LABELS[item.contentFormat])),
  ).join(' + ')
  const serviceDesc = `${SERVICE_TYPE_LABELS[pricing.serviceType]} · ${formatSummary}`
  const initialNoteText = isInvoice
    ? `Pengajuan Invoice atas nama ${companyName} untuk ${pricing.sourceName} — ${serviceDesc} — menunggu verifikasi admin.`
    : `Pesanan ${pricing.sourceName} — ${serviceDesc} — dibuat dengan skema ${PAYMENT_SCHEME_LABELS[pricing.effectiveScheme]}.`

  return {
    ok: true,
    order: {
      id: orderId,
      orderCode,
      customerId: input.customer.id,
      customerName: input.customer.fullName,
      customerEmail: input.customer.email,
      customerWhatsapp: normalizeWhatsappNumber(input.contactWhatsapp),
      brandName,
      sourcePackageId: pricing.sourcePackageId,
      sourcePackageSku: pricing.sourcePackageSku,
      sourceName: pricing.sourceName,
      pricingStrategy: pricing.pricingStrategy,
      serviceType: pricing.serviceType,
      distributionMode: pricing.distributionMode,
      itemsSnapshot,
      accountsSnapshot,
      visitBaseFeeIdr: pricing.visitBaseFeeIdr,
      accountsSubtotalIdr: pricing.accountsSubtotalIdr,
      schedulePreference: scheduleRes.schedule,
      targetPublishDate: scheduleRes.schedule.preferredDate,
      initialNotes: input.initialNotes.trim(),
      status,
      paymentExpiresAt: isInvoice ? null : computePaymentExpiryIso(nowIso),
      paymentSummary,
      brief: null,
      materials: [],
      schedules: [],
      messages: [
        {
          id: `msg-${Date.now()}`,
          senderRole: 'SYSTEM',
          senderName: 'Sistem Pesanan Hallopedia',
          text: initialNoteText,
          sentAt: nowIso,
          readByCustomer: true,
          readByAdmin: true,
        },
      ],
      statusLogs: [
        {
          id: `log-${Date.now()}`,
          status,
          note: initialNoteText,
          createdAt: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  }
}

function appendPaymentSystemMessage(
  messages: OrderRecord['messages'],
  text: string,
  sentAt: string,
): OrderRecord['messages'] {
  return [
    ...messages,
    {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      senderRole: 'SYSTEM',
      senderName: 'Sistem Pembayaran',
      text,
      sentAt,
      readByCustomer: true,
      readByAdmin: true,
    },
  ]
}

export function applySimulatedMidtransPayment(
  order: OrderRecord,
  channel: Exclude<PaymentChannel, 'INVOICE'>,
  outcome: 'SUCCESS' | 'PENDING',
): OrderRecord {
  const nowIso = new Date().toISOString()
  if (
    order.status === 'CANCELLED' ||
    order.status === 'EXPIRED' ||
    order.paymentSummary.scheme === 'INVOICE' ||
    order.paymentSummary.remainingIdr <= 0
  ) {
    return order
  }
  if (isOrderPaymentExpired(order)) {
    return applyPaymentExpiryIfDue(order)
  }
  const channelLabel = formatPaymentChannelLabel(channel)

  if (outcome === 'PENDING') {
    const pendingNote = `Instruksi pembayaran via ${channelLabel} disimpan dalam status menunggu penyelesaian.`
    return {
      ...order,
      paymentSummary: { ...order.paymentSummary, lastChannel: channel },
      updatedAt: nowIso,
      statusLogs: [{ id: `log-${Date.now()}`, status: order.status, note: pendingNote, createdAt: nowIso }, ...order.statusLogs],
    }
  }

  if (order.paymentSummary.scheme === 'FULL') {
    const note = `Pembayaran penuh terkonfirmasi melalui pratinjau ${channelLabel}.`
    return {
      ...order,
      status: 'PAID',
      paymentExpiresAt: null,
      paymentSummary: {
        scheme: 'FULL',
        totalIdr: order.paymentSummary.totalIdr,
        paidIdr: order.paymentSummary.totalIdr,
        remainingIdr: 0,
        lastChannel: channel,
        paidAt: nowIso,
      },
      updatedAt: nowIso,
      statusLogs: [{ id: `log-${Date.now()}`, status: 'PAID', note, createdAt: nowIso }, ...order.statusLogs],
      messages: appendPaymentSystemMessage(
        order.messages,
        `${note} Anda siap melanjutkan pengiriman brief & materi kampanye.`,
        nowIso,
      ),
    }
  }

  const payingRemaining = order.paymentSummary.paidIdr > 0 && order.paymentSummary.remainingIdr > 0
  if (payingRemaining) {
    const nextStatus: OrderStatus =
      order.status === 'DP_PAID' || order.status === 'PENDING_PAYMENT' ? 'PAID' : order.status
    const note = `Pelunasan sisa pembayaran DP terkonfirmasi melalui pratinjau ${channelLabel}.`
    return {
      ...order,
      status: nextStatus,
      paymentSummary: {
        ...order.paymentSummary,
        paidIdr: order.paymentSummary.totalIdr,
        remainingIdr: 0,
        lastChannel: channel,
        settledAt: nowIso,
      },
      updatedAt: nowIso,
      statusLogs: [{ id: `log-${Date.now()}`, status: nextStatus, note, createdAt: nowIso }, ...order.statusLogs],
      messages: appendPaymentSystemMessage(
        order.messages,
        `${note} Pembayaran pesanan telah terlunasi 100%.`,
        nowIso,
      ),
    }
  }

  const dpPaid = order.paymentSummary.dpAmountIdr
  const remaining = Math.max(0, order.paymentSummary.totalIdr - dpPaid)
  const note = `Uang muka (DP 50%) terkonfirmasi melalui pratinjau ${channelLabel}. Sisa pelunasan Rp ${remaining.toLocaleString('id-ID')}.`
  return {
    ...order,
    status: 'DP_PAID',
    paymentExpiresAt: null,
    paymentSummary: {
      ...order.paymentSummary,
      paidIdr: dpPaid,
      remainingIdr: remaining,
      lastChannel: channel,
      dpPaidAt: nowIso,
    },
    updatedAt: nowIso,
    statusLogs: [{ id: `log-${Date.now()}`, status: 'DP_PAID', note, createdAt: nowIso }, ...order.statusLogs],
    messages: appendPaymentSystemMessage(
      order.messages,
      `${note} Anda sudah dapat mengirim brief & materi iklan.`,
      nowIso,
    ),
  }
}
