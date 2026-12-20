<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  formatCompactIdr,
  formatIdr,
  getAccountFormatPrice,
  type DirectContentFormat,
  type MediaAccount,
  type RegionGroup,
  type SmartSavingsSuggestion,
} from '~/data/catalog'

const props = defineProps<{
  accounts: readonly MediaAccount[]
  regionGroups: readonly RegionGroup[]
  isSelected: (accountId: string, format: DirectContentFormat) => boolean
  savingsSuggestions: readonly SmartSavingsSuggestion[]
}>()

const emit = defineEmits<{
  toggle: [payload: { accountId: string; format: DirectContentFormat }]
  applySavings: [suggestion: SmartSavingsSuggestion]
}>()

const activeRegion = ref<string>('ALL')

watch(
  () => props.regionGroups,
  (groups) => {
    if (activeRegion.value !== 'ALL' && !groups.some((g) => g.code === activeRegion.value)) {
      activeRegion.value = 'ALL'
    }
  },
)

const visibleAccounts = computed(() => {
  if (activeRegion.value === 'ALL') return props.accounts
  return props.accounts.filter((acc) => acc.regionCode === activeRegion.value)
})

const groupedDisplay = computed(() => {
  if (activeRegion.value !== 'ALL') {
    const group = props.regionGroups.find((g) => g.code === activeRegion.value)
    return [{
      code: activeRegion.value,
      label: group?.label ?? activeRegion.value,
      accounts: visibleAccounts.value,
    }]
  }
  return props.regionGroups.map((group) => ({
    code: group.code,
    label: group.label,
    accounts: props.accounts.filter((acc) => acc.regionCode === group.code),
  }))
})

const upgradeSuggestions = computed(() =>
  props.savingsSuggestions.filter((s) => s.direction === 'UPGRADE_TO_ALL_IN'),
)

function feedPrice(acc: MediaAccount): number | null {
  return getAccountFormatPrice(acc, 'FEED_REELS')
}

function storyPrice(acc: MediaAccount): number | null {
  return getAccountFormatPrice(acc, 'INSTASTORY')
}
</script>

<template>
  <div class="mt-8">
    <!-- Top Instruction & Region Filter -->
    <div class="flex flex-col gap-4 border border-black/15 bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
      <div class="max-w-[560px]">
        <div class="text-[10px] font-bold tracking-[1.6px] text-[#b81d28] uppercase">
          TARIF SATUAN RESMI · GABUNG FEED &amp; STORY DALAM 1 NOTA
        </div>
        <p class="mt-1 mb-0 text-[12px] leading-[1.6] text-[#525252]">
          Klik <strong>+ Feed/Reels</strong> dan <strong>+ Instastory</strong> pada akun mana saja yang dibutuhkan.
          Semua pilihan langsung masuk ke <strong>1 nota &amp; 1 kali checkout</strong> — dan sistem otomatis memberi tahu jika Paket All In lebih hemat.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Filter wilayah akun satuan">
        <button
          type="button"
          class="min-h-[44px] cursor-pointer px-3.5 py-2 text-[11px] tracking-[0.6px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
          :class="activeRegion === 'ALL' ? 'bg-[#0b0b0b] font-semibold text-white' : 'border border-black/15 bg-[#f6f5f2] text-[#333] hover:border-[#0b0b0b]'"
          :aria-pressed="activeRegion === 'ALL'"
          @click="activeRegion = 'ALL'"
        >
          Semua ({{ accounts.length }})
        </button>
        <button
          v-for="group in regionGroups"
          :key="group.code"
          type="button"
          class="min-h-[44px] cursor-pointer px-3.5 py-2 text-[11px] tracking-[0.6px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
          :class="activeRegion === group.code ? 'bg-[#0b0b0b] font-semibold text-white' : 'border border-black/15 bg-[#f6f5f2] text-[#333] hover:border-[#0b0b0b]'"
          :aria-pressed="activeRegion === group.code"
          @click="activeRegion = group.code"
        >
          {{ group.label }} ({{ group.accountIds.length }})
        </button>
      </div>
    </div>

    <!-- Live Smart Savings Advisor Banner (Upgrade to All In) -->
    <div
      v-for="suggestion in upgradeSuggestions"
      :key="suggestion.id"
      role="status"
      aria-live="polite"
      class="mt-4 flex flex-col justify-between gap-4 border-2 border-[#ed3541] bg-[#0b0b0b] p-5 text-white md:flex-row md:items-center"
    >
      <div class="min-w-0">
        <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.6px] text-[#ed3541] uppercase">
          <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
          REKOMENDASI LEBIH HEMAT
        </div>
        <div class="mt-1 text-[16px] font-extrabold tracking-[-0.02em] text-white">
          {{ suggestion.headline }}
        </div>
        <p class="mt-1 mb-0 text-[12px] leading-[1.55] text-[#ccc]">
          {{ suggestion.detail }}
        </p>
      </div>
      <button
        type="button"
        class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 bg-[#c81e2b] px-4 py-2.5 text-[11px] font-bold tracking-[1.3px] text-white uppercase transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        @click="emit('applySavings', suggestion)"
      >
        <span>{{ suggestion.ctaLabel }}</span>
        <span aria-hidden="true">→</span>
      </button>
    </div>

    <!-- Regional Account Tables -->
    <div class="mt-6 space-y-8">
      <div v-for="section in groupedDisplay" :key="section.code">
        <div class="mb-3 flex items-center justify-between border-b border-[#0b0b0b] pb-2">
          <h3 class="m-0 text-[12px] font-extrabold tracking-[1.8px] text-[#0b0b0b] uppercase">
            {{ section.label }}
          </h3>
          <span class="text-[11px] font-semibold text-[#525252]">
            {{ section.accounts.length }} Akun Resmi
          </span>
        </div>

        <div class="divide-y divide-black/10 border border-black/15 bg-white">
          <div
            v-for="(account, idx) in section.accounts"
            :key="account.id"
            class="flex flex-col justify-between gap-3.5 px-4 py-3.5 transition-colors hover:bg-[#faf9f6] sm:flex-row sm:items-center sm:px-5"
          >
            <div class="flex min-w-0 items-center gap-3">
              <span class="w-5 shrink-0 text-[10px] font-bold text-[#525252] tabular-nums">
                {{ String(idx + 1).padStart(2, '0') }}
              </span>
              <img
                v-if="account.logoPath"
                :src="account.logoPath"
                :alt="`Logo ${account.name}`"
                class="h-9 w-9 shrink-0 border border-black/10 object-cover"
                loading="lazy"
              />
              <span
                v-else
                class="flex h-9 w-9 shrink-0 items-center justify-center bg-[#0b0b0b] text-[11px] font-black text-white"
                aria-hidden="true"
              >
                {{ account.monogram }}
              </span>
              <div class="min-w-0">
                <div class="truncate text-[14px] font-bold text-[#0b0b0b]">{{ account.name }}</div>
                <div class="truncate text-[11px] text-[#595959]">{{ account.handle }}</div>
              </div>
            </div>

            <!-- Dual Format Price Buttons -->
            <div class="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                v-if="feedPrice(account) !== null"
                type="button"
                class="inline-flex min-h-[44px] cursor-pointer items-center justify-between gap-2.5 border px-3.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] sm:min-w-[172px]"
                :class="
                  isSelected(account.id, 'FEED_REELS')
                    ? 'border-[#ed3541] bg-[#0b0b0b] text-white'
                    : 'border-black/20 bg-white text-[#0b0b0b] hover:border-[#0b0b0b]'
                "
                :aria-pressed="isSelected(account.id, 'FEED_REELS')"
                :aria-label="`FEED / REELS ${formatCompactIdr(feedPrice(account)!)} — ${isSelected(account.id, 'FEED_REELS') ? 'Hapus' : 'Tambah'} ${account.handle} (${formatIdr(feedPrice(account)!)})`"
                @click="emit('toggle', { accountId: account.id, format: 'FEED_REELS' })"
              >
                <span>
                  <span
                    class="block text-[9px] font-bold tracking-[1.1px] uppercase"
                    :class="isSelected(account.id, 'FEED_REELS') ? 'text-[#ed3541]' : 'text-[#595959]'"
                  >
                    FEED / REELS
                  </span>
                  <span class="block text-[13px] font-extrabold tabular-nums">
                    {{ formatCompactIdr(feedPrice(account)!) }}
                  </span>
                </span>
                <span
                  class="text-[12px] font-bold"
                  :class="isSelected(account.id, 'FEED_REELS') ? 'text-[#ed3541]' : 'text-[#525252]'"
                  aria-hidden="true"
                >
                  {{ isSelected(account.id, 'FEED_REELS') ? '✓' : '+' }}
                </span>
              </button>

              <button
                v-if="storyPrice(account) !== null"
                type="button"
                class="inline-flex min-h-[44px] cursor-pointer items-center justify-between gap-2.5 border px-3.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] sm:min-w-[162px]"
                :class="
                  isSelected(account.id, 'INSTASTORY')
                    ? 'border-[#ed3541] bg-[#0b0b0b] text-white'
                    : 'border-black/20 bg-[#f6f5f2] text-[#0b0b0b] hover:border-[#0b0b0b] hover:bg-white'
                "
                :aria-pressed="isSelected(account.id, 'INSTASTORY')"
                :aria-label="`INSTASTORY ${formatCompactIdr(storyPrice(account)!)} — ${isSelected(account.id, 'INSTASTORY') ? 'Hapus' : 'Tambah'} ${account.handle} (${formatIdr(storyPrice(account)!)})`"
                @click="emit('toggle', { accountId: account.id, format: 'INSTASTORY' })"
              >
                <span>
                  <span
                    class="block text-[9px] font-bold tracking-[1.1px] uppercase"
                    :class="isSelected(account.id, 'INSTASTORY') ? 'text-[#ed3541]' : 'text-[#595959]'"
                  >
                    INSTASTORY
                  </span>
                  <span class="block text-[13px] font-extrabold tabular-nums">
                    {{ formatCompactIdr(storyPrice(account)!) }}
                  </span>
                </span>
                <span
                  class="text-[12px] font-bold"
                  :class="isSelected(account.id, 'INSTASTORY') ? 'text-[#ed3541]' : 'text-[#525252]'"
                  aria-hidden="true"
                >
                  {{ isSelected(account.id, 'INSTASTORY') ? '✓' : '+' }}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

