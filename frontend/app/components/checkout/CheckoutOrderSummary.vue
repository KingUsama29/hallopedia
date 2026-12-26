<script setup lang="ts">
import {
  CONTENT_FORMAT_LABELS,
  PAYMENT_SCHEME_LABELS,
  SERVICE_TYPE_LABELS,
  formatIdr,
  type PaymentScheme,
  type ResolvedNotaLineItem,
  type ServiceType,
} from '~/data/catalog'

defineProps<{
  sourceName: string
  serviceType: ServiceType
  resolvedLines: readonly ResolvedNotaLineItem[]
  totalIdr: number
  payNowIdr: number
  remainingIdr: number
  selectedScheme: PaymentScheme
}>()
</script>

<template>
  <aside
    class="border border-[#292929] bg-[#0b0b0b] p-6 text-white lg:sticky lg:top-8"
    aria-label="Ringkasan nota dan rincian tagihan"
  >
    <div class="flex items-center justify-between gap-2 border-b border-[#292929] pb-4 text-[10px] tracking-[1.8px] text-[#a3a3a3] uppercase">
      <span class="flex items-center gap-2 font-bold text-[#ed3541]">
        <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
        RINCIAN NOTA ({{ resolvedLines.length }} ITEM)
      </span>
      <NuxtLink
        to="/?editDraft=1#katalog"
        class="text-[#ed3541] no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
      >
        UBAH NOTA
      </NuxtLink>
    </div>

    <h2 class="mt-4 mb-1 text-[20px] font-extrabold leading-[1.2] tracking-[-0.03em] text-white">
      {{ sourceName }}
    </h2>
    <p class="m-0 text-[12px] text-[#ccc]">
      {{ SERVICE_TYPE_LABELS[serviceType] }} · 1x Pembayaran Terpadu
    </p>

    <!-- Multi-Item Nota Lines -->
    <div class="mt-5 divide-y divide-[#292929] border-t border-[#292929]">
      <div
        v-for="line in resolvedLines"
        :key="line.id"
        class="py-3.5"
      >
        <div class="flex items-baseline justify-between gap-2">
          <div class="min-w-0">
            <span class="inline-block text-[9px] font-bold tracking-[1.2px] text-[#ed3541] uppercase">
              {{ CONTENT_FORMAT_LABELS[line.contentFormat] }}
              <template v-if="line.packageSku"> · {{ line.packageSku }}</template>
            </span>
            <div class="mt-0.5 text-[13px] font-bold text-white">{{ line.label }}</div>
            <div class="text-[11px] text-[#a3a3a3]">{{ line.sublabel }}</div>
          </div>
          <div class="shrink-0 text-[13px] font-extrabold text-white tabular-nums">
            {{ formatIdr(line.subtotalIdr) }}
          </div>
        </div>

        <!-- Per-Account Line Breakdown for A La Carte -->
        <ul
          v-if="line.itemKind === 'A_LA_CARTE'"
          class="mt-2 mb-0 list-none space-y-1 border-l border-[#292929] pl-3 text-[11px] text-[#ccc]"
        >
          <li
            v-for="entry in line.accounts"
            :key="entry.account.id"
            class="flex items-baseline justify-between gap-2"
          >
            <span>1x {{ CONTENT_FORMAT_LABELS[line.contentFormat] }} — {{ entry.account.handle }}</span>
            <span class="tabular-nums">{{ formatIdr(entry.unitPriceIdr ?? 0) }}</span>
          </li>
        </ul>

        <!-- Account Chips for Bundle / Visit -->
        <div v-else class="mt-2 flex flex-wrap gap-1.5">
          <span
            v-for="entry in line.accounts"
            :key="entry.account.id"
            class="border border-[#292929] bg-[#141414] px-2 py-0.5 text-[10px] text-[#e5e5e5]"
          >
            {{ entry.account.handle }}
          </span>
        </div>

        <div v-if="line.bonusMirroringNote" class="mt-2 text-[11px] font-semibold text-[#ed3541]">
          + {{ line.bonusMirroringNote }}
        </div>
      </div>
    </div>

    <dl class="mt-4 space-y-2.5 border-t border-[#292929] pt-4 text-[12px]">
      <div class="flex items-baseline justify-between gap-2">
        <dt class="text-[#a3a3a3]">Total Nota Resmi</dt>
        <dd class="m-0 font-bold text-white tabular-nums">{{ formatIdr(totalIdr) }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-2">
        <dt class="text-[#a3a3a3]">Skema Pembayaran</dt>
        <dd class="m-0 font-semibold text-white">{{ PAYMENT_SCHEME_LABELS[selectedScheme] }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-2 border-t border-[#292929] pt-3 text-[13px]">
        <dt class="font-bold text-white">
          {{ selectedScheme === 'INVOICE' ? 'Tagihan Invoice Resmi' : selectedScheme === 'DP' ? 'Bayar Awal (DP 50%)' : 'Bayar Penuh Sekarang' }}
        </dt>
        <dd class="m-0 text-[22px] font-black tracking-[-0.03em] text-[#ed3541] tabular-nums">
          {{ selectedScheme === 'INVOICE' ? formatIdr(totalIdr) : formatIdr(payNowIdr) }}
        </dd>
      </div>
      <div v-if="selectedScheme === 'DP'" class="flex items-baseline justify-between gap-2 text-[11px] text-[#ccc]">
        <dt>Sisa Pelunasan Sebelum Tayang</dt>
        <dd class="m-0 font-semibold text-white tabular-nums">{{ formatIdr(remainingIdr) }}</dd>
      </div>
    </dl>
  </aside>
</template>
