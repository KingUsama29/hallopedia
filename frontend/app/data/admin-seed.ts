import {
  normalizeNotaDraft,
  type CatalogPackage,
  type MediaAccount,
} from './catalog.ts'
import {
  applySimulatedMidtransPayment,
  createOrderRecordFromCheckout,
  normalizeWhatsappNumber,
  type OrderRecord,
  type OrderStatus,
} from './orders.ts'
import { applyOrderBriefSubmission } from './order-workspace.ts'

export function getAdminStatusBadgeClass(status: OrderStatus): string {
  if (status === 'PUBLISHED' || status === 'PAID') return 'adm-badge-emerald'
  if (status === 'WAITING_INVOICE_APPROVAL' || status === 'PENDING_PAYMENT') return 'adm-badge-amber'
  if (status === 'EXPIRED' || status === 'CANCELLED') return 'adm-badge-neutral'
  if (status === 'SCHEDULED') return 'adm-badge-dark'
  return 'adm-badge-crimson'
}

export function buildWhatsappDirectUrl(rawPhone: string, prefillText?: string): string | null {
  const cleaned = normalizeWhatsappNumber(rawPhone)
  if (!/^(\+62|62|0)8[0-9]{7,12}$/.test(cleaned)) return null
  const digits = cleaned.startsWith('+62')
    ? cleaned.slice(1)
    : cleaned.startsWith('0')
      ? `62${cleaned.slice(1)}`
      : cleaned
  const base = `https://wa.me/${digits}`
  return prefillText?.trim() ? `${base}?text=${encodeURIComponent(prefillText.trim())}` : base
}

export function buildPreviewSeedOrders(
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): OrderRecord[] {
  const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const results: OrderRecord[] = []

  const dpDraft = normalizeNotaDraft(
    {
      items: [
        { id: 'seed-f', itemKind: 'A_LA_CARTE', contentFormat: 'FEED_REELS', publicationStyle: 'SEPARATE', selectedAccountIds: ['hallosamarinda'] },
        { id: 'seed-s', itemKind: 'A_LA_CARTE', contentFormat: 'INSTASTORY', publicationStyle: 'SEPARATE', selectedAccountIds: ['hallosamarinda'] },
      ],
      paymentScheme: 'DP',
    },
    accounts,
    packages,
  )
  const dpCreated = createOrderRecordFromCheckout(
    {
      customer: { id: 'cust-preview-borneo', fullName: 'Raka Pratama', email: 'pratinjau@borneorasa.id', whatsappNumber: '081255008899', brandName: 'Borneo Rasa Culinary', createdAt: new Date().toISOString() },
      draft: dpDraft,
      brandName: 'Borneo Rasa Culinary',
      contactWhatsapp: '081255008899',
      paymentScheme: 'DP',
      invoiceCompanyName: '',
      invoicePoNumber: '',
      targetPublishDate: futureDate,
      targetPublishTimeWita: '19:00',
      initialNotes: 'Promo akhir pekan cabang Antasari',
    },
    accounts,
    packages,
  )
  if (dpCreated.ok) {
    const dpPaid = applySimulatedMidtransPayment(dpCreated.order, 'QRIS', 'SUCCESS')
    const briefed = applyOrderBriefSubmission(dpPaid, {
      brief: { serviceType: 'DIRECT_POST', caption: 'Grand Opening Borneo Rasa diskon 25% minggu ini!', mentionHandles: '@borneorasa.smd', ctaLink: 'https://borneorasa.id/promo', preferredPublishDate: futureDate, preferredPublishTimeWita: '19:00', notes: 'Slide 1 foto menu signature' },
      materials: [{ id: 'mat-seed-1', kind: 'GOOGLE_DRIVE', label: 'Folder Foto Menu', urlOrFileName: 'https://drive.google.com/drive/folders/borneorasa2026', addedAt: new Date().toISOString() }],
    })
    if (briefed.ok) {
      results.push({
        ...briefed.order,
        messages: [
          ...briefed.order.messages,
          { id: `msg-seed-c-${Date.now()}`, senderRole: 'CUSTOMER', senderName: 'Raka Pratama', text: 'Halo Admin, brief & folder Drive sudah saya kirim ya. Mohon info konfirmasi jam tayang WITA.', sentAt: new Date().toISOString(), readByCustomer: true, readByAdmin: false },
        ],
      })
    }
  }

  const visitPkg = packages.find((p) => p.serviceType === 'VISIT_PRODUCTION')
  if (visitPkg) {
    const invDraft = normalizeNotaDraft(
      { items: [{ id: 'seed-v', itemKind: 'VISIT_PACKAGE', packageId: visitPkg.id, packageSku: visitPkg.sku, selectedAccountIds: [...visitPkg.includedAccountIds] }], paymentScheme: 'INVOICE' },
      accounts,
      packages,
    )
    const invCreated = createOrderRecordFromCheckout(
      {
        customer: { id: 'cust-seed-b2b', fullName: 'Nadia Kusuma', email: 'marketing@kaltimhotel.id', whatsappNumber: '081344556677', brandName: 'Mahakam Grand Hotel', createdAt: new Date().toISOString() },
        draft: invDraft,
        brandName: 'Mahakam Grand Hotel',
        contactWhatsapp: '081344556677',
        paymentScheme: 'INVOICE',
        invoiceCompanyName: 'PT Mahakam Hospitality Kaltim',
        invoicePoNumber: 'PO-MGH-2026-114',
        targetPublishDate: futureDate,
        targetPublishTimeWita: '10:00',
        visitMeetingLocation: 'Lobby Mahakam Grand Hotel, Jl. Slamet Riyadi, Samarinda',
        visitMeetingMapsUrl: 'https://maps.google.com/?q=Samarinda',
        initialNotes: 'Liputan paket buka puasa & kamar suite',
      },
      accounts,
      packages,
    )
    if (invCreated.ok) results.push(invCreated.order)
  }

  return results
}

