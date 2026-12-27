<script setup lang="ts">
import { computed } from 'vue'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { buildDraftInquiryPrefill } from '~/data/assistant-widget'
import {
  PAYMENT_SCHEME_LABELS,
  buildNotaSummaryTitle,
  formatIdr,
  type CatalogPackage,
  type MediaAccount,
  type OrderNotaDraft,
  type SmartSavingsSuggestion,
} from '~/data/catalog'

const props = defineProps<{
  draft: OrderNotaDraft
  accounts: readonly MediaAccount[]
  packages: readonly CatalogPackage[]
  savingsSuggestions?: readonly SmartSavingsSuggestion[]
  showFloatingBar?: boolean
}>()

const emit = defineEmits<{
  openNota: []
  clear: []
}>()

const { openWidget } = useAssistantWidget()

const summaryTitle = computed(() =>
  buildNotaSummaryTitle(props.draft.items, props.accounts, props.packages),
)

const bestSavingIdr = computed(() => {
  const list = props.savingsSuggestions ?? []
  if (list.length === 0) return 0
  return Math.max(...list.map((item) => item.savingsIdr))
})

function handleContinueViaAdmin() {
  openWidget({
    tab: 'ADMIN_CHAT',
    prefillAdmin: buildDraftInquiryPrefill(props.draft, props.accounts, props.packages),
  })
}
</script>

<template>
  <div
    role="status"
    aria-live="polite"
    class="mt-8 flex flex-col justify-between gap-5 border border-[#ed3541] bg-[#0b0b0b] p-5 text-white lg:flex-row lg:items-center"
  >
    <div class="min-w-0">
      <div class="flex flex-wrap items-center gap-2 text-[10px] tracking-[1.8px] text-[#ed3541] uppercase">
        <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
        <span>NOTA PESANAN AKTIF ({{ draft.items.length }} ITEM)</span>
        <span
          v-if="bestSavingIdr > 0"
          class="bg-[#c81e2b] px-2 py-0.5 text-[9px] font-bold text-white"
        >
          BISA HEMAT {{ formatIdr(bestSavingIdr) }}
        </span>
      </div>
      <div class="mt-1 truncate text-[15px] font-bold">
        {{ summaryTitle }}
      </div>
      <div class="mt-1 text-[12px] text-[#ccc]">
        Total Resmi: <strong class="text-white tabular-nums">{{ formatIdr(draft.totalPriceIdr) }}</strong> ·
        Skema: <strong class="text-white">{{ PAYMENT_SCHEME_LABELS[draft.paymentScheme] }}</strong>
        <span v-if="draft.paymentScheme === 'DP'">
          ({{ formatIdr(draft.payNowIdr) }} dibayar di awal)
        </span>
      </div>
    </div>

    <div class="flex shrink-0 flex-wrap items-center gap-2.5">
      <button
        type="button"
        class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-white/35 bg-[#141414] px-4 py-2 text-[10px] font-bold tracking-[1.4px] text-white uppercase transition-colors hover:border-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        @click="emit('openNota')"
      >
        <span>LIHAT RINCIAN NOTA</span>
      </button>
      <NuxtLink
        to="/checkout"
        class="inline-flex min-h-[44px] items-center gap-2 border border-[#c81e2b] bg-[#c81e2b] px-4 py-2 text-[10px] font-bold tracking-[1.4px] text-white uppercase no-underline transition-colors hover:border-[#ed3541] hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <span>LANJUT CHECKOUT</span>
        <span aria-hidden="true">→</span>
      </NuxtLink>
      <button
        type="button"
        class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-white/25 bg-transparent px-3.5 py-2 text-[10px] font-bold tracking-[1.3px] text-[#ddd] uppercase transition-colors hover:border-white hover:text-white"
        @click="handleContinueViaAdmin"
      >
        TANYA ADMIN
      </button>
      <button
        type="button"
        class="min-h-[44px] cursor-pointer border border-[#333] px-3 py-2 text-[10px] tracking-[1.4px] text-[#ccc] uppercase transition-colors hover:border-[#ed3541] hover:text-white"
        aria-label="Kosongkan nota pesanan tersimpan"
        @click="emit('clear')"
      >
        ✕
      </button>
    </div>
  </div>

  <!-- Floating Quick Nota Bar (Desktop: Kiri Bawah · Mobile: Di Atas Tombol Asisten Tanpa Tabrakan) -->
  <div
    v-if="showFloatingBar"
    class="fixed bottom-5 left-5 z-[85] max-w-[calc(100vw-240px)] border border-[#ed3541] bg-[#0b0b0b] text-white max-sm:right-4 max-sm:bottom-[76px] max-sm:left-4 max-sm:max-w-none"
  >
    <button
      type="button"
      class="flex min-h-[48px] cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#161616] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-sm:w-full max-sm:justify-between"
      @click="emit('openNota')"
    >
      <span class="h-[7px] w-[7px] shrink-0 rounded-full bg-[#ed3541]" aria-hidden="true"></span>
      <span class="min-w-0">
        <span class="block text-[9px] font-bold tracking-[1.4px] text-[#ed3541] uppercase">
          NOTA · {{ draft.items.length }} ITEM
        </span>
        <span class="block truncate text-[13px] font-extrabold tabular-nums">
          {{ formatIdr(draft.totalPriceIdr) }}
        </span>
      </span>
      <span class="ml-1 border-l border-[#292929] pl-3 text-[10px] font-bold tracking-[1.2px] text-white uppercase">
        LIHAT →
      </span>
    </button>
  </div>
</template>
