<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { CheckCircle2, ExternalLink, Layers, Plus, RotateCcw, Search, Sparkles, Users } from '@lucide/vue'
import AdminAccountEditorModal from '~/components/admin/AdminAccountEditorModal.vue'
import AdminCatalogAccountsPanel from '~/components/admin/AdminCatalogAccountsPanel.vue'
import AdminCatalogPackagesPanel from '~/components/admin/AdminCatalogPackagesPanel.vue'
import AdminPackageEditorModal from '~/components/admin/AdminPackageEditorModal.vue'
import { useCatalogData } from '~/composables/useCatalogData'
import { ADMIN_REGION_OPTIONS } from '~/data/admin-catalog'
import type { CatalogPackage, MediaAccount } from '~/data/catalog'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
})

useSeoMeta({
  title: 'Kelola Katalog & Tarif · Admin Hallopedia',
  robots: 'noindex, nofollow',
})

const {
  accounts: activePublicAccounts,
  sellableAccounts,
  packages: activePublicPackages,
  allManagedAccounts,
  allManagedPackages,
  hasCustomCatalogOverrides,
  hydrateCatalogOverrides,
  toggleAccountActive,
  deleteCustomAccount,
  togglePackageActive,
  deleteCustomPackage,
  resetCatalogToBaseline,
} = useCatalogData()

const activeTab = ref<'ACCOUNTS' | 'PACKAGES'>('ACCOUNTS')
const regionFilter = ref<string>('ALL')
const accountStatusFilter = ref<'ALL' | 'SELLABLE' | 'HUB' | 'INACTIVE'>('ALL')
const packageFormatFilter = ref<'ALL' | 'FEED_REELS' | 'INSTASTORY' | 'VISIT_BUNDLE'>('ALL')
const searchQuery = ref('')
const feedbackMessage = ref('')
const feedbackError = ref('')
const isResetConfirmOpen = ref(false)
const pendingDelete = ref<
  { kind: 'ACCOUNT'; item: MediaAccount } | { kind: 'PACKAGE'; item: CatalogPackage } | null
>(null)
const pendingDeleteRef = ref<HTMLElement | null>(null)

const accountModal = ref<{ isOpen: boolean; account: MediaAccount | null; forceSellable: boolean }>({
  isOpen: false,
  account: null,
  forceSellable: false,
})
const packageModal = ref<{ isOpen: boolean; pkg: CatalogPackage | null }>({ isOpen: false, pkg: null })

onMounted(() => {
  hydrateCatalogOverrides(true)
})

const hallopediaHubAccount = computed(() => allManagedAccounts.value.find((a) => a.id === 'hallopedia') ?? null)
const showHallopediaActivationCard = computed(() => Boolean(hallopediaHubAccount.value && !hallopediaHubAccount.value.isSellable))

const hasActiveAccountFilters = computed(
  () => regionFilter.value !== 'ALL' || accountStatusFilter.value !== 'ALL' || searchQuery.value.trim().length > 0,
)
const hasActivePackageFilters = computed(
  () => packageFormatFilter.value !== 'ALL' || searchQuery.value.trim().length > 0,
)

const filteredAccounts = computed(() => {
  const needle = searchQuery.value.trim().toLowerCase()
  return allManagedAccounts.value.filter((acc) => {
    if (regionFilter.value !== 'ALL' && acc.regionCode !== regionFilter.value) return false
    if (accountStatusFilter.value === 'SELLABLE' && (!acc.isActive || !acc.isSellable)) return false
    if (accountStatusFilter.value === 'HUB' && (!acc.isActive || acc.isSellable)) return false
    if (accountStatusFilter.value === 'INACTIVE' && acc.isActive) return false
    return !needle || `${acc.name} ${acc.handle} ${acc.regionLabel}`.toLowerCase().includes(needle)
  })
})

const filteredPackages = computed(() => {
  const needle = searchQuery.value.trim().toLowerCase()
  return allManagedPackages.value.filter((pkg) => {
    if (packageFormatFilter.value !== 'ALL' && pkg.contentFormat !== packageFormatFilter.value) return false
    return !needle || `${pkg.sku} ${pkg.name} ${pkg.tagline}`.toLowerCase().includes(needle)
  })
})

function resetFilters() {
  regionFilter.value = 'ALL'
  accountStatusFilter.value = 'ALL'
  packageFormatFilter.value = 'ALL'
  searchQuery.value = ''
}

function openAccountEditor(account: MediaAccount | null, forceSellable: boolean = false) {
  feedbackError.value = ''
  accountModal.value = { isOpen: true, account, forceSellable }
}

function openPackageEditor(pkg: CatalogPackage | null) {
  feedbackError.value = ''
  packageModal.value = { isOpen: true, pkg }
}

function handleToggleAccount(acc: MediaAccount) {
  feedbackError.value = ''
  toggleAccountActive(acc.id)
  feedbackMessage.value = acc.isActive
    ? `Akun ${acc.handle} dinonaktifkan dari Storefront (riwayat pesanan lama tetap aman).`
    : `Akun ${acc.handle} diaktifkan kembali ke jaringan publik.`
}

function focusPendingDeleteBanner() {
  if (!import.meta.client) return
  nextTick(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    pendingDeleteRef.value?.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' })
    pendingDeleteRef.value?.focus({ preventScroll: true })
  })
}

function handleDeleteAccount(acc: MediaAccount) {
  feedbackError.value = ''
  isResetConfirmOpen.value = false
  pendingDelete.value = { kind: 'ACCOUNT', item: acc }
  focusPendingDeleteBanner()
}

function handleTogglePackage(pkg: CatalogPackage) {
  feedbackError.value = ''
  const wasActive = pkg.isActive !== false
  togglePackageActive(pkg.id)
  feedbackMessage.value = wasActive
    ? `Paket ${pkg.sku} diarsipkan dari Storefront.`
    : `Paket ${pkg.sku} diaktifkan kembali ke Storefront.`
}

function handleDeletePackage(pkg: CatalogPackage) {
  feedbackError.value = ''
  isResetConfirmOpen.value = false
  pendingDelete.value = { kind: 'PACKAGE', item: pkg }
  focusPendingDeleteBanner()
}

function handleConfirmPendingDelete() {
  if (!pendingDelete.value) return
  feedbackError.value = ''
  if (pendingDelete.value.kind === 'ACCOUNT') {
    const target = pendingDelete.value.item
    const res = deleteCustomAccount(target.id)
    pendingDelete.value = null
    if (!res.ok) { feedbackError.value = res.error; return }
    feedbackMessage.value = `Akun kustom ${target.handle} dihapus permanen dari katalog.`
    return
  }
  const target = pendingDelete.value.item
  const res = deleteCustomPackage(target.id)
  pendingDelete.value = null
  if (!res.ok) { feedbackError.value = res.error; return }
  feedbackMessage.value = `Paket kustom ${target.sku} dihapus permanen dari katalog.`
}

function handleCatalogTabKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const nextTab = activeTab.value === 'ACCOUNTS' ? 'PACKAGES' : 'ACCOUNTS'
  activeTab.value = nextTab
  nextTick(() => document.getElementById(`catalog-admin-tab-${nextTab}`)?.focus())
}

function handleConfirmResetBaseline() {
  resetCatalogToBaseline()
  isResetConfirmOpen.value = false
  pendingDelete.value = null
  feedbackError.value = ''
  feedbackMessage.value = 'Katalog dikembalikan ke daftar resmi bawaan (15 akun jual + @hallopedia.id + 6 paket).'
}
</script>

<template>
  <div class="space-y-5">
    <section class="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--adm-border)] pb-4">
      <div>
        <h1 class="m-0 text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-0.035em] text-[var(--adm-text)]">
          Kelola Katalog <span class="text-[var(--adm-accent-text)]">&amp; Tarif.</span>
        </h1>
        <p class="mt-1 mb-0 text-[13px] text-[var(--adm-text-muted)]">
          Perubahan tarif, status jual, dan paket langsung tersinkron ke Storefront, Smart Savings, dan Checkout baru tanpa mengubah nota pesanan lama.
        </p>

        <div class="mt-4 flex items-center gap-5" role="tablist" aria-label="Pilih tab manajemen katalog" @keydown="handleCatalogTabKeydown">
          <button
            id="catalog-admin-tab-ACCOUNTS" type="button" role="tab" :aria-selected="activeTab === 'ACCOUNTS'" aria-controls="catalog-admin-panel-ACCOUNTS" :tabindex="activeTab === 'ACCOUNTS' ? 0 : -1"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent pb-2 text-[12px] font-bold transition-colors"
            :class="activeTab === 'ACCOUNTS' ? 'border-[#c81e2b] text-[var(--adm-text)]' : 'border-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="activeTab = 'ACCOUNTS'"
          >
            <Users class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Akun Media ({{ allManagedAccounts.length }})</span>
          </button>
          <button
            id="catalog-admin-tab-PACKAGES" type="button" role="tab" :aria-selected="activeTab === 'PACKAGES'" aria-controls="catalog-admin-panel-PACKAGES" :tabindex="activeTab === 'PACKAGES' ? 0 : -1"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent pb-2 text-[12px] font-bold transition-colors"
            :class="activeTab === 'PACKAGES' ? 'border-[#c81e2b] text-[var(--adm-text)]' : 'border-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="activeTab = 'PACKAGES'"
          >
            <Layers class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Paket All In &amp; Visit ({{ allManagedPackages.length }})</span>
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <NuxtLink to="/#katalog" class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)] max-lg:min-h-[44px]">
          <span>Lihat Storefront</span>
          <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </NuxtLink>
        <button type="button" class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[#c81e2b] px-4 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] max-lg:min-h-[44px]" @click="activeTab === 'ACCOUNTS' ? openAccountEditor(null) : openPackageEditor(null)">
          <Plus class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
          <span>{{ activeTab === 'ACCOUNTS' ? 'Tambah Akun' : 'Tambah Paket' }}</span>
        </button>
      </div>
    </section>

    <section aria-label="Ringkasan status katalog" class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4">
        <div class="text-[11px] font-bold text-[var(--adm-text-muted)]">Akun Siap Jual</div>
        <div class="mt-2 flex items-baseline gap-2">
          <span class="text-[26px] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">{{ sellableAccounts.length }}</span>
          <span class="shrink-0 whitespace-nowrap rounded-full bg-[var(--adm-accent-soft)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-accent-text)]">Storefront</span>
        </div>
      </article>
      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4" style="animation-delay: 45ms">
        <div class="text-[11px] font-bold text-[var(--adm-text-muted)]">Total Akun Publik</div>
        <div class="mt-2 text-[26px] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">{{ activePublicAccounts.length }}</div>
      </article>
      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4" style="animation-delay: 90ms">
        <div class="text-[11px] font-bold text-[var(--adm-text-muted)]">Paket Aktif</div>
        <div class="mt-2 text-[26px] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">{{ activePublicPackages.length }}</div>
      </article>
      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4" style="animation-delay: 135ms">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold text-[var(--adm-text-muted)]">Status Sinkronisasi</span>
          <button
            v-if="hasCustomCatalogOverrides && !isResetConfirmOpen"
            type="button"
            class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--adm-text)] hover:border-[#c81e2b] hover:text-[var(--adm-accent-text)]"
            @click="isResetConfirmOpen = true"
          >
            <RotateCcw class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
        <div class="mt-2 text-[15px] font-extrabold text-[var(--adm-text)]">
          {{ hasCustomCatalogOverrides ? 'Tarif Kustom Aktif' : 'Katalog Resmi Bawaan' }}
        </div>
      </article>
    </section>

    <div v-if="isResetConfirmOpen" role="alert" class="admin-card flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 border-l-[#c81e2b] px-4 py-3 text-[12px]">
      <span class="font-semibold text-[var(--adm-text)]">Kembalikan seluruh tarif, status @hallopedia.id, dan paket ke daftar resmi bawaan (15 akun + 6 paket)?</span>
      <div class="flex items-center gap-2">
        <button type="button" class="min-h-[38px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541]" @click="handleConfirmResetBaseline">Ya, Reset Katalog</button>
        <button type="button" class="min-h-[38px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)]" @click="isResetConfirmOpen = false">Batal</button>
      </div>
    </div>

    <div ref="pendingDeleteRef" v-if="pendingDelete" role="alert" tabindex="-1" class="admin-card flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 border-l-[#c81e2b] px-4 py-3 text-[12px] focus:outline-none">
      <span class="font-semibold text-[var(--adm-text)]">
        Hapus permanen {{ pendingDelete.kind === 'ACCOUNT' ? `akun kustom ${pendingDelete.item.handle}` : `paket kustom ${pendingDelete.item.sku} (${pendingDelete.item.name})` }} dari katalog? Nota pesanan lama tetap aman.
      </span>
      <div class="flex items-center gap-2">
        <button type="button" class="min-h-[38px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541]" @click="handleConfirmPendingDelete">Ya, Hapus Permanen</button>
        <button type="button" class="min-h-[38px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)]" @click="pendingDelete = null">Batal</button>
      </div>
    </div>

    <div v-if="feedbackMessage" role="status" class="admin-card flex items-center gap-2.5 rounded-xl border-l-4 border-l-[var(--adm-success-border)] px-4 py-3 text-[13px] font-semibold text-[var(--adm-text)]">
      <CheckCircle2 class="h-4 w-4 shrink-0 text-[var(--adm-success-text)]" :stroke-width="2" aria-hidden="true" />
      <span>{{ feedbackMessage }}</span>
    </div>
    <div v-if="feedbackError" role="alert" class="adm-badge-crimson rounded-xl border border-l-4 border-l-[#c81e2b] px-4 py-3 text-[13px] font-semibold">
      {{ feedbackError }}
    </div>

    <section
      v-if="showHallopediaActivationCard && hallopediaHubAccount"
      class="rounded-2xl border border-[var(--adm-hero-border)] border-t-2 border-t-[#ed3541] bg-[var(--adm-hero-bg)] p-5 text-[var(--adm-hero-text)]"
    >
      <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="min-w-0">
          <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[#ff6b74] uppercase">
            <Sparkles class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>AKUN INDUK SIAP AKTIF KE DAFTAR JUAL</span>
          </div>
          <h2 class="mt-1.5 mb-0 text-[18px] font-extrabold text-[var(--adm-hero-text)]">Aktifkan @hallopedia.id ke Katalog Satuan &amp; All In</h2>
          <p class="mt-1 mb-0 max-w-[680px] text-[12px] leading-[1.6] text-[var(--adm-hero-muted)]">
            Tetapkan tarif Feed/Reels dan Instastory untuk langsung menaikkan katalog jual menjadi {{ sellableAccounts.length + 1 }} akun di Storefront.
          </p>
        </div>
        <button
          type="button"
          class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-white px-5 text-[12px] font-extrabold text-[#0b0b0b] transition-colors hover:bg-[#ed3541] hover:text-white"
          @click="openAccountEditor(hallopediaHubAccount, true)"
        >
          <Sparkles class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Tetapkan Tarif &amp; Aktifkan</span>
        </button>
      </div>
    </section>

    <section class="admin-card rounded-2xl p-4 sm:p-5">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_200px_200px]">
        <div class="relative sm:col-span-2 lg:col-span-1">
          <label for="admin-catalog-search" class="sr-only">Cari akun media atau paket katalog</label>
          <Search class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--adm-text-muted)]" :stroke-width="1.9" aria-hidden="true" />
          <input
            id="admin-catalog-search"
            v-model="searchQuery"
            type="search"
            :placeholder="activeTab === 'ACCOUNTS' ? 'Cari nama media, @handle, atau wilayah...' : 'Cari kode SKU, nama paket, atau deskripsi...'"
            class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] pr-3.5 pl-10 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>

        <template v-if="activeTab === 'ACCOUNTS'">
          <div>
            <label for="admin-catalog-region" class="sr-only">Filter wilayah</label>
            <select id="admin-catalog-region" v-model="regionFilter" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
              <option value="ALL">Semua Wilayah</option>
              <option v-for="reg in ADMIN_REGION_OPTIONS" :key="reg.code" :value="reg.code">{{ reg.label }}</option>
            </select>
          </div>
          <div>
            <label for="admin-catalog-acc-status" class="sr-only">Filter status jual akun</label>
            <select id="admin-catalog-acc-status" v-model="accountStatusFilter" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
              <option value="ALL">Semua Status Akun</option>
              <option value="SELLABLE">Siap Jual</option>
              <option value="HUB">Hub / Belum Dijual</option>
              <option value="INACTIVE">Nonaktif (Arsip)</option>
            </select>
          </div>
        </template>

        <div v-else>
          <label for="admin-catalog-pkg-format" class="sr-only">Filter kategori paket</label>
          <select id="admin-catalog-pkg-format" v-model="packageFormatFilter" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
            <option value="ALL">Semua Kategori Paket</option>
            <option value="FEED_REELS">All In Feed / Reels</option>
            <option value="INSTASTORY">All In Instastory</option>
            <option value="VISIT_BUNDLE">Paket Visit + Talent</option>
          </select>
        </div>
      </div>
    </section>

    <div v-if="activeTab === 'ACCOUNTS'" id="catalog-admin-panel-ACCOUNTS" role="tabpanel" aria-labelledby="catalog-admin-tab-ACCOUNTS">
      <AdminCatalogAccountsPanel :accounts="filteredAccounts" :has-active-filters="hasActiveAccountFilters" @edit="openAccountEditor($event)" @toggle-active="handleToggleAccount" @delete-custom="handleDeleteAccount" @reset-filters="resetFilters" />
    </div>

    <div v-else id="catalog-admin-panel-PACKAGES" role="tabpanel" aria-labelledby="catalog-admin-tab-PACKAGES">
      <AdminCatalogPackagesPanel :packages="filteredPackages" :all-accounts="allManagedAccounts" :has-active-filters="hasActivePackageFilters" @edit="openPackageEditor($event)" @toggle-active="handleTogglePackage" @delete-custom="handleDeletePackage" @reset-filters="resetFilters" />
    </div>

    <AdminAccountEditorModal :is-open="accountModal.isOpen" :account="accountModal.account" :force-sellable="accountModal.forceSellable" @close="accountModal = { isOpen: false, account: null, forceSellable: false }" @saved="accountModal = { isOpen: false, account: null, forceSellable: false }; feedbackMessage = $event" />
    <AdminPackageEditorModal :is-open="packageModal.isOpen" :pkg="packageModal.pkg" @close="packageModal = { isOpen: false, pkg: null }" @saved="packageModal = { isOpen: false, pkg: null }; feedbackMessage = $event" />
  </div>
</template>
