import {
  CATALOG_PACKAGES,
  CONTENT_FORMAT_LABELS,
  MEDIA_ACCOUNTS,
  PAYMENT_SCHEME_LABELS,
  buildNotaSummaryTitle,
  formatIdr,
  formatPaymentSchemes,
  getAccountFormatPrice,
  getSellableAccounts,
  resolveNotaLineItems,
  type CatalogPackage,
  type MediaAccount,
  type OrderNotaDraft,
} from './catalog.ts'
import type { TransactionFaqItem } from './homepage-faq.ts'

export type AssistantTab = 'AI_CHAT' | 'ADMIN_CHAT'
export type ChatSender = 'USER' | 'AI' | 'SYSTEM'

export interface AssistantTemplateChip {
  id: string
  label: string
  promptText: string
}

export interface AiChatMessage {
  id: string
  sender: ChatSender
  text: string
  timeLabel: string
  suggestAdminHandoff?: boolean
  source?: 'GEMINI' | 'FAQ_FALLBACK'
}

export interface InquiryChatMessage {
  id: string
  senderRole: 'CUSTOMER' | 'ADMIN' | 'SYSTEM'
  senderName: string
  text: string
  sentAt: string
  readByCustomer: boolean
  readByAdmin: boolean
}

export interface AdminInquiryItem {
  id: string
  conversationId?: string
  customerId?: string | null
  customerName?: string | null
  isRegisteredCustomer?: boolean
  contact: string
  packageContext: string | null
  message: string
  createdAtLabel: string
  status: 'WAITING_ADMIN' | 'RESOLVED'
  adminReply?: string | null
  resolvedAtLabel?: string | null
  unreadByAdminCount?: number
  unreadByCustomerCount?: number
  lastMessageAt?: string
  createdAt?: string
  messages?: InquiryChatMessage[]
}

export interface LocalAiReply {
  text: string
  suggestAdminHandoff: boolean
}

export const ASSISTANT_TEMPLATE_CHIPS: readonly AssistantTemplateChip[] = [
  {
    id: 'chip-allin',
    label: 'Paket All In & Satuan',
    promptText: 'Berapa harga Paket Hemat All In Feed/Reels, Instastory, dan tarif satuan 15 akun?',
  },
  {
    id: 'chip-visit',
    label: 'Paket Visit + Talent',
    promptText: 'Apa saja yang termasuk dalam Paket Visit + Talent Rp 2,5 juta?',
  },
  {
    id: 'chip-payment',
    label: 'Syarat DP & Invoice',
    promptText: 'Bagaimana ketentuan bayar Penuh, DP 50%, dan Invoice?',
  },
  {
    id: 'chip-region',
    label: 'Daftar 15 Akun Daerah',
    promptText: 'Akun media apa saja yang tersedia di Samarinda, Balikpapan, dan Kaltim?',
  },
]

export function formatCurrentClock(): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date())
}

export function buildDraftInquiryPrefill(
  draft: OrderNotaDraft,
  accounts: readonly MediaAccount[] = MEDIA_ACCOUNTS,
  packages: readonly CatalogPackage[] = CATALOG_PACKAGES,
): string {
  const lines = resolveNotaLineItems(draft.items, accounts, packages)
  const title = buildNotaSummaryTitle(draft.items, accounts, packages)
  const lineSummary = lines.map((line) => `${line.label} (${formatIdr(line.subtotalIdr)})`).join('; ')
  return `Halo Admin, saya ingin konsultasi / melanjutkan nota "${title}" [${lineSummary}] — Total ${formatIdr(draft.totalPriceIdr)}, skema ${PAYMENT_SCHEME_LABELS[draft.paymentScheme]}.`
}

function buildAccountDirectorySummary(accounts: readonly MediaAccount[]): LocalAiReply {
  const sellable = getSellableAccounts(accounts)
  const smd = sellable.filter((a) => a.regionCode === 'SAMARINDA').map((a) => a.handle)
  const bpn = sellable.filter((a) => a.regionCode === 'BALIKPAPAN').map((a) => a.handle)
  const wide = sellable.filter((a) => a.regionCode === 'KALTIM_KALIMANTAN').map((a) => a.handle)

  return {
    text: `Tersedia ${sellable.length} akun resmi siap dipesan (plus @hallopedia.id untuk mirroring TikTok Paket Visit):\n• Samarinda (${smd.length}): ${smd.join(', ')}\n• Balikpapan (${bpn.length}): ${bpn.join(', ')}\n• Kaltim & Kalimantan (${wide.length}): ${wide.join(', ')}`,
    suggestAdminHandoff: false,
  }
}

function findMatchingPackage(
  query: string,
  packages: readonly CatalogPackage[],
): CatalogPackage | null {
  for (const pkg of packages) {
    if (query.includes(pkg.sku.toLowerCase())) return pkg
  }
  if (/all\s*in\s*1.*(story|instastory)/.test(query)) return packages.find((p) => p.sku === 'HLP-AIS-01') ?? null
  if (/all\s*in\s*2.*(story|instastory)/.test(query)) return packages.find((p) => p.sku === 'HLP-AIS-02') ?? null
  if (/all\s*in\s*3/.test(query)) return packages.find((p) => p.sku === 'HLP-AIF-03') ?? null
  if (/all\s*in\s*2/.test(query)) return packages.find((p) => p.sku === 'HLP-AIF-02') ?? null
  if (/all\s*in\s*1/.test(query)) return packages.find((p) => p.sku === 'HLP-AIF-01') ?? null
  return null
}

export function resolveLocalAiReply(
  rawMessage: string,
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
  faqs: readonly TransactionFaqItem[],
): LocalAiReply {
  const query = rawMessage.trim().toLowerCase()
  if (!query) {
    return {
      text: 'Ketik pertanyaan atau klik salah satu template di bawah agar langsung masuk ke kolom ketik.',
      suggestAdminHandoff: false,
    }
  }

  // 1. Cek SKU / nama paket spesifik
  const matchedPkg = findMatchingPackage(query, packages)
  if (matchedPkg) {
    const schemeList = formatPaymentSchemes(matchedPkg.paymentSchemes)
    const bonus = matchedPkg.bonusMirroringNote ? ` + ${matchedPkg.bonusMirroringNote}` : ''
    return {
      text: `${matchedPkg.name} (${matchedPkg.sku}): Harga resmi ${formatIdr(matchedPkg.priceIdr)} untuk ${matchedPkg.requiredAccountCount} akun (${CONTENT_FORMAT_LABELS[matchedPkg.contentFormat]}${bonus}). Skema bayar: ${schemeList}.`,
      suggestAdminHandoff: false,
    }
  }

  // 2. Disambiguasi Collab vs Post Sendiri & Paket All In
  if (/(collab|kolaborasi|terpisah|post\s*sendiri|all\s*in)/.test(query)) {
    const allInFeed = packages.filter((p) => p.pricingStrategy === 'PICK_N_BUNDLE' && p.contentFormat === 'FEED_REELS')
    const allInStory = packages.filter((p) => p.pricingStrategy === 'PICK_N_BUNDLE' && p.contentFormat === 'INSTASTORY')
    const feedSummary = allInFeed.map((p) => `${p.requiredAccountCount} akun ${formatIdr(p.priceIdr)}`).join(' · ')
    const storySummary = allInStory.map((p) => `${p.requiredAccountCount} akun ${formatIdr(p.priceIdr)}`).join(' · ')
    return {
      text: `Paket Hemat All In bebas pilih akun — All In Feed/Reels bisa tayang Collab maupun Post Sendiri (${feedSummary}), sedangkan All In Instastory tayang masing-masing 24 jam di tiap akun terpilih (${storySummary}).\nJika pilih Collab pada 10 akun Feed/Reels, Admin membagi menjadi 2 klaster Collab (maks. 5 akun per post IG) tanpa biaya tambahan.`,
      suggestAdminHandoff: false,
    }
  }

  // 3. Ketentuan Pembayaran (Penuh, DP 50%, Invoice)
  if (/(bayar|pembayaran|dp|uang muka|invoice|midtrans|qris|lunas|cicil)/.test(query)) {
    const paymentFaq = faqs.find((item) => item.id === 'faq-dp-invoice')
    return {
      text: paymentFaq?.answer ?? 'Pembayaran Penuh 100%, DP 50%, dan Invoice resmi tersedia untuk seluruh paket (Satuan, All In, maupun Visit).',
      suggestAdminHandoff: false,
    }
  }

  // 4. Paket Visit + Talent
  const visitPkg = packages.find((p) => p.serviceType === 'VISIT_PRODUCTION')
  if (/(visit|kunjungan|liputan|syuting|talent|model|tiktok)/.test(query)) {
    if (visitPkg) {
      return {
        text: `${visitPkg.name} (${visitPkg.sku}) seharga ${formatIdr(visitPkg.priceIdr)}: produksi video lapangan dengan Talent/Model, tayang Instagram Reels & Instastory di 5 akun utama (${visitPkg.reachHeadline ?? '5 Akun'}) + ${visitPkg.bonusMirroringNote ?? 'Mirroring TikTok @hallopedia.id'}.`,
        suggestAdminHandoff: false,
      }
    }
  }

  // 5. Wilayah & Direktori 15 Akun Media
  if (/(samarinda|balikpapan|kaltim|kalimantan|daerah|wilayah|daftar\s*akun|akun\s*media|media\s*(apa|mana)|instagram\s*(apa|mana|resmi|hallopedia))/.test(query)) {
    return buildAccountDirectorySummary(accounts)
  }

  // 6. Pertanyaan tarif & harga umum (Feed/Reels, Instastory, All In, Visit)
  if (/(harga|biaya|tarif|paket|murah|mahal|berapa|estimasi|satuan|eceran|feed|reels|story|instastory)/.test(query)) {
    const sellable = getSellableAccounts(accounts)
    const feedPrices = sellable.map((a) => getAccountFormatPrice(a, 'FEED_REELS')).filter((v): v is number => v !== null)
    const storyPrices = sellable.map((a) => getAccountFormatPrice(a, 'INSTASTORY')).filter((v): v is number => v !== null)
    const minFeed = feedPrices.length ? Math.min(...feedPrices) : 0
    const maxFeed = feedPrices.length ? Math.max(...feedPrices) : 0
    const minStory = storyPrices.length ? Math.min(...storyPrices) : 0
    const maxStory = storyPrices.length ? Math.max(...storyPrices) : 0
    const allInFeedSummary = packages
      .filter((p) => p.pricingStrategy === 'PICK_N_BUNDLE' && p.contentFormat === 'FEED_REELS')
      .map((p) => `${formatIdr(p.priceIdr)} (${p.requiredAccountCount} akun)`)
      .join(', ')
    const allInStorySummary = packages
      .filter((p) => p.pricingStrategy === 'PICK_N_BUNDLE' && p.contentFormat === 'INSTASTORY')
      .map((p) => `${formatIdr(p.priceIdr)} (${p.requiredAccountCount} akun)`)
      .join(', ')
    return {
      text: `Daftar tarif resmi Hallopedia (${sellable.length} akun):\n• Satuan Feed/Reels: ${formatIdr(minFeed)} – ${formatIdr(maxFeed)} per akun.\n• Satuan Instastory: ${formatIdr(minStory)} – ${formatIdr(maxStory)} per akun.\n• All In Feed/Reels: ${allInFeedSummary || 'hubungi Admin'}.\n• All In Instastory: ${allInStorySummary || 'hubungi Admin'}.\n• Paket Visit + Talent: ${visitPkg ? formatIdr(visitPkg.priceIdr) : 'hubungi Admin'} (${visitPkg?.includedAccountIds.length ?? 5} akun + ${visitPkg?.bonusMirroringNote ?? 'Mirroring TikTok @hallopedia.id'}).\nAnda bisa gabungkan Feed + Story dalam 1 nota & 1 kali checkout di bagian Katalog.`,
      suggestAdminHandoff: false,
    }
  }

  // 7. Materi, Revisi, Jadwal & Peran AI vs Admin
  if (/(revisi|perbaikan|caption)/.test(query)) {
    const revFaq = faqs.find((item) => item.id === 'faq-revision-scope')
    if (revFaq) return { text: revFaq.answer, suggestAdminHandoff: false }
  }
  if (/(jadwal|tayang|kapan|jam)/.test(query)) {
    const schedFaq = faqs.find((item) => item.id === 'faq-schedule-tracking')
    if (schedFaq) return { text: schedFaq.answer, suggestAdminHandoff: false }
  }
  if (/(materi|brief|drive|format|video|foto)/.test(query)) {
    const matFaq = faqs.find((item) => item.id === 'faq-material-format')
    if (matFaq) return { text: matFaq.answer, suggestAdminHandoff: false }
  }

  return {
    text: 'Pertanyaan spesifik atau permintaan khusus lebih tepat dijawab langsung oleh tim kami. Kirim pertanyaan ini lewat tab Chat Admin agar segera dibalas Admin.',
    suggestAdminHandoff: true,
  }
}

const ADMIN_INQUIRY_STORAGE_KEY = 'hallopedia:admin-inquiries:v1'

export function isValidAdminInquiry(value: unknown): value is AdminInquiryItem {
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  return (
    typeof c.id === 'string' &&
    typeof c.contact === 'string' &&
    (c.packageContext === null || typeof c.packageContext === 'string') &&
    typeof c.message === 'string' &&
    typeof c.createdAtLabel === 'string' &&
    (c.status === 'WAITING_ADMIN' || c.status === 'RESOLVED')
  )
}

export function loadStoredAdminInquiries(): AdminInquiryItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw =
      window.localStorage.getItem(ADMIN_INQUIRY_STORAGE_KEY) ??
      window.sessionStorage.getItem(ADMIN_INQUIRY_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isValidAdminInquiry) : []
  } catch {
    return []
  }
}

export function persistAdminInquiries(items: readonly AdminInquiryItem[]): void {
  if (typeof window === 'undefined') return
  try {
    const serialized = JSON.stringify(items)
    window.localStorage.setItem(ADMIN_INQUIRY_STORAGE_KEY, serialized)
    window.sessionStorage.setItem(ADMIN_INQUIRY_STORAGE_KEY, serialized)
  } catch {
    // Abaikan jika private mode membatasi storage
  }
}
