<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowRight, Ban, Building2, CheckCircle2, Clock, CreditCard, Printer, ReceiptText, RotateCcw } from '@lucide/vue'
import { useAppToast } from '~/composables/useAppToast'
import { useCatalogData } from '~/composables/useCatalogData'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { PAYMENT_SCHEME_LABELS, formatIdr } from '~/data/catalog'
import { buildOrderPaymentMilestones, canCancelOrder } from '~/data/order-dashboard'
import {
  ORDER_PAYMENT_EXPIRY_HOURS,
  formatIndonesianFullDateTime,
  formatPaymentChannelLabel,
  formatRemainingPaymentWindow,
  formatWitaExpiryTimestamp,
  resolveEffectivePaymentExpiryIso,
  type OrderRecord,
} from '~/data/orders'

const props = defineProps<{
  order: OrderRecord
}>()

const emit = defineEmits<{
  openPayment: []
}>()

const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { cancelCustomerOrder, recreateDraftFromOrder } = useOrderPortal()
const { toastSuccess, toastError } = useAppToast()

const isCancelConfirmOpen = ref(false)
const cancelReason = ref('')
const actionError = ref('')
const actionSuccess = ref('')
const nowMs = ref(Date.now())
let tickTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  tickTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 60_000)
})

onBeforeUnmount(() => {
  if (tickTimer) clearInterval(tickTimer)
})

const milestones = computed(() => buildOrderPaymentMilestones(props.order))
const canCancel = computed(() => canCancelOrder(props.order))
const isClosedOrder = computed(() => props.order.status === 'CANCELLED' || props.order.status === 'EXPIRED')
const expiryIso = computed(() => resolveEffectivePaymentExpiryIso(props.order))
const expiryTimestampLabel = computed(() => formatWitaExpiryTimestamp(expiryIso.value))
const remainingWindow = computed(() => formatRemainingPaymentWindow(expiryIso.value, nowMs.value))
const invoiceSummary = computed(() =>
  props.order.paymentSummary.scheme === 'INVOICE' ? props.order.paymentSummary : null,
)
const invoiceDueDateLabel = computed(() =>
  invoiceSummary.value?.invoiceDueAt
    ? formatIndonesianFullDateTime(invoiceSummary.value.invoiceDueAt)
    : null,
)
const canPayMidtrans = computed(
  () =>
    !isClosedOrder.value &&
    props.order.paymentSummary.scheme !== 'INVOICE' &&
    props.order.paymentSummary.remainingIdr > 0 &&
    !remainingWindow.value?.isExpired,
)
const isFullySettledDp = computed(
  () => props.order.paymentSummary.scheme === 'DP' && props.order.paymentSummary.remainingIdr === 0,
)

watch(
  () => props.order.id,
  () => {
    isCancelConfirmOpen.value = false
    cancelReason.value = ''
    actionError.value = ''
    actionSuccess.value = ''
  },
)

function handlePrintReceipt() {
  if (!import.meta.client) return
  window.print()
}

async function handleConfirmCancel() {
  actionError.value = ''
  actionSuccess.value = ''
  const res = await cancelCustomerOrder(props.order.id, cancelReason.value)
  if (!res.ok) {
    actionError.value = res.error
    toastError(res.error)
    return
  }
  isCancelConfirmOpen.value = false
  cancelReason.value = ''
  actionSuccess.value = 'Pesanan dibatalkan sebelum pembayaran diproses.'
  toastSuccess(actionSuccess.value)
}

async function handleRecreateNota() {
  actionError.value = ''
  actionSuccess.value = ''
  await hydrateCatalogOverrides(true)
  const res = await recreateDraftFromOrder(props.order.id, accounts.value, packages.value)
  if (!res.ok) {
    actionError.value = res.error
    toastError(res.error)
    return
  }
  await navigateTo('/checkout')
}
</script>

<template>
  <section class="portal-card p-5 sm:p-6" aria-labelledby="billing-card-title">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] pb-3.5">
      <div>
        <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[#525252] uppercase">
          <ReceiptText class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>Skema {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}</span>
        </div>
        <h2 id="billing-card-title" class="mt-1 mb-0 text-[18px] font-extrabold text-[#0b0b0b]">
          Rincian Pembayaran, Termin &amp; Bukti Tagihan
        </h2>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="isFullySettledDp"
          class="inline-flex items-center gap-1 rounded-full bg-[#ecfdf5] px-3 py-1 text-[11px] font-bold text-[#064e3b]"
        >
          <CheckCircle2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>DP + Lunas 100%</span>
        </span>
        <button
          v-if="!isClosedOrder"
          type="button"
          class="no-print inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-black/15 bg-[#f4f3ef] px-4 py-2 text-[12px] font-bold text-[#0b0b0b] transition-colors hover:border-[#0b0b0b] hover:bg-[#0b0b0b] hover:text-white max-lg:min-h-[44px]"
          @click="handlePrintReceipt"
        >
          <Printer class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Cetak Bukti Pesanan</span>
        </button>
      </div>
    </header>

    <div class="portal-card-muted mt-4 grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 sm:divide-x sm:divide-black/10">
      <div class="min-w-0">
        <div class="text-[11px] font-semibold text-[#525252]">Total Nilai Paket</div>
        <div class="mt-1 truncate text-[17px] font-black text-[#0b0b0b] tabular-nums">
          {{ formatIdr(order.paymentSummary.totalIdr) }}
        </div>
      </div>
      <div class="min-w-0 sm:pl-4">
        <div class="text-[11px] font-semibold text-[#525252]">Sudah Terbayar</div>
        <div class="mt-1 truncate text-[17px] font-black text-[#047857] tabular-nums">
          {{ formatIdr(order.paymentSummary.paidIdr) }}
        </div>
      </div>
      <div class="min-w-0 sm:pl-4">
        <div class="text-[11px] font-semibold text-[#525252]">Sisa Tagihan</div>
        <div
          class="mt-1 truncate text-[17px] font-black tabular-nums"
          :class="order.paymentSummary.remainingIdr > 0 && !isClosedOrder ? 'text-[#c81e2b]' : 'text-[#0b0b0b]'"
        >
          {{ formatIdr(isClosedOrder ? 0 : order.paymentSummary.remainingIdr) }}
        </div>
      </div>
    </div>

    <p
      v-if="order.paymentSummary.scheme !== 'INVOICE' && order.paymentSummary.lastChannel"
      class="mt-3 mb-0 inline-flex items-center gap-1.5 text-[12px] text-[#525252]"
    >
      <CreditCard class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
      <span>Kanal transaksi terakhir: <strong class="text-[#0b0b0b]">{{ formatPaymentChannelLabel(order.paymentSummary.lastChannel) }}</strong></span>
    </p>

    <!-- Batas Bayar 12 Jam -->
    <div
      v-if="expiryTimestampLabel && remainingWindow && !remainingWindow.isExpired"
      role="status"
      class="mt-4 rounded-xl border border-black/10 border-l-4 border-l-[#c81e2b] bg-[#f4f3ef] px-4 py-3.5 text-[13px] text-[#0b0b0b]"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1.5 font-bold">
          <Clock class="h-4 w-4 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>Batas Bayar {{ ORDER_PAYMENT_EXPIRY_HOURS }} Jam: {{ expiryTimestampLabel }}</span>
        </span>
        <span
          class="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums"
          :class="remainingWindow.isUrgent ? 'bg-[#c81e2b] text-white print:border print:border-black/30 print:bg-white print:text-[#0b0b0b]' : 'border border-black/15 bg-white text-[#0b0b0b]'"
        >
          {{ remainingWindow.label }}
        </span>
      </div>
      <p class="mt-1.5 mb-0 text-[12px] leading-[1.55] text-[#525252]">
        Slot jadwal tayang &amp; tim Visit baru terkunci setelah pembayaran terkonfirmasi. Bila batas terlewati, pesanan otomatis kedaluwarsa.
      </p>
    </div>

    <!-- Pemulihan Pesanan Kedaluwarsa -->
    <div
      v-else-if="order.status === 'EXPIRED'"
      role="status"
      class="no-print mt-4 rounded-xl border border-white/15 bg-[#0b0b0b] p-5 text-white"
    >
      <div class="text-[12px] font-extrabold text-[#ff6b74]">
        Pesanan Kedaluwarsa (Batas {{ ORDER_PAYMENT_EXPIRY_HOURS }} Jam Terlewati)
      </div>
      <p class="mt-1.5 mb-3.5 text-[13px] leading-[1.6] text-[#d4d4dc]">
        Tagihan ini sudah tidak dapat dibayar. Anda dapat langsung memuat ulang komposisi akun &amp; paket yang sama ke nota baru dengan tarif katalog terbaru.
      </p>
      <button
        type="button"
        class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
        @click="handleRecreateNota"
      >
        <RotateCcw class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        <span>Buat Ulang Nota Ini</span>
      </button>
    </div>

    <!-- Milestone Pembayaran -->
    <div class="mt-4 grid gap-3 sm:grid-cols-2">
      <div
        v-for="item in milestones"
        :key="item.id"
        class="flex flex-col justify-between gap-2.5 rounded-xl border p-4 text-[13px]"
        :class="
          item.state === 'ACTIVE'
            ? 'border-black/10 border-l-4 border-l-[#c81e2b] bg-white'
            : item.state === 'DONE'
              ? 'border-black/10 border-l-4 border-l-[#047857] bg-[#f4f3ef]'
              : 'border-black/10 bg-[#f4f3ef]'
        "
      >
        <div class="min-w-0">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-black text-[#b81d28] tabular-nums">Tahap {{ item.stepNumber }}</span>
            <span
              class="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
              :class="
                item.state === 'DONE'
                  ? 'bg-[#047857] text-white print:border print:border-black/30 print:bg-[#f4f3ef] print:text-[#0b0b0b]'
                  : item.state === 'ACTIVE'
                    ? 'bg-[#c81e2b] text-white print:border print:border-black/30 print:bg-[#f4f3ef] print:text-[#0b0b0b]'
                    : 'border border-black/15 bg-white text-[#525252]'
              "
            >
              {{ item.state === 'DONE' ? 'Selesai' : item.state === 'ACTIVE' ? 'Aktif' : item.state === 'EXPIRED' ? 'Kedaluwarsa' : item.state === 'CANCELLED' ? 'Batal' : 'Menunggu' }}
            </span>
          </div>
          <div class="mt-1.5 font-extrabold text-[#0b0b0b]">{{ item.title }}</div>
          <div class="mt-0.5 text-[12px] text-[#525252]">{{ item.detailLabel }}</div>
        </div>
        <div class="border-t border-black/[0.07] pt-2 text-[15px] font-black text-[#0b0b0b] tabular-nums">
          {{ item.amountLabel }}
        </div>
      </div>
    </div>

    <!-- Aksi Bayar / Pelunasan DP -->
    <div v-if="canPayMidtrans" class="no-print mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.08] pt-4">
      <div class="text-[13px] text-[#525252]">
        <template v-if="order.paymentSummary.paidIdr > 0">
          Pelunasan sisa DP disarankan sebelum jadwal tayang dikonfirmasi final.
        </template>
        <template v-else>
          Selesaikan pembayaran agar formulir brief &amp; penjadwalan segera terbuka.
        </template>
      </div>
      <button
        type="button"
        class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
        @click="emit('openPayment')"
      >
        <CreditCard class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        <span>{{ order.paymentSummary.paidIdr > 0 ? `Lunasi Sisa DP (${formatIdr(order.paymentSummary.remainingIdr)})` : 'Bayar Sekarang' }}</span>
        <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
      </button>
    </div>

    <!-- Panduan Pelunasan Skema Invoice Resmi B2B -->
    <div
      v-if="invoiceSummary && !isClosedOrder && invoiceSummary.remainingIdr > 0"
      class="no-print mt-4 rounded-xl border border-black/10 border-l-4 border-l-[#0b0b0b] bg-[#f4f3ef] p-4 text-[13px]"
    >
      <template v-if="invoiceSummary.approvalStatus === 'PENDING_REVIEW'">
        <div class="inline-flex items-center gap-1.5 font-extrabold text-[#0b0b0b]">
          <Building2 class="h-4 w-4 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>Menunggu Verifikasi Invoice Admin Keuangan</span>
        </div>
        <p class="mt-1.5 mb-0 text-[13px] leading-[1.6] text-[#404040]">
          Pengajuan Invoice atas nama <strong class="text-[#0b0b0b]">{{ invoiceSummary.companyName }}</strong> sedang ditinjau tim PT Hallopedia. Setelah disetujui, formulir brief &amp; penjadwalan langsung terbuka.
        </p>
      </template>

      <template v-else>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 font-extrabold text-[#0b0b0b]">
            <Building2 class="h-4 w-4 text-[#047857]" :stroke-width="2" aria-hidden="true" />
            <span>Cara Pelunasan Invoice Resmi (Transfer Bank · Rp 0 Biaya Gateway)</span>
          </span>
          <span v-if="invoiceDueDateLabel" class="rounded-full border border-black/15 bg-white px-3 py-0.5 text-[11px] font-bold text-[#0b0b0b]">
            Jatuh Tempo: {{ invoiceDueDateLabel }}
          </span>
        </div>
        <ol class="mt-2.5 mb-0 space-y-1.5 pl-5 text-[13px] leading-[1.6] text-[#404040]">
          <li>Klik <strong class="text-[#0b0b0b]">Cetak Bukti Pesanan</strong> di kanan atas sebagai dokumen tagihan/PO resmi sebesar <strong class="text-[#0b0b0b]">{{ formatIdr(invoiceSummary.remainingIdr) }}</strong>.</li>
          <li>Lakukan transfer langsung ke rekening bank resmi PT Hallopedia sesuai termin jatuh tempo.</li>
          <li>Kirimkan bukti transfer melalui panel <strong class="text-[#0b0b0b]">Live Chat Admin</strong> agar Admin Keuangan segera menandai tagihan <strong class="text-[#0b0b0b]">Lunas 100%</strong>.</li>
        </ol>
      </template>
    </div>

    <!-- Pembatalan Aman Order Belum Dibayar -->
    <div v-if="canCancel" class="no-print mt-4 border-t border-black/[0.08] pt-4">
      <div v-if="!isCancelConfirmOpen" class="flex flex-wrap items-center justify-between gap-3">
        <span class="text-[13px] text-[#525252]">
          Berubah rencana? Pesanan yang belum dibayar dapat dibatalkan kapan saja.
        </span>
        <button
          type="button"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full border border-black/15 bg-white px-4 py-2 text-[12px] font-bold text-[#525252] transition-colors hover:border-[#c81e2b] hover:text-[#b81d28] max-lg:min-h-[44px]"
          @click="isCancelConfirmOpen = true"
        >
          <Ban class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Batalkan Pesanan</span>
        </button>
      </div>

      <div v-else class="rounded-xl border border-[#c81e2b]/35 bg-[#f4f3ef] p-4">
        <label for="cancel-reason-input" class="block text-[12px] font-bold text-[#0b0b0b]">
          Konfirmasi Pembatalan Pesanan {{ order.orderCode }}
        </label>
        <input
          id="cancel-reason-input"
          v-model="cancelReason"
          name="cancelReason"
          type="text"
          maxlength="240"
          placeholder="Alasan pembatalan (opsional, misal ganti paket lain)"
          class="portal-input mt-2"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-[42px] cursor-pointer rounded-full bg-[#c81e2b] px-4 py-2 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] max-lg:min-h-[44px]"
            @click="handleConfirmCancel"
          >
            Konfirmasi Batalkan
          </button>
          <button
            type="button"
            class="min-h-[42px] cursor-pointer rounded-full border border-black/15 bg-white px-4 py-2 text-[12px] font-bold text-[#0b0b0b] max-lg:min-h-[44px]"
            @click="isCancelConfirmOpen = false"
          >
            Kembali
          </button>
        </div>
      </div>
    </div>

    <p v-if="actionError" role="alert" class="mt-3 mb-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-2.5 text-[13px] font-semibold text-[#8f141e]">
      {{ actionError }}
    </p>
    <p v-if="actionSuccess" role="status" class="mt-3 mb-0 rounded-xl border border-emerald-700/25 border-l-4 border-l-[#047857] bg-[#ecfdf5] px-4 py-2.5 text-[13px] font-semibold text-[#064e3b]">
      {{ actionSuccess }}
    </p>
  </section>
</template>
