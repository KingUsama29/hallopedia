import { formatIdr } from './catalog.ts'
import { formatIndonesianFullDateTime, type OrderRecord } from './order-types.ts'

export type InvoiceDueState =
  | { kind: 'PENDING_REVIEW' }
  | { kind: 'SETTLED' }
  | { kind: 'NO_DUE_DATE' }
  | { kind: 'UPCOMING'; daysUntilDue: number; dueDateLabel: string; badgeLabel: string }
  | { kind: 'DUE_SOON'; daysUntilDue: number; dueDateLabel: string; badgeLabel: string }
  | { kind: 'DUE_TOMORROW'; daysUntilDue: 1; dueDateLabel: string; badgeLabel: 'Jatuh Tempo Besok (H-1)' }
  | { kind: 'DUE_TODAY'; daysUntilDue: 0; dueDateLabel: string; badgeLabel: 'Jatuh Tempo Hari Ini!' }
  | { kind: 'OVERDUE'; daysOverdue: number; dueDateLabel: string; badgeLabel: string }

export function getWitaTodayIsoDate(nowMs: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Makassar',
  }).formatToParts(new Date(nowMs))
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const m = parts.find((p) => p.type === 'month')?.value ?? '01'
  const d = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${d}`
}

export function addWitaDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  if (!y || !m || !d) return baseIso
  return new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0)).toISOString().slice(0, 10)
}

function diffIsoDays(targetIso: string, baseIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map(Number)
  const [by, bm, bd] = baseIso.split('-').map(Number)
  if (!ty || !tm || !td || !by || !bm || !bd) return 0
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(by, bm - 1, bd)) / 86_400_000)
}

export function resolveDefaultInvoiceDueIso(
  createdAtIso: string,
  nowMs: number = Date.now(),
): string {
  const todayWita = getWitaTodayIsoDate(nowMs)
  const parsed = Date.parse(createdAtIso)
  const createdWita = Number.isNaN(parsed) ? todayWita : getWitaTodayIsoDate(parsed)
  const plus7 = addWitaDaysIso(createdWita, 7)
  return plus7 >= todayWita ? plus7 : todayWita
}

export function canPayInvoiceOnline(order: OrderRecord): boolean {
  if (order.status === 'CANCELLED' || order.status === 'EXPIRED') return false
  if (order.paymentSummary.scheme !== 'INVOICE') return false
  return order.paymentSummary.approvalStatus === 'APPROVED' && order.paymentSummary.remainingIdr > 0
}

export function resolveInvoiceDueState(
  order: Pick<OrderRecord, 'paymentSummary' | 'status'>,
  nowMs: number = Date.now(),
): InvoiceDueState | null {
  if (order.paymentSummary.scheme !== 'INVOICE') return null
  if (order.status === 'CANCELLED' || order.status === 'EXPIRED') return null
  if (order.paymentSummary.approvalStatus === 'SETTLED' || order.paymentSummary.remainingIdr <= 0) {
    return { kind: 'SETTLED' }
  }
  if (order.paymentSummary.approvalStatus !== 'APPROVED') {
    return { kind: 'PENDING_REVIEW' }
  }
  const dueIso = order.paymentSummary.invoiceDueAt ?? null
  if (!dueIso) {
    return { kind: 'NO_DUE_DATE' }
  }
  const dueDateLabel = formatIndonesianFullDateTime(dueIso) ?? dueIso
  const diff = diffIsoDays(dueIso, getWitaTodayIsoDate(nowMs))
  if (diff < 0) {
    const daysOverdue = Math.abs(diff)
    return {
      kind: 'OVERDUE',
      daysOverdue,
      dueDateLabel,
      badgeLabel: `Lewat Jatuh Tempo (H+${daysOverdue})`,
    }
  }
  if (diff === 0) {
    return { kind: 'DUE_TODAY', daysUntilDue: 0, dueDateLabel, badgeLabel: 'Jatuh Tempo Hari Ini!' }
  }
  if (diff === 1) {
    return { kind: 'DUE_TOMORROW', daysUntilDue: 1, dueDateLabel, badgeLabel: 'Jatuh Tempo Besok (H-1)' }
  }
  if (diff <= 3) {
    return {
      kind: 'DUE_SOON',
      daysUntilDue: diff,
      dueDateLabel,
      badgeLabel: `Jatuh Tempo H-${diff} (${diff} hari lagi)`,
    }
  }
  return {
    kind: 'UPCOMING',
    daysUntilDue: diff,
    dueDateLabel,
    badgeLabel: `Jatuh Tempo ${diff} hari lagi`,
  }
}

export function buildAdminInvoiceWaReminderText(
  order: OrderRecord,
  nowMs: number = Date.now(),
): string {
  const company =
    order.paymentSummary.scheme === 'INVOICE'
      ? order.paymentSummary.companyName || order.brandName
      : order.brandName
  const remaining = formatIdr(order.paymentSummary.remainingIdr)
  const state = resolveInvoiceDueState(order, nowMs)
  if (state?.kind === 'OVERDUE') {
    return `Halo Kak ${order.customerName} (${company}), kami dari Admin Keuangan PT Hallopedia mengingatkan tagihan Invoice pesanan ${order.orderCode} sebesar ${remaining} telah melewati tanggal jatuh tempo (${state.dueDateLabel}). Mohon kesediaannya untuk melunasi langsung melalui tombol "Bayar Tagihan Invoice" di Portal Pelanggan Hallopedia. Terima kasih.`
  }
  if (state?.kind === 'DUE_TODAY') {
    return `Halo Kak ${order.customerName} (${company}), kami dari Admin Keuangan PT Hallopedia mengingatkan tagihan Invoice pesanan ${order.orderCode} sebesar ${remaining} jatuh tempo HARI INI (${state.dueDateLabel}). Pelunasan dapat dilakukan langsung melalui tombol "Bayar Tagihan Invoice" di Portal Pelanggan Hallopedia. Terima kasih.`
  }
  if (state?.kind === 'DUE_TOMORROW' || state?.kind === 'DUE_SOON' || state?.kind === 'UPCOMING') {
    return `Halo Kak ${order.customerName} (${company}), kami dari Admin Keuangan PT Hallopedia mengingatkan tagihan Invoice pesanan ${order.orderCode} sebesar ${remaining} akan jatuh tempo pada ${state.dueDateLabel}. Anda dapat melunasi kapan saja langsung melalui tombol "Bayar Tagihan Invoice" di Portal Pelanggan Hallopedia. Terima kasih.`
  }
  return `Halo Kak ${order.customerName} (${company}), kami dari Admin Keuangan PT Hallopedia menindaklanjuti tagihan Invoice pesanan ${order.orderCode} sebesar ${remaining}. Pelunasan dapat dilakukan langsung melalui Portal Pelanggan Hallopedia. Terima kasih.`
}

