import type {
  CatalogPackage,
  MediaAccount,
  OrderLineItem,
  OrderNotaDraft,
  PaymentScheme,
} from './catalog'
import {
  isValidIndonesianWhatsapp,
  normalizeWhatsappNumber,
  resolveCheckoutPricing,
  resolveCheckoutSchedulePreference,
  type CheckoutOrderInput,
  type OrderBriefSpec,
} from './orders'

export interface ServerOrderQuote {
  sourceName: string
  serviceType: 'DIRECT_POST' | 'VISIT_PRODUCTION'
  paymentScheme: PaymentScheme
  allowedPaymentSchemes: PaymentScheme[]
  totalIdr: number
  payNowIdr: number
  remainingAfterPayNowIdr: number
}

export interface ServerRecreatedDraftPayload {
  sourceOrderCode: string
  priceChanged: boolean
  previousTotalIdr: number
  nextTotalIdr: number
  droppedItemsCount: number
  draft: OrderNotaDraft
}

export type ZeroTrustOrderItemPayload =
  | {
      itemKind: 'A_LA_CARTE'
      contentFormat: 'FEED_REELS' | 'INSTASTORY'
      publicationStyle: 'SEPARATE' | 'COLLAB'
      accountIds: string[]
    }
  | {
      itemKind: 'ALL_IN_BUNDLE'
      packageId: string
      publicationStyle: 'SEPARATE' | 'COLLAB'
      accountIds: string[]
    }
  | {
      itemKind: 'VISIT_PACKAGE'
      packageId: string
    }

export function toZeroTrustOrderItems(
  items: readonly OrderLineItem[],
): ZeroTrustOrderItemPayload[] {
  return items.map((item) => {
    if (item.itemKind === 'A_LA_CARTE') {
      return {
        itemKind: 'A_LA_CARTE',
        contentFormat: item.contentFormat,
        publicationStyle:
          item.contentFormat === 'INSTASTORY' || item.selectedAccountIds.length < 2
            ? 'SEPARATE'
            : item.publicationStyle,
        accountIds: [...item.selectedAccountIds],
      }
    }
    if (item.itemKind === 'ALL_IN_BUNDLE') {
      return {
        itemKind: 'ALL_IN_BUNDLE',
        packageId: item.packageId,
        publicationStyle:
          item.contentFormat === 'INSTASTORY' || item.selectedAccountIds.length < 2
            ? 'SEPARATE'
            : item.publicationStyle,
        accountIds: [...item.selectedAccountIds],
      }
    }
    return {
      itemKind: 'VISIT_PACKAGE',
      packageId: item.packageId,
    }
  })
}

export function buildCreateOrderRequestBody(
  input: CheckoutOrderInput,
  activeAccounts: readonly MediaAccount[],
  activePackages: readonly CatalogPackage[],
): { ok: true; body: Record<string, unknown> } | { ok: false; error: string } {
  const brandName =
    input.brandName.trim() || input.customer.brandName.trim() || input.customer.fullName.trim()
  if (brandName.length < 2) {
    return { ok: false, error: 'Nama brand atau pemesan minimal 2 karakter.' }
  }
  if (!isValidIndonesianWhatsapp(input.contactWhatsapp)) {
    return { ok: false, error: 'Nomor WhatsApp aktif tidak valid (contoh: 081234567890).' }
  }

  const pricing = resolveCheckoutPricing(
    input.draft,
    activeAccounts,
    activePackages,
    input.paymentScheme,
  )
  if (!pricing.resolvedLines.length || pricing.totalIdr <= 0) {
    return { ok: false, error: 'Komposisi nota pesanan tidak valid atau kosong.' }
  }

  const scheduleRes = resolveCheckoutSchedulePreference(pricing.serviceType, input)
  if (!scheduleRes.ok) return { ok: false, error: scheduleRes.error }

  const companyName = input.invoiceCompanyName.trim()
  if (pricing.effectiveScheme === 'INVOICE' && companyName.length < 2) {
    return {
      ok: false,
      error: 'Nama Perusahaan / Instansi wajib diisi untuk pengajuan Invoice Resmi.',
    }
  }

  const paymentScheme =
    pricing.effectiveScheme === 'INVOICE'
      ? {
          scheme: 'INVOICE' as const,
          companyName,
          poNumber: input.invoicePoNumber.trim(),
        }
      : { scheme: pricing.effectiveScheme }

  return {
    ok: true,
    body: {
      brandName,
      contactWhatsapp: normalizeWhatsappNumber(input.contactWhatsapp),
      items: toZeroTrustOrderItems(input.draft.items),
      paymentScheme,
      schedulePreference: scheduleRes.schedule,
      initialNotes: input.initialNotes.trim(),
    },
  }
}

export function buildBriefApiPayload(brief: OrderBriefSpec): Record<string, unknown> {
  if (brief.serviceType === 'DIRECT_POST') {
    return {
      serviceType: 'DIRECT_POST',
      caption: brief.caption.trim(),
      mentionHandles: brief.mentionHandles.trim(),
      ctaLink: brief.ctaLink.trim() || null,
      preferredPublishDate: brief.preferredPublishDate.trim() || null,
      preferredPublishTimeWita: (brief.preferredPublishTimeWita ?? '').trim() || null,
      notes: brief.notes.trim(),
    }
  }
  return {
    serviceType: 'VISIT_PRODUCTION',
    locationAddress: brief.locationAddress.trim(),
    meetingMapsUrl: (brief.meetingMapsUrl ?? '').trim() || null,
    picName: brief.picName.trim(),
    picPhone: brief.picPhone.trim(),
    preferredVisitDate: brief.preferredVisitDate.trim(),
    preferredVisitTimeWita: (brief.preferredVisitTimeWita ?? '').trim(),
    keyHighlights: brief.keyHighlights.trim(),
  }
}
