<script setup lang="ts">
import { Layers, PencilLine, ReceiptText, Video } from '@lucide/vue'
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
    class="rounded-2xl border border-white/15 border-t-2 border-t-[#ed3541] bg-[#0b0b0b] p-6 text-white shadow-[0_12px_32px_rgba(11,11,11,0.18)] lg:sticky lg:top-24"
    aria-label="Ringkasan nota dan rincian tagihan"
  >
    <div class="flex items-center justify-between gap-2 border-b border-white/15 pb-4">
      <span class="inline-flex items-center gap-2 text-[11px] font-bold tracking-[1px] text-[#ff6b74] uppercase">
        <ReceiptText class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        <span>Rincian Nota ({{ resolvedLines.length }} Item)</span>
      </span>
      <NuxtLink
        to="/?editDraft=1#katalog"
        class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 text-[11px] font-bold text-white no-underline transition-colors hover:border-[#ed3541] hover:bg-[#c81e2b] max-lg:min-h-[44px]"
      >
        <PencilLine class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        <span>Ubah Nota</span>
      </NuxtLink>
    </div>

    <h2 class="mt-4 mb-1 text-[20px] font-extrabold leading-[1.25] tracking-[-0.02em] text-white">
      {{ sourceName }}
    </h2>
    <p class="m-0 inline-flex items-center gap-1.5 text-[12px] text-[#b8b8c0]">
      <Layers class="h-3.5 w-3.5 text-[#ff6b74]" :stroke-width="2" aria-hidden="true" />
      <span>{{ SERVICE_TYPE_LABELS[serviceType] }} · 1x Pembayaran Terpadu</span>
    </p>

    <div class="mt-5 divide-y divide-white/10 border-t border-white/10">
      <div
        v-for="line in resolvedLines"
        :key="line.id"
        class="py-3.5"
      >
        <div class="flex items-baseline justify-between gap-2">
          <div class="min-w-0">
            <span class="inline-flex items-center rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[10px] font-bold text-[#ff8a92]">
              {{ CONTENT_FORMAT_LABELS[line.contentFormat] }}
              <template v-if="line.packageSku"> · {{ line.packageSku }}</template>
            </span>
            <div class="mt-1.5 text-[14px] font-bold text-white">{{ line.label }}</div>
            <div class="text-[12px] text-[#a6a6b0]">{{ line.sublabel }}</div>
          </div>
          <div class="shrink-0 text-[14px] font-extrabold text-white tabular-nums">
            {{ formatIdr(line.subtotalIdr) }}
          </div>
        </div>

        <ul
          v-if="line.itemKind === 'A_LA_CARTE'"
          class="mt-2.5 mb-0 list-none space-y-1.5 border-l-2 border-white/15 pl-3 text-[12px] text-[#d4d4dc]"
        >
          <li
            v-for="entry in line.accounts"
            :key="entry.account.id"
            class="flex items-baseline justify-between gap-2"
          >
            <span>1x {{ CONTENT_FORMAT_LABELS[line.contentFormat] }} — {{ entry.account.handle }}</span>
            <span class="font-semibold tabular-nums">{{ formatIdr(entry.unitPriceIdr ?? 0) }}</span>
          </li>
        </ul>

        <div v-else class="mt-2.5 flex flex-wrap gap-1.5">
          <span
            v-for="entry in line.accounts"
            :key="entry.account.id"
            class="rounded-lg border border-white/15 bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-medium text-[#e5e5ea]"
          >
            {{ entry.account.handle }}
          </span>
        </div>

        <div
          v-if="line.bonusMirroringNote"
          class="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#ed3541]/40 bg-[#ed3541]/15 px-3 py-1 text-[11px] font-bold text-[#ff8a92]"
        >
          <Video class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
          <span>Bonus: {{ line.bonusMirroringNote }}</span>
        </div>
      </div>
    </div>

    <dl class="mt-4 space-y-2.5 border-t border-white/15 pt-4 text-[13px]">
      <div class="flex items-baseline justify-between gap-2">
        <dt class="text-[#b8b8c0]">Total Nota Resmi</dt>
        <dd class="m-0 font-bold text-white tabular-nums">{{ formatIdr(totalIdr) }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-2">
        <dt class="text-[#b8b8c0]">Skema Pembayaran</dt>
        <dd class="m-0 font-semibold text-white">{{ PAYMENT_SCHEME_LABELS[selectedScheme] }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-2 border-t border-white/15 pt-3">
        <dt class="text-[14px] font-bold text-white">
          {{ selectedScheme === 'INVOICE' ? 'Tagihan Invoice Resmi' : selectedScheme === 'DP' ? 'Bayar Awal (DP 50%)' : 'Bayar Penuh Sekarang' }}
        </dt>
        <dd class="m-0 text-[22px] font-black tracking-[-0.02em] text-[#ff6b74] tabular-nums">
          {{ selectedScheme === 'INVOICE' ? formatIdr(totalIdr) : formatIdr(payNowIdr) }}
        </dd>
      </div>
      <div v-if="selectedScheme === 'DP'" class="flex items-baseline justify-between gap-2 text-[12px] text-[#d4d4dc]">
        <dt>Sisa Pelunasan Sebelum Tayang</dt>
        <dd class="m-0 font-bold text-white tabular-nums">{{ formatIdr(remainingIdr) }}</dd>
      </div>
    </dl>
  </aside>
</template>
