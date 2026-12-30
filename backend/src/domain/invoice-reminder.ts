export const INVOICE_REMINDER_LEAD_DAYS = 3
export const DEFAULT_INVOICE_DUE_DAYS = 7

export type InvoiceReminderStage = 'UPCOMING' | 'H3' | 'H2' | 'H1' | 'DUE_TODAY' | 'OVERDUE'

export function getWitaDateIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0))
  return dt.toISOString().slice(0, 10)
}

export function diffIsoDays(targetIso: string, baseIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map(Number)
  const [by, bm, bd] = baseIso.split('-').map(Number)
  if (!ty || !tm || !td || !by || !bm || !bd) return 0
  const targetMs = Date.UTC(ty, tm - 1, td)
  const baseMs = Date.UTC(by, bm - 1, bd)
  return Math.round((targetMs - baseMs) / (24 * 60 * 60 * 1000))
}

export function formatIndonesianDateOnly(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)))
}

export function resolveDefaultInvoiceDueDate(createdAt: Date, now: Date = new Date()): string {
  const createdWita = getWitaDateIso(createdAt)
  const todayWita = getWitaDateIso(now)
  const plus7 = addDaysToIsoDate(createdWita, DEFAULT_INVOICE_DUE_DAYS)
  return plus7 >= todayWita ? plus7 : todayWita
}

export function classifyInvoiceDueStage(
  dueDateIso: string | null,
  todayWitaIso: string,
): {
  stage: InvoiceReminderStage
  daysUntilDue: number
  daysOverdue: number
} {
  if (!dueDateIso) {
    return { stage: 'UPCOMING', daysUntilDue: 999, daysOverdue: 0 }
  }
  const diff = diffIsoDays(dueDateIso, todayWitaIso)
  if (diff < 0) return { stage: 'OVERDUE', daysUntilDue: diff, daysOverdue: Math.abs(diff) }
  if (diff === 0) return { stage: 'DUE_TODAY', daysUntilDue: 0, daysOverdue: 0 }
  if (diff === 1) return { stage: 'H1', daysUntilDue: 1, daysOverdue: 0 }
  if (diff === 2) return { stage: 'H2', daysUntilDue: 2, daysOverdue: 0 }
  if (diff === 3) return { stage: 'H3', daysUntilDue: 3, daysOverdue: 0 }
  return { stage: 'UPCOMING', daysUntilDue: diff, daysOverdue: 0 }
}

export interface InvoiceReminderCopy {
  stage: InvoiceReminderStage
  chatText: string
  customerPushTitle: string
  customerPushBody: string
  notifyAdmin: boolean
  adminPushTitle: string | null
  adminPushBody: string | null
}

function formatIdrPlain(amountIdr: number): string {
  return `Rp ${Math.round(amountIdr).toLocaleString('id-ID')}`
}

export function buildInvoiceReminderCopy(params: {
  orderCode: string
  amountIdr: number
  dueDateIso: string | null
  todayWitaIso: string
  customNote?: string | null | undefined
}): InvoiceReminderCopy {
  const { stage, daysUntilDue, daysOverdue } = classifyInvoiceDueStage(
    params.dueDateIso,
    params.todayWitaIso,
  )
  const amountText = formatIdrPlain(params.amountIdr)
  const dueLabel = params.dueDateIso ? formatIndonesianDateOnly(params.dueDateIso) : 'sesuai kesepakatan'
  const extraNote = params.customNote?.trim() ? `\nCatatan Admin: ${params.customNote.trim()}` : ''

  if (stage === 'OVERDUE') {
    const overdueTag = `H+${daysOverdue}`
    return {
      stage,
      chatText: `[Tagihan Lewat Jatuh Tempo ${overdueTag}] Halo Kak, tagihan Invoice pesanan ${params.orderCode} sebesar ${amountText} telah melewati tanggal jatuh tempo (${dueLabel}). Mohon segera selesaikan pelunasan langsung melalui tombol "Bayar Tagihan Invoice" di halaman pesanan Anda.${extraNote}`,
      customerPushTitle: `Tagihan Invoice Lewat Jatuh Tempo (${overdueTag}) · Hallopedia`,
      customerPushBody: `Tagihan Invoice pesanan ${params.orderCode} telah melewati jatuh tempo. Buka pesanan untuk melunasi di aplikasi.`,
      notifyAdmin: true,
      adminPushTitle: `Invoice Lewat Jatuh Tempo (${overdueTag}) · Hallopedia`,
      adminPushBody: `Pesanan Invoice ${params.orderCode} telah melewati jatuh tempo (${overdueTag}). Tinjau atau hubungi pelanggan via WA.`,
    }
  }

  if (stage === 'DUE_TODAY') {
    return {
      stage,
      chatText: `[Jatuh Tempo Hari Ini] Halo Kak, tagihan Invoice pesanan ${params.orderCode} sebesar ${amountText} jatuh tempo HARI INI (${dueLabel}). Harap segera selesaikan pelunasan langsung melalui tombol "Bayar Tagihan Invoice" (Midtrans Snap) di halaman pesanan Anda.${extraNote}`,
      customerPushTitle: 'Tagihan Invoice Jatuh Tempo Hari Ini · Hallopedia',
      customerPushBody: `Tagihan Invoice pesanan ${params.orderCode} jatuh tempo hari ini. Klik untuk melunasi langsung di aplikasi.`,
      notifyAdmin: true,
      adminPushTitle: 'Invoice Jatuh Tempo Hari Ini · Hallopedia',
      adminPushBody: `Pesanan Invoice ${params.orderCode} jatuh tempo hari ini. Pantau pelunasan atau kirim pengingat WA.`,
    }
  }

  if (stage === 'H1') {
    return {
      stage,
      chatText: `[Pengingat Jatuh Tempo H-1] Halo Kak, tagihan Invoice pesanan ${params.orderCode} sebesar ${amountText} akan jatuh tempo BESOK (${dueLabel}). Anda dapat melunasi langsung lewat tombol "Bayar Tagihan Invoice" di halaman pesanan Anda.${extraNote}`,
      customerPushTitle: 'Pengingat Jatuh Tempo Besok (H-1) · Hallopedia',
      customerPushBody: `Tagihan Invoice pesanan ${params.orderCode} jatuh tempo besok. Klik untuk melihat & melunasi di aplikasi.`,
      notifyAdmin: false,
      adminPushTitle: null,
      adminPushBody: null,
    }
  }

  if (stage === 'H2' || stage === 'H3') {
    const label = stage === 'H2' ? 'H-2' : 'H-3'
    return {
      stage,
      chatText: `[Pengingat Jatuh Tempo ${label}] Halo Kak, tagihan Invoice pesanan ${params.orderCode} sebesar ${amountText} akan jatuh tempo ${daysUntilDue} hari lagi (${dueLabel}). Pelunasan dapat dilakukan kapan saja melalui tombol "Bayar Tagihan Invoice" di Portal Pelanggan.${extraNote}`,
      customerPushTitle: `Pengingat Jatuh Tempo ${label} · Hallopedia`,
      customerPushBody: `Tagihan Invoice pesanan ${params.orderCode} jatuh tempo ${daysUntilDue} hari lagi. Klik untuk melihat rincian tagihan.`,
      notifyAdmin: false,
      adminPushTitle: null,
      adminPushBody: null,
    }
  }

  return {
    stage,
    chatText: `[Pengingat Tagihan Invoice] Halo Kak, berikut pengingat tagihan Invoice pesanan ${params.orderCode} sebesar ${amountText} dengan jatuh tempo ${dueLabel}. Anda dapat melunasi langsung di sistem melalui tombol "Bayar Tagihan Invoice".${extraNote}`,
    customerPushTitle: 'Pengingat Tagihan Invoice · Hallopedia',
    customerPushBody: `Ada pengingat tagihan Invoice untuk pesanan ${params.orderCode}. Klik untuk melunasi di aplikasi.`,
    notifyAdmin: false,
    adminPushTitle: null,
    adminPushBody: null,
  }
}

