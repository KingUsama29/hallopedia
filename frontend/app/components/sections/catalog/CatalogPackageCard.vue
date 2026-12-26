<script setup lang="ts">
import { computed } from 'vue'
import {
  formatIdr,
  formatPaymentSchemes,
  getAccountsByIds,
  getSellableAccounts,
  type CatalogPackage,
  type MediaAccount,
} from '~/data/catalog'

const props = defineProps<{
  pkg: CatalogPackage
  accounts: readonly MediaAccount[]
  isAdded?: boolean
}>()

const emit = defineEmits<{
  select: [pkg: CatalogPackage]
}>()

const includedAccounts = computed(() =>
  getAccountsByIds(props.pkg.includedAccountIds, props.accounts),
)

const isVisit = computed(() => props.pkg.serviceType === 'VISIT_PRODUCTION')
const isPickBundle = computed(() => props.pkg.pricingStrategy === 'PICK_N_BUNDLE')
const sellablePoolCount = computed(() =>
  getSellableAccounts(
    props.accounts,
    props.pkg.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
  ).length,
)

const ctaLabel = computed(() => {
  if (isVisit.value) {
    return props.isAdded ? 'SUDAH DI NOTA · HAPUS' : 'TAMBAH PAKET VISIT KE NOTA'
  }
  return `PILIH ${props.pkg.requiredAccountCount} AKUN & TAMBAH`
})
</script>

<template>
  <article
    class="group relative flex flex-col justify-between border bg-white p-7 transition-colors duration-300 max-[700px]:p-5"
    :class="
      isAdded
        ? 'border-[#ed3541]'
        : pkg.featured
          ? 'border-[#0b0b0b]'
          : 'border-black/15 hover:border-[#0b0b0b]'
    "
  >
    <template v-if="pkg.featured || isAdded">
      <span class="pointer-events-none absolute top-0 left-0 h-3 w-3 border-t-2 border-l-2 border-[#ed3541]" aria-hidden="true"></span>
      <span class="pointer-events-none absolute right-0 bottom-0 h-3 w-3 border-r-2 border-b-2 border-[#ed3541]" aria-hidden="true"></span>
    </template>

    <div>
      <!-- Top SKU & Format Badge -->
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-4">
        <span class="text-[10px] font-semibold tracking-[1.6px] text-[#595959] uppercase">
          {{ pkg.sku }}
        </span>
        <span
          class="px-2.5 py-1 text-[9px] font-bold tracking-[1.4px] uppercase"
          :class="
            isVisit
              ? 'bg-[#0b0b0b] text-white'
              : pkg.contentFormat === 'INSTASTORY'
                ? 'border border-black/25 bg-[#f6f5f2] text-[#0b0b0b]'
                : 'border border-[#ed3541]/40 bg-[#ed3541]/10 text-[#b81d28]'
          "
        >
          {{ pkg.badgeLabel }}
        </span>
      </div>

      <!-- Title & Tagline -->
      <div class="mt-5">
        <div class="flex flex-wrap items-center gap-2 text-[10px] font-semibold tracking-[1.4px] text-[#b81d28] uppercase">
          <span>{{ pkg.regionalLabel }}</span>
          <span v-if="pkg.featured" class="bg-[#c81e2b] px-1.5 py-0.5 text-[9px] text-white">POPULER</span>
        </div>
        <h3 class="mt-2 mb-2 text-[22px] font-extrabold leading-[1.15] tracking-[-0.03em] text-[#0b0b0b]">
          {{ pkg.name }}
        </h3>
        <p class="m-0 text-[13px] leading-[1.6] text-[#555]">
          {{ pkg.tagline }}
        </p>
      </div>

      <!-- Price Block -->
      <div class="mt-6 border-y border-black/10 py-4">
        <div class="flex items-baseline justify-between gap-2">
          <div class="text-[clamp(28px,2.8vw,36px)] font-black leading-none tracking-[-0.04em] text-[#0b0b0b] tabular-nums">
            {{ formatIdr(pkg.priceIdr) }}
          </div>
          <span class="text-[10px] font-semibold tracking-[1px] text-[#525252] uppercase">
            HARGA RESMI
          </span>
        </div>
        <div class="mt-2 text-[11px] text-[#595959]">
          {{ pkg.priceNote }}
        </div>
      </div>

      <!-- Bonus Mirroring Strip (Visit) -->
      <div
        v-if="pkg.bonusMirroringNote"
        class="mt-4 flex items-center justify-between gap-2 border border-[#0b0b0b] bg-[#0b0b0b] px-3.5 py-2.5 text-[11px] text-white"
      >
        <span class="font-bold tracking-[1px] text-[#ed3541] uppercase">BONUS</span>
        <span class="font-semibold">{{ pkg.bonusMirroringNote }}</span>
      </div>

      <!-- Deliverables -->
      <ul class="mt-5 mb-0 list-none space-y-2.5 p-0 text-[12px] leading-[1.5] text-[#222]">
        <li
          v-for="(item, idx) in pkg.deliverables"
          :key="idx"
          class="flex items-start gap-2.5"
        >
          <span class="mt-[6px] h-[5px] w-[5px] shrink-0 rounded-full bg-[#ed3541]" aria-hidden="true"></span>
          <span>{{ item }}</span>
        </li>
      </ul>

      <!-- Included Accounts / Quota Info -->
      <div class="mt-5 border-t border-black/10 pt-4">
        <div class="mb-2.5 flex items-center justify-between gap-2 text-[10px] tracking-[1.3px] text-[#595959] uppercase">
          <span v-if="isPickBundle">BEBAS PILIH {{ pkg.requiredAccountCount }} DARI {{ sellablePoolCount }} AKUN</span>
          <span v-else>AKUN TERMASUK ({{ includedAccounts.length }})</span>
          <span class="font-semibold text-[#0b0b0b]">
            {{ pkg.contentFormat === 'INSTASTORY' ? 'STORY 24 JAM' : isPickBundle ? 'COLLAB / POST SENDIRI' : 'REELS & STORY' }}
          </span>
        </div>

        <div v-if="!isPickBundle" class="flex flex-wrap gap-1.5">
          <div
            v-for="account in includedAccounts"
            :key="account.id"
            class="inline-flex items-center gap-1.5 border border-black/10 bg-[#f6f5f2] px-2 py-1"
          >
            <img
              v-if="account.logoPath"
              :src="account.logoPath"
              :alt="`Logo ${account.name}`"
              class="h-4 w-4 object-cover"
              loading="lazy"
            />
            <span
              v-else
              class="flex h-4 w-4 items-center justify-center bg-[#0b0b0b] text-[8px] font-bold text-white"
              aria-hidden="true"
            >
              {{ account.monogram }}
            </span>
            <span class="text-[10px] font-medium text-[#222]">{{ account.handle }}</span>
          </div>
        </div>
        <p v-else class="m-0 text-[11px] leading-[1.55] text-[#525252]">
          Bebas pilih kombinasi akun Samarinda, Balikpapan, maupun Kaltim &amp; Kalimantan.
          Sistem otomatis membandingkan dengan tarif satuan agar Anda selalu dapat harga terbaik.
        </p>
      </div>
    </div>

    <!-- Footer CTA -->
    <div class="mt-6 border-t border-black/10 pt-5">
      <div class="mb-4 flex items-center justify-between text-[10px] tracking-[1.3px] text-[#595959] uppercase">
        <span>SKEMA BAYAR</span>
        <span class="font-semibold text-[#0b0b0b]">{{ formatPaymentSchemes(pkg.paymentSchemes) }}</span>
      </div>

      <button
        type="button"
        class="flex min-h-[44px] w-full cursor-pointer items-center justify-between px-4 py-3 text-[11px] font-bold tracking-[1.4px] uppercase transition-colors duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        :class="
          isAdded
            ? 'border border-[#c81e2b] bg-[#c81e2b] text-white hover:bg-[#ed3541]'
            : 'border border-[#0b0b0b] bg-[#0b0b0b] text-white hover:border-[#c81e2b] hover:bg-[#c81e2b]'
        "
        @click="emit('select', pkg)"
      >
        <span>{{ ctaLabel }}</span>
        <span class="transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true">
          {{ isAdded ? '✓' : '→' }}
        </span>
      </button>
    </div>
  </article>
</template>
