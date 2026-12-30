<script setup lang="ts">
import { computed } from 'vue'
import { ReceiptText } from '@lucide/vue'
import { useCatalogData } from '~/composables/useCatalogData'
import {
  CONTENT_FORMAT_LABELS,
  PAYMENT_SCHEME_LABELS,
  buildNotaSummaryTitle,
  formatIdr,
  resolveNotaLineItems,
  type OrderNotaDraft,
} from '~/data/catalog'

const props = defineProps<{
  draft: OrderNotaDraft
}>()

const { accounts, packages } = useCatalogData()

const resolvedLines = computed(() =>
  resolveNotaLineItems(props.draft.items, accounts.value, packages.value),
)

const summaryTitle = computed(() =>
  buildNotaSummaryTitle(props.draft.items, accounts.value, packages.value),
)
</script>

<template>
  <aside
    class="rounded-2xl border border-white/12 border-t-2 border-t-[#ed3541] bg-[#0b0b0b] p-6 text-white shadow-[0_8px_28px_rgba(11,11,11,0.16)]"
    aria-label="Ringkasan nota yang menunggu checkout"
  >
    <div class="inline-flex items-center gap-2 text-[11px] font-bold tracking-[1px] text-[#ff6b74] uppercase">
      <ReceiptText class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
      <span>Nota Menunggu Checkout ({{ resolvedLines.length }} Item)</span>
    </div>

    <h2 class="mt-3 mb-2 text-[20px] font-extrabold tracking-[-0.02em] text-white">
      {{ summaryTitle }}
    </h2>

    <ul class="mt-4 mb-0 list-none divide-y divide-white/10 border-y border-white/10 p-0 text-[13px]">
      <li
        v-for="line in resolvedLines"
        :key="line.id"
        class="flex items-baseline justify-between gap-2 py-3"
      >
        <div class="min-w-0">
          <div class="text-[11px] font-bold text-[#ff6b74]">
            {{ CONTENT_FORMAT_LABELS[line.contentFormat] }}
          </div>
          <div class="truncate font-semibold text-white">{{ line.label }}</div>
        </div>
        <span class="shrink-0 font-bold text-white tabular-nums">{{ formatIdr(line.subtotalIdr) }}</span>
      </li>
    </ul>

    <div class="mt-4 flex items-baseline justify-between text-[13px]">
      <span class="text-[#b8b8c0]">Skema Pembayaran</span>
      <span class="font-bold text-white">{{ PAYMENT_SCHEME_LABELS[draft.paymentScheme] }}</span>
    </div>

    <div class="mt-3 flex items-baseline justify-between border-t border-white/10 pt-3">
      <span class="text-[12px] font-semibold text-[#b8b8c0]">Total Tagihan</span>
      <span class="text-[22px] font-black tracking-[-0.02em] text-white tabular-nums">
        {{ formatIdr(draft.totalPriceIdr) }}
      </span>
    </div>
    <div
      v-if="draft.paymentScheme === 'DP'"
      class="mt-2 flex items-baseline justify-between border-t border-white/10 pt-2.5 text-[13px]"
    >
      <span class="text-[#d4d4dc]">Bayar Awal (DP 50%)</span>
      <span class="font-extrabold text-[#ff6b74] tabular-nums">{{ formatIdr(draft.payNowIdr) }}</span>
    </div>

    <p class="mt-3.5 mb-0 text-[12px] leading-[1.6] text-[#a6a6b0]">
      Setelah masuk atau mendaftar, seluruh rincian nota Anda otomatis dibawa ke halaman checkout tanpa harus merakit ulang.
    </p>
  </aside>
</template>
