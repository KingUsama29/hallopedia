<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
    return
  }
  isCancelConfirmOpen.value = false
  cancelReason.value = ''
  actionSuccess.value = 'Pesanan dibatalkan sebelum pembayaran diproses.'
}

async function handleRecreateNota() {
  actionError.value = ''
  actionSuccess.value = ''
  await hydrateCatalogOverrides(true)
  const res = await recreateDraftFromOrder(props.order.id, accounts.value, packages.value)
  if (!res.ok) {
    actionError.value = res.error
    return
  }
  await navigateTo('/checkout')
}
</script>

<template>
  <section class="border border-black/15 bg-white p-6" aria-labelledby="billing-card-title">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-3">
      <div>
        <div class="text-[9px] font-bold tracking-[1.6px] text-[#525252] uppercase">
          SKEMA {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}
        </div>
        <h2 id="billing-card-title" class="mt-1 mb-0 text-[14px] font-extrabold tracking-[-0.02em] text-[#0b0b0b] uppercase">
          RINCIAN PEMBAYARAN, TERMIN &amp; BUKTI TAGIHAN
        </h2>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="isFullySettledDp"
          class="bg-[#0b0b0b] px-2.5 py-1 text-[9px] font-bold tracking-[1.2px] text-white uppercase"
        >
          DP + PELUNASAN 100%
        </span>
        <button
          type="button"
          class="no-print min-h-[40px] cursor-pointer border border-black/20 bg-[#f6f5f2] px-3.5 py-2 text-[10px] font-bold tracking-[1.2px] text-[#0b0b0b] uppercase transition-colors hover:border-[#0b0b0b] hover:bg-[#0b0b0b] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
          @click="handlePrintReceipt"
        >
          CETAK BUKTI PESANAN
        </button>
      </div>
    </div>

    <div class="mt-4 grid grid-cols-1 gap-3 border border-black/10 bg-[#f6f5f2] p-4 sm:grid-cols-3 sm:divide-x sm:divide-black/10">
      <div class="min-w-0">
        <div class="text-[9px] font-bold tracking-[1.4px] text-[#525252] uppercase">TOTAL NILAI PAKET</div>
        <div class="mt-1 truncate text-[clamp(15px,2vw,17px)] font-black text-[#0b0b0b] tabular-nums">
          {{ formatIdr(order.paymentSummary.totalIdr) }}
        </div>
      </div>
      <div class="min-w-0 sm:pl-3">
        <div class="text-[9px] font-bold tracking-[1.4px] text-[#525252] uppercase">SUDAH TERBAYAR</div>
        <div class="mt-1 truncate text-[clamp(15px,2vw,17px)] font-black text-[#0b0b0b] tabular-nums">
          {{ formatIdr(order.paymentSummary.paidIdr) }}
        </div>
      </div>
      <div class="min-w-0 sm:pl-3">
        <div class="text-[9px] font-bold tracking-[1.4px] text-[#525252] uppercase">SISA TAGIHAN</div>
        <div
          class="mt-1 truncate text-[clamp(15px,2vw,17px)] font-black tabular-nums"
          :class="order.paymentSummary.remainingIdr > 0 && !isClosedOrder ? 'text-[#b81d28]' : 'text-[#0b0b0b]'"
        >
          {{ formatIdr(isClosedOrder ? 0 : order.paymentSummary.remainingIdr) }}
        </div>
      </div>
    </div>

    <p
      v-if="order.paymentSummary.scheme !== 'INVOICE' && order.paymentSummary.lastChannel"
      class="mt-3 mb-0 text-[11px] text-[#525252]"
    >
      Kanal transaksi terakhir: <strong class="text-[#0b0b0b]">{{ formatPaymentChannelLabel(order.paymentSummary.lastChannel) }}</strong>
    </p>

    <!-- Info Batas Bayar 12 Jam (Khusus PENDING_PAYMENT Midtrans) -->
    <div
      v-if="expiryTimestampLabel && remainingWindow && !remainingWindow.isExpired"
      role="status"
      class="mt-4 border-l-2 border-[#0b0b0b] bg-[#f6f5f2] px-4 py-3 text-[12px] text-[#0b0b0b]"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-bold">Batas Bayar {{ ORDER_PAYMENT_EXPIRY_HOURS }} Jam: {{ expiryTimestampLabel }}</span>
        <span
          class="px-2 py-0.5 text-[10px] font-bold tracking-[1px] uppercase tabular-nums"
          :class="remainingWindow.isUrgent ? 'bg-[#c81e2b] text-white' : 'border border-black/20 bg-white text-[#0b0b0b]'"
        >
          {{ remainingWindow.label }}
        </span>
      </div>
      <p class="mt-1 mb-0 text-[11px] leading-[1.5] text-[#525252]">
        Slot jadwal tayang &amp; tim Visit baru terkunci setelah pembayaran terkonfirmasi. Bila batas terlewati, pesanan otomatis kedaluwarsa.
      </p>
    </div>

    <!-- Pemulihan Pesanan Kedaluwarsa (Zero-Trust Re-Pricing) -->
    <div
      v-else-if="order.status === 'EXPIRED'"
      role="status"
      class="no-print mt-4 border border-[#292929] bg-[#0b0b0b] p-4 text-white"
    >
      <div class="text-[10px] font-bold tracking-[1.5px] text-[#ed3541] uppercase">
        PESANAN KEDALUWARSA (BATAS {{ ORDER_PAYMENT_EXPIRY_HOURS }} JAM TERLEWATI)
      </div>
      <p class="mt-1.5 mb-3 text-[12px] leading-[1.55] text-[#ccc]">
        Tagihan ini sudah tidak dapat dibayar. Anda dapat langsung memuat ulang komposisi akun &amp; paket yang sama ke nota baru dengan tarif katalog terbaru.
      </p>
      <button
        type="button"
        class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 bg-[#c81e2b] px-4 py-2.5 text-[11px] font-bold tracking-[1.4px] text-white uppercase transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        @click="handleRecreateNota"
      >
        <span>BUAT ULANG NOTA INI</span>
        <span aria-hidden="true">→</span>
      </button>
    </div>

    <!-- Daftar Tahap / Milestone Pembayaran -->
    <div class="mt-4 space-y-2.5">
      <div
        v-for="item in milestones"
        :key="item.id"
        class="flex flex-col items-start justify-between gap-2.5 border px-4 py-3 text-[12px] sm:flex-row sm:items-center sm:gap-3"
        :class="
          item.state === 'ACTIVE'
            ? 'border-l-4 border-[#ed3541] border-t-black/15 border-r-black/15 border-b-black/15 bg-white'
            : item.state === 'DONE'
              ? 'border-l-4 border-[#0b0b0b] border-t-black/10 border-r-black/10 border-b-black/10 bg-[#f6f5f2]'
              : 'border-black/15 bg-white'
        "
      >
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="text-[10px] font-black tracking-[1.2px] text-[#b81d28] tabular-nums">{{ item.stepNumber }}</span>
            <span class="font-bold text-[#0b0b0b]">{{ item.title }}</span>
          </div>
          <div class="mt-0.5 text-[11px] text-[#525252]">{{ item.detailLabel }}</div>
        </div>

        <div class="flex flex-wrap items-center gap-2 sm:block sm:shrink-0 sm:text-right">
          <div class="font-extrabold text-[#0b0b0b] tabular-nums">{{ item.amountLabel }}</div>
          <span
            class="inline-block px-2 py-0.5 text-[9px] font-bold tracking-[1.1px] uppercase sm:mt-1"
            :class="
              item.state === 'DONE'
                ? 'bg-[#0b0b0b] text-white'
                : item.state === 'ACTIVE'
                  ? 'bg-[#c81e2b] text-white'
                  : 'border border-black/20 bg-[#f6f5f2] text-[#404040]'
            "
          >
            {{ item.state === 'DONE' ? 'SELESAI' : item.state === 'ACTIVE' ? 'AKTIF' : item.state === 'EXPIRED' ? 'KEDALUWARSA' : item.state === 'CANCELLED' ? 'BATAL' : 'MENUNGGU' }}
          </span>
        </div>
      </div>
    </div>

    <!-- Aksi Pelunasan DP / Midtrans -->
    <div v-if="canPayMidtrans" class="no-print mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-4">
      <div class="text-[11px] text-[#525252]">
        <template v-if="order.paymentSummary.paidIdr > 0">
          Pelunasan sisa DP disarankan sebelum jadwal tayang dikonfirmasi final.
        </template>
        <template v-else>
          Selesaikan pembayaran agar formulir brief &amp; penjadwalan segera terbuka.
        </template>
      </div>
      <button
        type="button"
        class="min-h-[44px] cursor-pointer bg-[#c81e2b] px-5 py-2.5 text-[11px] font-bold tracking-[1.4px] text-white uppercase transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
        @click="emit('openPayment')"
      >
        {{ order.paymentSummary.paidIdr > 0 ? `LUNASI SISA DP (${formatIdr(order.paymentSummary.remainingIdr)}) →` : 'BAYAR SEKARANG →' }}
      </button>
    </div>

    <!-- Panduan Pelunasan Skema Invoice Resmi B2B (Transfer Bank Langsung + Verifikasi Admin) -->
    <div
      v-if="invoiceSummary && !isClosedOrder && invoiceSummary.remainingIdr > 0"
      class="no-print mt-4 border border-black/15 border-l-4 border-l-[#0b0b0b] bg-[#f6f5f2] p-4 text-[12px]"
    >
      <template v-if="invoiceSummary.approvalStatus === 'PENDING_REVIEW'">
        <div class="text-[10px] font-extrabold tracking-[1.3px] text-[#0b0b0b] uppercase">
          MENUNGGU VERIFIKASI INVOICE ADMIN KEUANGAN
        </div>
        <p class="mt-1.5 mb-0 text-[11px] leading-[1.6] text-[#404040]">
          Pengajuan Invoice atas nama <strong class="text-[#0b0b0b]">{{ invoiceSummary.companyName }}</strong> sedang ditinjau tim PT Hallopedia. Setelah disetujui, formulir brief &amp; penjadwalan langsung terbuka dan tagihan dapat dilunasi via transfer bank sesuai termin.
        </p>
      </template>

      <template v-else>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[10px] font-extrabold tracking-[1.3px] text-[#0b0b0b] uppercase">
            CARA PELUNASAN INVOICE RESMI (TRANSFER BANK · RP 0 BIAYA GATEWAY)
          </span>
          <span
            v-if="invoiceDueDateLabel"
            class="border border-black/20 bg-white px-2 py-0.5 text-[10px] font-bold text-[#0b0b0b]"
          >
            Jatuh Tempo: {{ invoiceDueDateLabel }}
          </span>
        </div>
        <ol class="mt-2 mb-0 space-y-1 pl-4 text-[11px] leading-[1.6] text-[#404040]">
          <li>
            Klik <strong class="text-[#0b0b0b]">CETAK BUKTI PESANAN</strong> di kanan atas sebagai dokumen tagihan/PO resmi sebesar
            <strong class="text-[#0b0b0b]">{{ formatIdr(invoiceSummary.remainingIdr) }}</strong>.
          </li>
          <li>
            Lakukan transfer langsung ke rekening bank resmi PT Hallopedia sesuai termin jatuh tempo (tanpa potongan payment gateway).
          </li>
          <li>
            Kirimkan bukti transfer melalui panel <strong class="text-[#0b0b0b]">Live Chat Admin</strong> di halaman ini agar Admin Keuangan segera memverifikasi dan menandai tagihan <strong class="text-[#0b0b0b]">Lunas 100%</strong>.
          </li>
        </ol>
      </template>
    </div>

    <!-- Pembatalan Aman Khusus Order Pending Belum Dibayar -->
    <div v-if="canCancel" class="no-print mt-4 border-t border-black/10 pt-4">
      <div v-if="!isCancelConfirmOpen" class="flex flex-wrap items-center justify-between gap-3">
        <span class="text-[11px] text-[#525252]">
          Berubah rencana? Pesanan yang belum dibayar dapat dibatalkan kapan saja.
        </span>
        <button
          type="button"
          class="min-h-[44px] cursor-pointer border border-black/20 bg-white px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-[#525252] uppercase transition-colors hover:border-[#ed3541] hover:text-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
          @click="isCancelConfirmOpen = true"
        >
          BATALKAN PESANAN
        </button>
      </div>

      <div v-else class="border border-[#ed3541]/40 bg-[#f6f5f2] p-4">
        <label for="cancel-reason-input" class="block text-[10px] font-bold tracking-[1.3px] text-[#0b0b0b] uppercase">
          KONFIRMASI PEMBATALAN PESANAN {{ order.orderCode }}
        </label>
        <input
          id="cancel-reason-input"
          v-model="cancelReason"
          name="cancelReason"
          type="text"
          maxlength="240"
          placeholder="Alasan pembatalan (opsional, misal ganti paket lain)"
          class="mt-2 min-h-[44px] w-full border border-black/20 bg-white px-3 text-[12px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-[44px] cursor-pointer bg-[#c81e2b] px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-white uppercase transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
            @click="handleConfirmCancel"
          >
            KONFIRMASI BATALKAN
          </button>
          <button
            type="button"
            class="min-h-[44px] cursor-pointer border border-black/20 bg-white px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-[#0b0b0b] uppercase transition-colors hover:border-[#0b0b0b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            @click="isCancelConfirmOpen = false"
          >
            KEMBALI
          </button>
        </div>
      </div>
    </div>

    <p v-if="actionError" role="alert" class="mt-3 mb-0 border-l-2 border-[#ed3541] bg-[#0b0b0b] px-3 py-2 text-[12px] font-semibold text-white">
      {{ actionError }}
    </p>
    <p v-if="actionSuccess" role="status" class="mt-3 mb-0 border-l-2 border-[#0b0b0b] bg-[#f6f5f2] px-3 py-2 text-[12px] font-semibold text-[#0b0b0b]">
      {{ actionSuccess }}
    </p>
  </section>
</template>
