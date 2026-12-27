<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue'
import { useMidtransSnap } from '~/composables/useMidtransSnap'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { handleRadioGroupKeydown } from '~/composables/useRadioGroupNavigation'
import { formatIdr } from '~/data/catalog'
import {
  ORDER_PAYMENT_EXPIRY_HOURS,
  PAYMENT_CHANNEL_OPTIONS,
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
  return 'Tagihan Invoice'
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

    // Never trust client callback payload — always reconcile authoritative status via Express -> Midtrans Status API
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
      leave-active-class="transition-opacity duration-200 ease-in motion-reduce:transition-none"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isOpen && order"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-modal-title"
        @click.self="!isProcessing && emit('close')"
      >
        <div
          ref="panelRef"
          data-lenis-prevent
          class="editorial-scrollbar max-h-[90dvh] w-full max-w-[520px] overflow-y-auto border border-white/25 bg-[#0b0b0b] p-6 text-white shadow-[0_24px_64px_rgba(0,0,0,0.65)] sm:p-7"
        >
          <div class="flex items-start justify-between gap-4 border-b border-[#292929] pb-4">
            <div>
              <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.6px] text-[#ed3541] uppercase">
                <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
                PEMBAYARAN RESMI MIDTRANS SNAP
              </div>
              <h2 id="payment-modal-title" class="mt-2 mb-0 text-[20px] font-extrabold tracking-[-0.03em] text-white">
                {{ order.orderCode }}
              </h2>
            </div>
            <button
              ref="closeButtonRef"
              type="button"
              :disabled="isProcessing"
              class="min-h-[40px] cursor-pointer border border-[#292929] px-3 py-1.5 text-[10px] font-bold tracking-[1.4px] text-[#ccc] uppercase transition-colors hover:border-white hover:text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              aria-label="Tutup panel pembayaran"
              @click="emit('close')"
            >
              TUTUP ✕
            </button>
          </div>

          <div class="mt-5 border border-[#292929] bg-[#141414] p-4">
            <div class="text-[10px] tracking-[1.4px] text-[#a3a3a3] uppercase">{{ paymentStageLabel }}</div>
            <div class="mt-1 text-[28px] font-black tracking-[-0.04em] text-white tabular-nums">
              {{ formatIdr(amountDueIdr) }}
            </div>
            <div class="mt-1 text-[11px] text-[#ccc]">
              {{ order.sourceName }} · {{ order.brandName }}
            </div>
            <div
              v-if="paymentExpiryLabel"
              class="mt-3 border-t border-[#292929] pt-2.5 text-[11px] leading-[1.5] text-[#e5e5e5]"
            >
              <span class="font-bold text-[#ed3541]">BATAS BAYAR {{ ORDER_PAYMENT_EXPIRY_HOURS }} JAM:</span>
              {{ paymentExpiryLabel }}
            </div>
          </div>

          <div class="mt-5">
            <div class="mb-2.5 text-[10px] font-bold tracking-[1.6px] text-[#a3a3a3] uppercase">
              PILIH KANAL PEMBAYARAN UTAMA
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
                class="flex w-full cursor-pointer items-center justify-between gap-3 border px-3.5 py-3 text-left transition-colors disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                :class="selectedChannel === ch.value ? 'border-[#ed3541] bg-[#171717] text-white' : 'border-[#292929] bg-transparent text-[#ccc] hover:border-white/40'"
                @click="selectedChannel = ch.value"
              >
                <div>
                  <div class="text-[12px] font-bold text-white">{{ ch.label }}</div>
                  <div class="mt-0.5 text-[11px] text-[#a3a3a3]">{{ ch.hint }}</div>
                </div>
                <span
                  class="flex h-4 w-4 shrink-0 items-center justify-center border"
                  :class="selectedChannel === ch.value ? 'border-[#ed3541] bg-[#ed3541]' : 'border-[#525252]'"
                  aria-hidden="true"
                >
                  <span v-if="selectedChannel === ch.value" class="h-1.5 w-1.5 bg-white"></span>
                </span>
              </button>
            </div>
          </div>

          <p
            v-if="statusNotice"
            role="status"
            aria-live="polite"
            class="mt-4 mb-0 border-l-2 border-white bg-[#141414] px-3 py-2 text-[11px] text-[#e5e5e5]"
          >
            {{ statusNotice }}
          </p>
          <p
            v-if="errorMessage"
            role="alert"
            class="mt-4 mb-0 border-l-2 border-[#ed3541] bg-[#171717] px-3 py-2 text-[11px] text-[#ff8a92]"
          >
            {{ errorMessage }}
          </p>

          <p class="mt-4 mb-0 border-l-2 border-[#ed3541] bg-[#141414] px-3 py-2 text-[11px] leading-[1.55] text-[#ccc]">
            Nominal dikunci server dan diverifikasi langsung ke Midtrans setelah transaksi selesai. Slot jadwal tayang baru terkunci saat pembayaran terkonfirmasi.
          </p>

          <div class="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              :disabled="isProcessing"
              class="flex min-h-[46px] w-full cursor-pointer items-center justify-between bg-[#c81e2b] px-5 py-3 text-[11px] font-bold tracking-[1.4px] text-white uppercase transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              @click="handleLaunchMidtransSnap"
            >
              <span>{{ isProcessing ? 'MEMPROSES MIDTRANS...' : 'LANJUT KE PEMBAYARAN MIDTRANS' }}</span>
              <span aria-hidden="true">→</span>
            </button>

            <a
              v-if="fallbackRedirectUrl"
              :href="fallbackRedirectUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="flex min-h-[44px] w-full items-center justify-center border border-white/30 px-4 py-2.5 text-[10px] font-bold tracking-[1.4px] text-white uppercase no-underline hover:border-[#ed3541]"
            >
              BUKA HALAMAN BAYAR MIDTRANS DI TAB BARU ↗
            </a>

            <button
              v-if="activePaymentId"
              type="button"
              :disabled="isProcessing"
              class="min-h-[44px] w-full cursor-pointer border border-[#292929] bg-transparent px-4 py-2.5 text-[10px] font-bold tracking-[1.4px] text-[#ccc] uppercase transition-colors hover:border-white hover:text-white disabled:opacity-50"
              @click="handleManualReconcile"
            >
              CEK ULANG STATUS PEMBAYARAN
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
