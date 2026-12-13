<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import {
  CONTENT_FORMAT_LABELS,
  IG_COLLAB_MAX_ACCOUNTS,
  evaluateBundleVsAlaCarte,
  formatCompactIdr,
  formatIdr,
  getAccountFormatPrice,
  isAccountSellableForFormat,
  type CatalogPackage,
  type DirectContentFormat,
  type MediaAccount,
  type PublicationStyle,
  type RegionGroup,
} from '~/data/catalog'

const props = defineProps<{
  isOpen: boolean
  pkg: CatalogPackage | null
  accounts: readonly MediaAccount[]
  regionGroups: readonly RegionGroup[]
  initialSelectedIds?: readonly string[]
  initialPublicationStyle?: PublicationStyle
  editingItemId?: string | null
  replaceItemIds?: readonly string[]
}>()

const emit = defineEmits<{
  close: []
  confirm: [payload: {
    pkg: CatalogPackage
    selectedAccountIds: string[]
    publicationStyle: PublicationStyle
    editingItemId?: string | null
    replaceItemIds?: readonly string[]
  }]
  switchToAlaCarte: [payload: {
    contentFormat: DirectContentFormat
    selectedAccountIds: string[]
    publicationStyle: PublicationStyle
  }]
}>()

const drawerPanelRef = ref<HTMLElement | null>(null)
const closeButtonRef = ref<HTMLButtonElement | null>(null)
const selectedIds = ref<string[]>([])
const publicationStyle = ref<PublicationStyle>('SEPARATE')
const activeRegion = ref<string>('ALL')
const notice = ref('')

const isOpenRef = computed(() => props.isOpen)
useModalAccessibility({
  isOpen: isOpenRef,
  panelRef: drawerPanelRef,
  initialFocusRef: closeButtonRef,
  onClose: () => emit('close'),
})

const format = computed<DirectContentFormat>(() =>
  props.pkg?.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
)

const eligibleAccounts = computed(() =>
  props.accounts.filter((acc) => isAccountSellableForFormat(acc, format.value)),
)

const visibleAccounts = computed(() => {
  if (activeRegion.value === 'ALL') return eligibleAccounts.value
  return eligibleAccounts.value.filter((acc) => acc.regionCode === activeRegion.value)
})

const requiredCount = computed(() => props.pkg?.requiredAccountCount ?? 0)
const remainingSlots = computed(() => Math.max(0, requiredCount.value - selectedIds.value.length))
const isComplete = computed(() => requiredCount.value > 0 && selectedIds.value.length === requiredCount.value)

const comparison = computed(() => {
  if (!props.pkg || selectedIds.value.length === 0) return null
  return evaluateBundleVsAlaCarte(props.pkg, selectedIds.value, eligibleAccounts.value)
})

watch(
  () => [props.isOpen, props.pkg?.id, props.initialSelectedIds?.join(',')] as const,
  ([open]) => {
    if (!open || !props.pkg) return
    activeRegion.value = 'ALL'
    notice.value = ''
    publicationStyle.value = props.initialPublicationStyle ?? 'SEPARATE'
    const validSet = new Set(eligibleAccounts.value.map((a) => a.id))
    const prefilled = (props.initialSelectedIds ?? []).filter((id) => validSet.has(id))
    selectedIds.value = Array.from(new Set(prefilled)).slice(0, props.pkg.requiredAccountCount)
  },
  { immediate: true },
)

function toggleAccount(accountId: string) {
  notice.value = ''
  if (selectedIds.value.includes(accountId)) {
    selectedIds.value = selectedIds.value.filter((id) => id !== accountId)
    return
  }
  if (selectedIds.value.length >= requiredCount.value) {
    notice.value = `Kuota ${props.pkg?.badgeLabel} sudah penuh (${requiredCount.value} akun). Hapus salah satu akun dulu untuk mengganti.`
    return
  }
  selectedIds.value = [...selectedIds.value, accountId]
}

function applyRecommendedSelection() {
  if (!props.pkg) return
  const validSet = new Set(eligibleAccounts.value.map((a) => a.id))
  selectedIds.value = props.pkg.includedAccountIds
    .filter((id) => validSet.has(id))
    .slice(0, props.pkg.requiredAccountCount)
  notice.value = ''
}

function handleConfirm() {
  if (!props.pkg) return
  if (!isComplete.value) {
    notice.value = `Pilih tepat ${requiredCount.value} akun terlebih dahulu (masih kurang ${remainingSlots.value} akun).`
    return
  }
  emit('confirm', {
    pkg: props.pkg,
    selectedAccountIds: [...selectedIds.value],
    publicationStyle: publicationStyle.value,
    editingItemId: props.editingItemId ?? null,
    replaceItemIds: props.replaceItemIds ?? [],
  })
}

function handleSwitchToAlaCarte() {
  if (selectedIds.value.length === 0) return
  emit('switchToAlaCarte', {
    contentFormat: format.value,
    selectedAccountIds: [...selectedIds.value],
    publicationStyle: publicationStyle.value,
  })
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
        v-if="isOpen && pkg"
        class="fixed inset-0 z-[120] flex justify-end bg-black/75 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="allin-picker-title"
        @click.self="emit('close')"
      >
        <div
          ref="drawerPanelRef"
          tabindex="-1"
          data-lenis-prevent
          class="flex h-full w-full max-w-[640px] flex-col border-l border-[#292929] bg-[#0b0b0b] text-white focus:outline-none"
        >
          <!-- Header -->
          <div class="flex shrink-0 items-start justify-between gap-4 border-b border-[#292929] px-6 py-5 max-[700px]:px-5">
            <div>
              <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.8px] text-[#ed3541] uppercase">
                <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
                {{ pkg.badgeLabel }} · {{ pkg.sku }}
              </div>
              <h2 id="allin-picker-title" class="mt-1.5 mb-0 text-[20px] font-extrabold leading-tight tracking-[-0.03em]">
                {{ pkg.name }}
              </h2>
              <div class="mt-1 text-[12px] text-[#ccc]">
                Harga Bundel Tetap: <strong class="text-white tabular-nums">{{ formatIdr(pkg.priceIdr) }}</strong>
              </div>
            </div>
            <button
              ref="closeButtonRef"
              type="button"
              class="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center border border-[#333] text-[14px] text-[#ccc] transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              aria-label="Tutup pemilih akun paket All In"
              @click="emit('close')"
            >
              ✕
            </button>
          </div>

          <!-- Scrollable Content -->
          <div class="flex-1 space-y-6 overflow-y-auto px-6 py-5 max-[700px]:px-5">
            <!-- Gaya Tayang (Hanya Feed/Reels; Instastory selalu 24 jam per akun) -->
            <div v-if="format === 'FEED_REELS'">
              <div class="mb-2.5 text-[10px] font-bold tracking-[1.5px] text-[#a3a3a3] uppercase">
                01 / GAYA PENAYANGAN ({{ CONTENT_FORMAT_LABELS[format] }})
              </div>
              <div class="grid grid-cols-2 gap-2.5" role="group" aria-label="Pilih gaya penayangan">
                <button
                  type="button"
                  class="min-h-[54px] cursor-pointer border px-3.5 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                  :class="publicationStyle === 'SEPARATE' ? 'border-[#ed3541] bg-[#1a1a1a] text-white' : 'border-[#292929] bg-[#141414] text-[#bbb] hover:border-white/30'"
                  :aria-pressed="publicationStyle === 'SEPARATE'"
                  @click="publicationStyle = 'SEPARATE'"
                >
                  <div class="text-[12px] font-bold">Post Sendiri</div>
                  <div class="mt-0.5 text-[10px] text-[#a3a3a3]">Tayang terpisah di tiap akun</div>
                </button>
                <button
                  type="button"
                  class="min-h-[54px] cursor-pointer border px-3.5 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                  :class="publicationStyle === 'COLLAB' ? 'border-[#ed3541] bg-[#1a1a1a] text-white' : 'border-[#292929] bg-[#141414] text-[#bbb] hover:border-white/30'"
                  :aria-pressed="publicationStyle === 'COLLAB'"
                  @click="publicationStyle = 'COLLAB'"
                >
                  <div class="text-[12px] font-bold">Collab</div>
                  <div class="mt-0.5 text-[10px] text-[#a3a3a3]">Postingan kolaborasi bersama</div>
                </button>
              </div>
              <p
                v-if="publicationStyle === 'COLLAB' && requiredCount > IG_COLLAB_MAX_ACCOUNTS"
                class="mt-2 mb-0 border-l-2 border-[#ed3541] pl-3 text-[11px] leading-[1.5] text-[#ccc]"
              >
                Instagram membatasi maksimal {{ IG_COLLAB_MAX_ACCOUNTS }} akun dalam 1 postingan Collab. Untuk {{ requiredCount }} akun,
                tim Admin akan membaginya menjadi 2 klaster Collab (5 + 5 akun) tanpa biaya tambahan.
              </p>
            </div>
            <div v-else class="border border-[#292929] bg-[#141414] px-4 py-3 text-[12px] text-[#ccc]">
              <span class="font-bold text-white">Instastory 24 Jam:</span>
              ditayangkan masing-masing di {{ requiredCount }} akun pilihan Anda dengan dukungan stiker tautan CTA.
            </div>

            <!-- Pemilih Akun -->
            <div>
              <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span class="text-[10px] font-bold tracking-[1.5px] text-[#a3a3a3] uppercase">
                  {{ format === 'FEED_REELS' ? '02' : '01' }} / PILIH TEPAT {{ requiredCount }} AKUN ({{ selectedIds.length }}/{{ requiredCount }})
                </span>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    class="cursor-pointer border border-[#333] px-2.5 py-1.5 text-[10px] font-semibold tracking-[1px] text-[#ccc] uppercase hover:border-white hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-sm:min-h-[44px]"
                    @click="applyRecommendedSelection"
                  >
                    ISI REKOMENDASI
                  </button>
                  <button
                    v-if="selectedIds.length > 0"
                    type="button"
                    class="cursor-pointer border border-[#333] px-2.5 py-1.5 text-[10px] tracking-[1px] text-[#a3a3a3] uppercase hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-sm:min-h-[44px]"
                    @click="selectedIds = []"
                  >
                    RESET
                  </button>
                </div>
              </div>

              <!-- Filter Wilayah -->
              <div class="mb-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  class="min-h-[36px] cursor-pointer px-3 py-1.5 text-[10px] tracking-[0.8px] uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-sm:min-h-[44px]"
                  :class="activeRegion === 'ALL' ? 'bg-white font-bold text-[#0b0b0b]' : 'border border-[#292929] text-[#bbb] hover:border-white/40'"
                  @click="activeRegion = 'ALL'"
                >
                  Semua ({{ eligibleAccounts.length }})
                </button>
                <button
                  v-for="group in regionGroups"
                  :key="group.code"
                  type="button"
                  class="min-h-[36px] cursor-pointer px-3 py-1.5 text-[10px] tracking-[0.8px] uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-sm:min-h-[44px]"
                  :class="activeRegion === group.code ? 'bg-white font-bold text-[#0b0b0b]' : 'border border-[#292929] text-[#bbb] hover:border-white/40'"
                  @click="activeRegion = group.code"
                >
                  {{ group.label }}
                </button>
              </div>

              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  v-for="account in visibleAccounts"
                  :key="account.id"
                  type="button"
                  class="flex min-h-[54px] cursor-pointer items-center justify-between gap-2 border px-3 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                  :class="
                    selectedIds.includes(account.id)
                      ? 'border-[#ed3541] bg-[#1a1a1a] text-white'
                      : selectedIds.length >= requiredCount
                        ? 'border-[#222] bg-[#101010] text-[#666]'
                        : 'border-[#292929] bg-[#141414] text-[#ddd] hover:border-white/35'
                  "
                  :aria-pressed="selectedIds.includes(account.id)"
                  @click="toggleAccount(account.id)"
                >
                  <div class="min-w-0">
                    <div class="truncate text-[12px] font-bold">{{ account.name }}</div>
                    <div class="truncate text-[10px] text-[#a3a3a3]">
                      {{ account.handle }} · Satuan {{ formatCompactIdr(getAccountFormatPrice(account, format)!) }}
                    </div>
                  </div>
                  <span
                    class="shrink-0 text-[11px] font-bold"
                    :class="selectedIds.includes(account.id) ? 'text-[#ed3541]' : 'text-[#737373]'"
                    aria-hidden="true"
                  >
                    {{ selectedIds.includes(account.id) ? '✓' : selectedIds.length >= requiredCount ? 'PENUH' : '+' }}
                  </span>
                </button>
              </div>
            </div>

            <p v-if="notice" role="alert" class="m-0 border border-[#ed3541] bg-[#1a1012] px-3.5 py-2.5 text-[12px] text-white">
              {{ notice }}
            </p>
          </div>

          <!-- Sticky Footer (Selalu Tampilkan Perbandingan Hemat di Atas CTA) -->
          <div class="shrink-0 space-y-3 border-t border-[#292929] bg-[#111] px-6 py-4 max-[700px]:px-5">
            <div
              v-if="isComplete && comparison && comparison.isAlaCarteCheaper"
              role="status"
              aria-live="polite"
              class="border border-[#ed3541] bg-[#1a1012] p-3.5"
            >
              <div class="text-[10px] font-bold tracking-[1.4px] text-[#ed3541] uppercase">
                TARIF SATUAN LEBIH HEMAT {{ formatIdr(comparison.savingsVsBundleIdr) }}
              </div>
              <p class="mt-1 mb-2.5 text-[11px] leading-[1.5] text-[#e5e5e5]">
                Total eceran {{ requiredCount }} akun ini hanya <strong>{{ formatIdr(comparison.alaCartePriceIdr) }}</strong>
                (lebih hemat dari {{ formatIdr(pkg.priceIdr) }}).
              </p>
              <button
                type="button"
                class="min-h-[44px] w-full cursor-pointer border border-white bg-white px-3.5 py-2 text-[10px] font-bold tracking-[1.2px] text-[#0b0b0b] uppercase transition-colors hover:border-[#c81e2b] hover:bg-[#c81e2b] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                @click="handleSwitchToAlaCarte"
              >
                GUNAKAN TARIF SATUAN SAJA ({{ formatIdr(comparison.alaCartePriceIdr) }}) →
              </button>
            </div>

            <div
              v-else-if="isComplete && comparison && comparison.alaCartePriceIdr > pkg.priceIdr"
              class="border border-white/20 bg-[#141414] px-3.5 py-2.5 text-[11px] text-[#e5e5e5]"
            >
              Pilihan tepat: <strong class="text-[#ed3541]">hemat {{ formatIdr(comparison.alaCartePriceIdr - pkg.priceIdr) }}</strong>
              dibanding tarif satuan ({{ formatIdr(comparison.alaCartePriceIdr) }}).
            </div>

            <div class="flex items-baseline justify-between gap-2">
              <span class="text-[11px] text-[#a3a3a3]">
                {{ isComplete ? `Siap (${requiredCount}/${requiredCount} akun)` : `Pilih ${remainingSlots} akun lagi` }}
              </span>
              <span class="text-[22px] font-black tracking-[-0.03em] text-white tabular-nums">
                {{ formatIdr(pkg.priceIdr) }}
              </span>
            </div>
            <button
              type="button"
              class="flex min-h-[46px] w-full cursor-pointer items-center justify-between px-4 py-3 text-[11px] font-bold tracking-[1.4px] uppercase transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              :class="
                isComplete
                  ? 'bg-[#c81e2b] text-white hover:bg-[#ed3541]'
                  : 'cursor-not-allowed bg-[#262626] text-[#888]'
              "
              :disabled="!isComplete"
              @click="handleConfirm"
            >
              <span>{{ editingItemId ? 'SIMPAN PERUBAHAN PAKET' : 'TAMBAH KE NOTA PESANAN' }}</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
