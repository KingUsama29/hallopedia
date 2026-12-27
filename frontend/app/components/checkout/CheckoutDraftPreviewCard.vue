<script setup lang="ts">
import { computed } from 'vue'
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
    class="border border-[#292929] bg-[#141414] p-6 text-white"
    aria-label="Ringkasan nota yang menunggu checkout"
  >
    <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.8px] text-[#ed3541] uppercase">
      <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
      NOTA MENUNGGU CHECKOUT ({{ resolvedLines.length }} ITEM)
    </div>

    <h2 class="mt-3 mb-2 text-[20px] font-extrabold tracking-[-0.03em] text-white">
      {{ summaryTitle }}
    </h2>

    <ul class="mt-3 mb-0 list-none divide-y divide-[#292929] border-y border-[#292929] p-0 text-[12px]">
      <li
        v-for="line in resolvedLines"
        :key="line.id"
        class="flex items-baseline justify-between gap-2 py-2.5"
      >
        <div class="min-w-0">
          <div class="text-[9px] font-bold tracking-[1.1px] text-[#ed3541] uppercase">
            {{ CONTENT_FORMAT_LABELS[line.contentFormat] }}
          </div>
          <div class="truncate font-semibold text-white">{{ line.label }}</div>
        </div>
        <span class="shrink-0 font-bold text-white tabular-nums">{{ formatIdr(line.subtotalIdr) }}</span>
      </li>
    </ul>

    <div class="mt-4 flex items-baseline justify-between text-[12px]">
      <span class="text-[#a3a3a3]">Skema Pembayaran</span>
      <span class="font-bold text-white">{{ PAYMENT_SCHEME_LABELS[draft.paymentScheme] }}</span>
    </div>

    <div class="mt-3 flex items-baseline justify-between border-t border-[#292929] pt-3">
      <span class="text-[10px] tracking-[1.4px] text-[#a3a3a3] uppercase">TOTAL TAGIHAN</span>
      <span class="text-[22px] font-black tracking-[-0.03em] text-white tabular-nums">
        {{ formatIdr(draft.totalPriceIdr) }}
      </span>
    </div>
    <div
      v-if="draft.paymentScheme === 'DP'"
      class="mt-2 flex items-baseline justify-between border-t border-[#292929] pt-2 text-[12px]"
    >
      <span class="text-[#ccc]">Bayar Awal (DP 50%)</span>
      <span class="font-bold text-[#ed3541] tabular-nums">{{ formatIdr(draft.payNowIdr) }}</span>
    </div>

    <p class="mt-3 mb-0 text-[11px] leading-[1.55] text-[#a3a3a3]">
      Setelah masuk atau mendaftar, seluruh rincian nota Anda otomatis dibawa ke halaman checkout tanpa harus merakit ulang.
    </p>
  </aside>
</template>
