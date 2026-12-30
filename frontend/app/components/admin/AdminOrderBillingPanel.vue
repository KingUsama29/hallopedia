<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  Ban,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  Phone,
  ReceiptText,
} from '@lucide/vue'
import { useAppToast } from '~/composables/useAppToast'
import { buildWhatsappDirectUrl } from '~/data/admin-analytics'
import { getWitaIsoDate } from '~/data/admin-timeseries'
import { formatIdr, PAYMENT_SCHEME_LABELS } from '~/data/catalog'
import {
  addWitaDaysIso,
  buildAdminInvoiceWaReminderText,
  resolveDefaultInvoiceDueIso,
  resolveInvoiceDueState,
} from '~/data/invoice-paylater'
import { buildOrderPaymentMilestones, canCancelOrder } from '~/data/order-dashboard'
import { formatIndonesianFullDateTime, formatPaymentChannelLabel, type OrderRecord } from '~/data/orders'

const props = defineProps<{ order: OrderRecord }>()

const { approveOrderInvoice, settleOrderInvoice, sendOrderInvoiceReminder, rejectOrCancelOrder } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()

const todayIso = getWitaIsoDate(Date.now())
const invoiceDueDate = ref(resolveDefaultInvoiceDueIso(props.order.createdAt))
const isCancelConfirmOpen = ref(false)
const cancelReason = ref('')
const isSubmitting = ref(false)
const feedbackStatus = ref('')
const feedbackError = ref('')

const dueDatePresets = computed(() => [
  { label: 'Besok (H+1)', value: addWitaDaysIso(todayIso, 1) },
  { label: '+7 Hari (Default)', value: resolveDefaultInvoiceDueIso(props.order.createdAt) },
  { label: '+14 Hari', value: addWitaDaysIso(todayIso, 14) },
  { label: '+30 Hari', value: addWitaDaysIso(todayIso, 30) },
])

watch(
  () => props.order.id,
  () => {
    invoiceDueDate.value = resolveDefaultInvoiceDueIso(props.order.createdAt)
    isCancelConfirmOpen.value = false
    cancelReason.value = ''
    feedbackStatus.value = ''
    feedbackError.value = ''
  },
)

const milestones = computed(() => buildOrderPaymentMilestones(props.order))
const canAdminCancel = computed(() => canCancelOrder(props.order))
const invoiceSummary = computed(() =>
  props.order.paymentSummary.scheme === 'INVOICE' ? props.order.paymentSummary : null,
)
const invoiceDueState = computed(() => resolveInvoiceDueState(props.order))
const invoiceWaReminderUrl = computed(() =>
  invoiceSummary.value && invoiceSummary.value.approvalStatus === 'APPROVED' && invoiceSummary.value.remainingIdr > 0
    ? buildWhatsappDirectUrl(props.order.customerWhatsapp, buildAdminInvoiceWaReminderText(props.order))
    : null,
)
const lastChannelLabel = computed(() =>
  props.order.paymentSummary.lastChannel ? formatPaymentChannelLabel(props.order.paymentSummary.lastChannel) : null,
)
const isClosedOrder = computed(() => props.order.status === 'CANCELLED' || props.order.status === 'EXPIRED')

async function runAction(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, onOk: () => string) {
  if (isSubmitting.value) return
  feedbackStatus.value = ''
  feedbackError.value = ''
  isSubmitting.value = true
  try {
    const res = await fn()
    if (!res.ok) { feedbackError.value = res.error; toastError(res.error); return }
    feedbackStatus.value = onOk()
    toastSuccess(feedbackStatus.value)
  } finally {
    isSubmitting.value = false
  }
}

const handleApproveInvoice = () =>
  runAction(
    () => approveOrderInvoice(props.order.id, invoiceDueDate.value || null),
    () =>
      invoiceDueDate.value
        ? `Invoice resmi disetujui dengan jatuh tempo ${formatIndonesianFullDateTime(invoiceDueDate.value)}.`
        : 'Invoice resmi disetujui. Pelanggan kini dapat melengkapi brief & penjadwalan.',
  )

const handleSettleInvoice = () =>
  runAction(
    () => settleOrderInvoice(props.order.id),
    () => 'Pelunasan Invoice dicatat resmi. Status pembayaran kini LUNAS.',
  )

const handleSendInvoiceReminder = () =>
  runAction(
    () => sendOrderInvoiceReminder(props.order.id),
    () => 'Pengingat jatuh tempo terkirim ke Live Chat, Lonceng Notifikasi & Web Push pelanggan.',
  )

const handleRejectOrCancel = () =>
  runAction(
    () => rejectOrCancelOrder(props.order.id, cancelReason.value),
    () => {
      isCancelConfirmOpen.value = false
      cancelReason.value = ''
      return invoiceSummary.value
        ? 'Pengajuan Invoice ditolak/dibatalkan dan tercatat di jejak audit.'
        : 'Pesanan yang belum dibayar berhasil dibatalkan oleh Admin.'
    },
  )
</script>

<template>
  <section class="admin-card rounded-2xl p-5 sm:p-6">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--adm-border)] pb-3.5">
      <div>
        <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
          <ReceiptText class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
          <span>Skema {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}</span>
        </div>
        <h2 class="mt-1 mb-0 text-[17px] font-extrabold text-[var(--adm-text)]">
          Termin Pembayaran &amp; Verifikasi Keuangan
        </h2>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <span
          v-if="invoiceSummary"
          class="inline-flex items-center gap-1.5 rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 py-1 text-[10px] font-extrabold text-[var(--adm-text)] uppercase"
        >
          <Building2 class="h-3.5 w-3.5 text-[var(--adm-text-muted)]" :stroke-width="2" aria-hidden="true" />
          <span>
            {{
              order.status === 'CANCELLED'
                ? 'Invoice Dibatalkan'
                : order.status === 'EXPIRED'
                  ? 'Invoice Kedaluwarsa'
                  : invoiceSummary.approvalStatus === 'APPROVED'
                    ? 'Invoice Disetujui'
                    : invoiceSummary.approvalStatus === 'SETTLED'
                      ? 'Invoice Lunas'
                      : 'Menunggu Review'
            }}
          </span>
        </span>
        <span
          v-if="lastChannelLabel && (!invoiceSummary || invoiceSummary.approvalStatus === 'SETTLED')"
          class="inline-flex items-center gap-1.5 rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 py-1 text-[10px] font-bold text-[var(--adm-text)] uppercase"
        >
          <CreditCard class="h-3.5 w-3.5 text-[var(--adm-text-muted)]" :stroke-width="2" aria-hidden="true" />
          <span>{{ lastChannelLabel }}</span>
        </span>
      </div>
    </header>

    <div
      v-if="order.hasReconciliationFlag"
      role="alert"
      class="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/45 border-l-4 border-l-amber-600 bg-amber-500/10 px-3.5 py-3 text-[12px] text-[var(--adm-text)]"
    >
      <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" :stroke-width="2.1" aria-hidden="true" />
      <div>
        <div class="font-extrabold uppercase">Perhatian Rekonsiliasi Keuangan (Midtrans Terlambat)</div>
        <p class="mt-0.5 mb-0 text-[11px] leading-[1.5] text-[var(--adm-text-muted)]">
          Pembayaran Midtrans tercatat masuk setelah pesanan berstatus {{ order.status === 'EXPIRED' ? 'Kedaluwarsa' : 'Dibatalkan' }}. Status pesanan tidak diubah otomatis — harap koordinasikan pengembalian dana atau pembuatan ulang nota dengan pelanggan.
        </p>
      </div>
    </div>

    <div v-if="invoiceSummary" class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--adm-border)] pb-3 text-[12px] text-[var(--adm-text-muted)]">
      <div>Instansi: <strong class="text-[var(--adm-text)]">{{ invoiceSummary.companyName || order.brandName }}</strong></div>
      <div>Nomor PO: <strong class="text-[var(--adm-text)]">{{ invoiceSummary.poNumber || 'Tidak dicantumkan' }}</strong></div>
      <div v-if="invoiceSummary.invoiceDueAt" class="inline-flex items-center gap-1">
        <CalendarClock class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
        <span>Jatuh Tempo: <strong class="text-[var(--adm-text)]">{{ formatIndonesianFullDateTime(invoiceSummary.invoiceDueAt) }}</strong></span>
      </div>
      <span
        v-if="invoiceDueState && 'badgeLabel' in invoiceDueState"
        class="rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
        :class="
          invoiceDueState.kind === 'OVERDUE' || invoiceDueState.kind === 'DUE_TODAY'
            ? 'adm-badge-crimson'
            : invoiceDueState.kind === 'DUE_TOMORROW' || invoiceDueState.kind === 'DUE_SOON'
              ? 'adm-badge-amber'
              : 'adm-badge-neutral'
        "
      >
        {{ invoiceDueState.badgeLabel }}
      </span>
      <span v-if="(invoiceSummary.reminderCount ?? 0) > 0" class="text-[11px] font-semibold tabular-nums">
        Pengingat terkirim: {{ invoiceSummary.reminderCount }}x
      </span>
    </div>

    <div class="mt-4 grid gap-2.5 sm:grid-cols-2">
      <div
        v-for="item in milestones"
        :key="item.id"
        class="flex flex-col gap-2.5 rounded-xl border p-3.5 text-[12px] sm:flex-row sm:items-start sm:justify-between"
        :class="
          item.state === 'ACTIVE'
            ? 'border-l-4 border-l-[#ed3541] border-[var(--adm-border)] bg-[var(--adm-surface)]'
            : item.state === 'DONE'
              ? 'border-l-4 border-l-emerald-700 border-[var(--adm-border)] bg-[var(--adm-surface-muted)]'
              : 'border-[var(--adm-border)] bg-[var(--adm-surface-muted)]'
        "
      >
        <div class="min-w-0">
          <div class="flex items-start gap-1.5">
            <span class="mt-0.5 shrink-0 text-[10px] font-black text-[var(--adm-accent-text)] tabular-nums">{{ item.stepNumber }}</span>
            <span class="font-bold text-[var(--adm-text)]">{{ item.title }}</span>
          </div>
          <div class="mt-1 text-[11px] text-[var(--adm-text-muted)]">{{ item.detailLabel }}</div>
        </div>
        <div class="flex items-center justify-between gap-2 sm:block sm:shrink-0 sm:text-right">
          <div class="font-extrabold text-[var(--adm-text)] tabular-nums">{{ item.amountLabel }}</div>
          <span
            class="inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase sm:mt-1"
            :class="
              item.state === 'DONE'
                ? 'bg-emerald-800 text-white print:border print:border-black/35 print:bg-[#f6f5f2] print:text-[#0b0b0b]'
                : item.state === 'ACTIVE'
                  ? 'bg-[#c81e2b] text-white print:border print:border-black/35 print:bg-[#f6f5f2] print:text-[#0b0b0b]'
                  : 'border border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text-muted)]'
            "
          >
            {{ item.state === 'DONE' ? 'SELESAI' : item.state === 'ACTIVE' ? 'AKTIF' : item.state === 'EXPIRED' ? 'KEDALUWARSA' : item.state === 'CANCELLED' ? 'BATAL' : 'MENUNGGU' }}
          </span>
        </div>
      </div>
    </div>

    <div
      v-if="feedbackStatus"
      role="status"
      class="adm-badge-emerald mt-4 flex items-center gap-2 rounded-xl border border-l-4 border-l-emerald-700 px-3.5 py-2.5 text-[12px] font-semibold"
    >
      <CheckCircle2 class="h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
      <span>{{ feedbackStatus }}</span>
    </div>
    <div
      v-if="feedbackError"
      role="alert"
      class="adm-badge-crimson mt-4 rounded-xl border border-l-4 border-l-[#c81e2b] px-3.5 py-2.5 text-[12px] font-semibold"
    >
      {{ feedbackError }}
    </div>

    <div v-if="!isClosedOrder" class="no-print mt-4 space-y-4 border-t border-[var(--adm-border)] pt-4">
      <form
        v-if="invoiceSummary && invoiceSummary.approvalStatus === 'PENDING_REVIEW'"
        novalidate
        class="space-y-3"
        @submit.prevent="handleApproveInvoice"
      >
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="preset in dueDatePresets"
            :key="preset.label"
            type="button"
            class="min-h-[34px] cursor-pointer rounded-full border px-3 text-[10px] font-bold transition-colors max-lg:min-h-[44px]"
            :class="invoiceDueDate === preset.value ? 'border-transparent bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'border-[var(--adm-border)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] hover:border-[var(--adm-border-strong)]'"
            @click="invoiceDueDate = preset.value"
          >
            {{ preset.label }}
          </button>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <div class="w-full sm:w-auto">
            <label for="admin-invoice-due-date" class="mb-1 block text-[10px] font-bold tracking-[1.1px] text-[var(--adm-text-muted)] uppercase">
              Tanggal Jatuh Tempo Invoice (Default +7 Hari)
            </label>
            <input
              id="admin-invoice-due-date"
              v-model="invoiceDueDate"
              type="date"
              :min="todayIso"
              class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none sm:w-[220px]"
            />
          </div>
          <button
            type="submit"
            :disabled="isSubmitting"
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[11px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-wait disabled:opacity-60"
          >
            <FileCheck2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>{{ isSubmitting ? 'Menyimpan...' : 'Setujui Invoice & Buka Brief' }}</span>
          </button>
        </div>
      </form>

      <div v-else-if="invoiceSummary && invoiceSummary.remainingIdr > 0" class="space-y-2.5">
        <p class="m-0 text-[12px] text-[var(--adm-text-muted)]">
          Pelanggan dapat melunasi langsung via Midtrans Snap. Sistem otomatis mengirim pengingat harian mulai H-3 hingga lunas; gunakan tombol di bawah untuk pengingat manual atau konfirmasi transfer bendahara.
        </p>
        <div class="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            :disabled="isSubmitting"
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-wait disabled:opacity-60"
            @click="handleSendInvoiceReminder"
          >
            <BellRing class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>{{ isSubmitting ? 'Mengirim...' : 'Kirim Pengingat Sistem' }}</span>
          </button>
          <a
            v-if="invoiceWaReminderUrl"
            :href="invoiceWaReminderUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-4 text-[11px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)]"
          >
            <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Ingatkan via WA</span>
          </a>
          <button
            type="button"
            :disabled="isSubmitting"
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-4 text-[11px] font-extrabold text-[var(--adm-pill-active-text)] transition-colors hover:bg-emerald-800 hover:text-white disabled:cursor-wait disabled:opacity-60"
            @click="handleSettleInvoice"
          >
            <CheckCircle2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>{{ isSubmitting ? 'Memproses...' : `Konfirmasi Lunas Manual (${formatIdr(invoiceSummary.remainingIdr)})` }}</span>
          </button>
        </div>
      </div>

      <div v-if="canAdminCancel">
        <button
          v-if="!isCancelConfirmOpen"
          type="button"
          :disabled="isSubmitting"
          class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text-muted)] transition-colors hover:border-[#c81e2b] hover:text-[var(--adm-accent-text)] disabled:opacity-60 max-lg:min-h-[44px]"
          @click="isCancelConfirmOpen = true"
        >
          <Ban class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>{{ invoiceSummary ? 'Tolak / Batalkan Pengajuan Invoice' : 'Batalkan Pesanan Belum Dibayar' }}</span>
        </button>

        <div v-else class="rounded-xl border border-[#c81e2b]/40 bg-[var(--adm-surface-muted)] p-4">
          <label for="admin-cancel-reason" class="block text-[10px] font-bold tracking-[1.1px] text-[var(--adm-text)] uppercase">
            Alasan Penolakan / Pembatalan (Minimal 10 Karakter · Tercatat di Audit &amp; Chat)
          </label>
          <input
            id="admin-cancel-reason"
            v-model="cancelReason"
            type="text"
            minlength="10"
            maxlength="240"
            placeholder="Contoh: Nomor PO tidak sesuai atau permintaan pembatalan dari PIC via WA"
            class="mt-2 min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3 text-[12px] text-[var(--adm-text)] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
          />
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              :disabled="isSubmitting"
              class="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541] disabled:cursor-wait disabled:opacity-60"
              @click="handleRejectOrCancel"
            >
              {{ isSubmitting ? 'Memproses...' : 'Konfirmasi Batalkan' }}
            </button>
            <button
              type="button"
              :disabled="isSubmitting"
              class="min-h-[44px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[11px] font-bold text-[var(--adm-text)]"
              @click="isCancelConfirmOpen = false"
            >
              Kembali
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
