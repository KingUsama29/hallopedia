<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue'
import { ArrowRight, CheckCircle2, Clock, CreditCard, ExternalLink, RefreshCw, ShieldCheck, X } from '@lucide/vue'
import { useMidtransSnap } from '~/composables/useMidtransSnap'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { handleRadioGroupKeydown } from '~/composables/useRadioGroupNavigation'
import { formatIdr } from '~/data/catalog'
import {
  ORDER_PAYMENT_EXPIRY_HOURS,
  PAYMENT_CHANNEL_OPTIONS,
  formatIndonesianFullDateTime,
  formatWitaExpiryTimestamp,
  resolveEffectivePaymentExpiryIso,
  type OrderRecord,
  type PaymentChannel,
} from '~/data/orders'

const props = defineProps<{
  isOpen: boolean
  order: OrderRecord | null
}>()

const emit = defineEmits<{
  close: []
  synced: [payload: { orderId: string; paymentStatus: string; message: string }]
}>()

const { initiateOrderPayment, openSnapPopup, reconcileOrderPayment } = useMidtransSnap()

const panelRef = ref<HTMLElement | null>(null)
const closeButtonRef = ref<HTMLButtonElement | null>(null)
const selectedChannel = ref<Exclude<PaymentChannel, 'INVOICE'>>('QRIS')
const isProcessing = ref(false)
const statusNotice = ref('')
const errorMessage = ref('')
const fallbackRedirectUrl = ref<string | null>(null)
const activePaymentId = ref<string | null>(null)
const channelValues = PAYMENT_CHANNEL_OPTIONS.map((ch) => ch.value)

watch(
  [() => props.isOpen, () => props.order?.id],
  () => {
    errorMessage.value = ''
    statusNotice.value = ''
    fallbackRedirectUrl.value = null
    activePaymentId.value = null
    const pay = props.order?.paymentSummary
    if (pay && pay.scheme !== 'INVOICE' && pay.lastChannel && pay.lastChannel !== 'INVOICE') {
      selectedChannel.value = pay.lastChannel
      return
    }
    selectedChannel.value = 'QRIS'
  },
  { immediate: true },
)

const { suppressNextFocusRestore } = useModalAccessibility({
  isOpen: toRef(props, 'isOpen'),
  panelRef,
  initialFocusRef: closeButtonRef,
  onClose: () => {
    if (!isProcessing.value) emit('close')
  },
})

const amountDueIdr = computed(() => {
  if (!props.order) return 0
  const pay = props.order.paymentSummary
  if (pay.scheme === 'FULL') return pay.remainingIdr
  if (pay.scheme === 'DP') {
    return pay.paidIdr === 0 ? pay.dpAmountIdr : pay.remainingIdr
  }
  return pay.remainingIdr
})

const paymentStageLabel = computed(() => {
  if (!props.order) return ''
  const pay = props.order.paymentSummary
  if (pay.scheme === 'FULL') return 'Pembayaran Penuh (100%)'
  if (pay.scheme === 'DP') {
    return pay.paidIdr === 0 ? 'Pembayaran Awal Uang Muka (DP 50%)' : 'Pelunasan Sisa Tagihan DP'
  }
  return 'Pelunasan Tagihan Invoice (PayLater)'
})

const invoiceDueDateLabel = computed(() => {
  if (!props.order || props.order.paymentSummary.scheme !== 'INVOICE') return null
  const due = props.order.paymentSummary.invoiceDueAt
  return due ? formatIndonesianFullDateTime(due) ?? due : null
})

const paymentExpiryLabel = computed(() => {
  if (!props.order) return null
  const iso = resolveEffectivePaymentExpiryIso(props.order)
  return iso ? formatWitaExpiryTimestamp(iso) : null
})

async function handleLaunchMidtransSnap() {
  if (!props.order || isProcessing.value) return
  isProcessing.value = true
  errorMessage.value = ''
  statusNotice.value = 'Menyiapkan sesi pembayaran Midtrans...'
  fallbackRedirectUrl.value = null

  try {
    const init = await initiateOrderPayment(props.order, selectedChannel.value)
    if (!init.ok) {
      errorMessage.value = init.error
      statusNotice.value = ''
      return
    }

    activePaymentId.value = init.payment.paymentId
    fallbackRedirectUrl.value = init.payment.redirectUrl
    statusNotice.value = 'Membuka jendela pembayaran resmi Midtrans Snap...'

    try {
      await openSnapPopup(init.payment)
    } catch (snapError) {
      errorMessage.value =
        snapError instanceof Error
          ? snapError.message
          : 'Popup Midtrans Snap tidak dapat dibuka. Gunakan tautan pembayaran di bawah.'
      statusNotice.value = ''
      return
    }

    statusNotice.value = 'Memverifikasi status pembayaran langsung ke server Hallopedia...'
    const recon = await reconcileOrderPayment(props.order.id, init.payment.paymentId)
    if (!recon.ok) {
      errorMessage.value = recon.error
      statusNotice.value = ''
      return
    }

    suppressNextFocusRestore()
    const msg =
      recon.data.paymentStatus === 'SETTLED'
        ? 'Pembayaran terkonfirmasi resmi oleh Midtrans.'
        : 'Instruksi pembayaran tersimpan. Status akan otomatis diperbarui setelah dana diterima.'
    emit('synced', {
      orderId: props.order.id,
      paymentStatus: recon.data.paymentStatus,
      message: msg,
    })
  } finally {
    isProcessing.value = false
  }
}

async function handleManualReconcile() {
  if (!props.order || !activePaymentId.value || isProcessing.value) return
  isProcessing.value = true
  errorMessage.value = ''
  statusNotice.value = 'Memeriksa status pembayaran terbaru...'
  try {
    const recon = await reconcileOrderPayment(props.order.id, activePaymentId.value)
    if (!recon.ok) {
      errorMessage.value = recon.error
      statusNotice.value = ''
      return
    }
    suppressNextFocusRestore()
    emit('synced', {
      orderId: props.order.id,
      paymentStatus: recon.data.paymentStatus,
      message:
        recon.data.paymentStatus === 'SETTLED'
          ? 'Pembayaran terkonfirmasi resmi oleh Midtrans.'
          : 'Status pembayaran masih menunggu penyelesaian di Midtrans.',
    })
  } finally {
    isProcessing.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition-opacity duration-150 ease-in motion-reduce:transition-none"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isOpen && order"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-modal-title"
        @click.self="!isProcessing && emit('close')"
      >
        <div
          ref="panelRef"
          data-lenis-prevent
          class="editorial-scrollbar max-h-[90dvh] w-full max-w-[540px] overflow-y-auto rounded-2xl border border-white/15 bg-[#0b0b0b] p-6 text-white shadow-[0_24px_64px_rgba(0,0,0,0.65)] sm:p-7"
        >
          <div class="flex items-start justify-between gap-4 border-b border-white/15 pb-4">
            <div>
              <div class="inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.8px] text-[#ff6b74] uppercase">
                <CreditCard class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                <span>Pembayaran Resmi Midtrans Snap</span>
              </div>
              <h2 id="payment-modal-title" class="mt-1.5 mb-0 text-[22px] font-extrabold tracking-[-0.02em] text-white tabular-nums">
                {{ order.orderCode }}
              </h2>
            </div>
            <button
              ref="closeButtonRef"
              type="button"
              :disabled="isProcessing"
              class="inline-flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-[#d4d4dc] transition-colors hover:border-white hover:text-white disabled:opacity-50 max-lg:min-h-[44px] max-lg:min-w-[44px]"
              aria-label="Tutup panel pembayaran"
              @click="emit('close')"
            >
              <X class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>

          <div class="mt-5 rounded-xl border border-white/15 bg-[#161619] p-4">
            <div class="text-[12px] font-semibold text-[#b8b8c0]">{{ paymentStageLabel }}</div>
            <div class="mt-1 text-[28px] font-black tracking-[-0.03em] text-white tabular-nums">
              {{ formatIdr(amountDueIdr) }}
            </div>
            <div class="mt-1 text-[12px] text-[#d4d4dc]">
              {{ order.sourceName }} · {{ order.brandName }}
            </div>
            <div
              v-if="invoiceDueDateLabel"
              class="mt-3 flex items-center gap-2 border-t border-white/10 pt-2.5 text-[12px] text-[#e5e5ea]"
            >
              <Clock class="h-4 w-4 shrink-0 text-[#ff6b74]" :stroke-width="2" aria-hidden="true" />
              <span><strong class="text-[#ff6b74]">Jatuh Tempo Invoice:</strong> {{ invoiceDueDateLabel }}</span>
            </div>
            <div
              v-else-if="paymentExpiryLabel"
              class="mt-3 flex items-center gap-2 border-t border-white/10 pt-2.5 text-[12px] text-[#e5e5ea]"
            >
              <Clock class="h-4 w-4 shrink-0 text-[#ff6b74]" :stroke-width="2" aria-hidden="true" />
              <span><strong class="text-[#ff6b74]">Batas Bayar {{ ORDER_PAYMENT_EXPIRY_HOURS }} Jam:</strong> {{ paymentExpiryLabel }}</span>
            </div>
          </div>

          <div class="mt-5">
            <div class="mb-2.5 text-[12px] font-bold text-[#d4d4dc]">
              Pilih Kanal Pembayaran Utama
            </div>
            <div
              class="space-y-2"
              role="radiogroup"
              aria-label="Pilih kanal pembayaran"
              @keydown="handleRadioGroupKeydown($event, channelValues, selectedChannel, (v) => (selectedChannel = v))"
            >
              <button
                v-for="ch in PAYMENT_CHANNEL_OPTIONS"
                :key="ch.value"
                type="button"
                role="radio"
                :disabled="isProcessing"
                :tabindex="selectedChannel === ch.value ? 0 : -1"
                :aria-checked="selectedChannel === ch.value"
                class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                :class="
                  selectedChannel === ch.value
                    ? 'border-[#ed3541] bg-[#1e1e24] text-white'
                    : 'border-white/15 bg-white/[0.03] text-[#d4d4dc] hover:border-white/30'
                "
                @click="selectedChannel = ch.value"
              >
                <div>
                  <div class="text-[13px] font-bold text-white">{{ ch.label }}</div>
                  <div class="mt-0.5 text-[12px] text-[#a6a6b0]">{{ ch.hint }}</div>
                </div>
                <CheckCircle2
                  v-if="selectedChannel === ch.value"
                  class="h-5 w-5 shrink-0 text-[#ed3541]"
                  :stroke-width="2.2"
                  aria-hidden="true"
                />
                <span v-else class="h-4 w-4 shrink-0 rounded-full border border-white/30" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <p v-if="statusNotice" role="status" aria-live="polite" class="mt-4 mb-0 rounded-xl border border-white/15 bg-[#161619] px-3.5 py-2.5 text-[12px] text-[#e5e5ea]">
            {{ statusNotice }}
          </p>
          <p v-if="errorMessage" role="alert" class="mt-4 mb-0 rounded-xl border border-[#ed3541]/40 bg-[#ed3541]/15 px-3.5 py-2.5 text-[12px] font-semibold text-[#ffa1a8]">
            {{ errorMessage }}
          </p>

          <p class="mt-4 mb-0 flex items-start gap-2 rounded-xl border border-white/10 bg-[#161619] px-3.5 py-2.5 text-[12px] leading-[1.55] text-[#c6c6ce]">
            <ShieldCheck class="mt-0.5 h-4 w-4 shrink-0 text-[#34d399]" :stroke-width="2" aria-hidden="true" />
            <span>Nominal dikunci server dan diverifikasi langsung ke Midtrans setelah transaksi selesai.</span>
          </p>

          <div class="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              :disabled="isProcessing"
              class="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-5 py-3 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60"
              @click="handleLaunchMidtransSnap"
            >
              <span>{{ isProcessing ? 'Memproses Midtrans...' : 'Lanjut ke Pembayaran Midtrans' }}</span>
              <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
            </button>

            <a
              v-if="fallbackRedirectUrl"
              :href="fallbackRedirectUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-white/25 px-4 py-2.5 text-[12px] font-bold text-white no-underline hover:border-[#ed3541]"
            >
              <span>Buka Halaman Bayar Midtrans di Tab Baru</span>
              <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            </a>

            <button
              v-if="activePaymentId"
              type="button"
              :disabled="isProcessing"
              class="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/15 bg-transparent px-4 py-2.5 text-[12px] font-bold text-[#d4d4dc] transition-colors hover:border-white hover:text-white disabled:opacity-50"
              @click="handleManualReconcile"
            >
              <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>Cek Ulang Status Pembayaran</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
