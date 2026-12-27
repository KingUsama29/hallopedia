<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import AllInPickerDrawer from '~/components/sections/catalog/AllInPickerDrawer.vue'
import CatalogAlaCarteList from '~/components/sections/catalog/CatalogAlaCarteList.vue'
import CatalogDraftBanner from '~/components/sections/catalog/CatalogDraftBanner.vue'
import CatalogPackageCard from '~/components/sections/catalog/CatalogPackageCard.vue'
import OrderNotaDrawer from '~/components/sections/catalog/OrderNotaDrawer.vue'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { useCatalogData } from '~/composables/useCatalogData'
import { useNotaComposer } from '~/composables/useNotaComposer'
import { formatIdr, type CatalogPackage, type DirectContentFormat, type PublicationStyle, type ResolvedNotaLineItem, type SmartSavingsSuggestion } from '~/data/catalog'

type CatalogTab = 'ALL_IN' | 'ALA_CARTE' | 'VISIT'

const catalogSection = ref<HTMLElement | null>(null)
const activeTab = ref<CatalogTab>('ALL_IN')
const isNotaOpen = ref(false)
const pickerState = ref<{ isOpen: boolean; pkg: CatalogPackage | null; initialIds: string[]; initialStyle: PublicationStyle; editingItemId: string | null; replaceItemIds: string[] }>({
  isOpen: false, pkg: null, initialIds: [], initialStyle: 'SEPARATE', editingItemId: null, replaceItemIds: [],
})

const { catalogState, accounts: allAccounts, sellableAccounts, packages: activePackages, sellableRegionGroups, hydrateCatalogOverrides, loadCatalog } = useCatalogData()
const composer = useNotaComposer({ accounts: allAccounts, packages: activePackages })
const { openWidget } = useAssistantWidget()
const route = useRoute()
const router = useRouter()

let animationContext: { revert: () => void } | undefined

const allInFeedPackages = computed(() =>
  activePackages.value.filter((pkg) => pkg.pricingStrategy === 'PICK_N_BUNDLE' && pkg.contentFormat === 'FEED_REELS'),
)
const allInStoryPackages = computed(() =>
  activePackages.value.filter((pkg) => pkg.pricingStrategy === 'PICK_N_BUNDLE' && pkg.contentFormat === 'INSTASTORY'),
)
const visitPackages = computed(() =>
  activePackages.value.filter((pkg) => pkg.serviceType === 'VISIT_PRODUCTION'),
)

const catalogTabs = computed<{ value: CatalogTab; label: string; meta: string }[]>(() => [
  { value: 'ALL_IN', label: 'Paket Hemat All In', meta: `${allInFeedPackages.value.length + allInStoryPackages.value.length} Paket` },
  { value: 'ALA_CARTE', label: `Tarif Satuan (${sellableAccounts.value.length} Akun)`, meta: 'Feed & Story' },
  { value: 'VISIT', label: 'Paket Visit + Talent', meta: `${visitPackages.value.length} Paket` },
])

function openAllInPicker(
  pkg: CatalogPackage,
  opts: { initialIds?: readonly string[]; initialStyle?: PublicationStyle; editingItemId?: string | null; replaceItemIds?: readonly string[] } = {},
) {
  pickerState.value = {
    isOpen: true,
    pkg,
    initialIds: [...(opts.initialIds ?? [])],
    initialStyle: opts.initialStyle ?? 'SEPARATE',
    editingItemId: opts.editingItemId ?? null,
    replaceItemIds: [...(opts.replaceItemIds ?? [])],
  }
}

function handlePackageSelect(pkg: CatalogPackage) {
  if (pkg.serviceType === 'VISIT_PRODUCTION') {
    composer.toggleVisitPackage(pkg)
    return
  }
  openAllInPicker(pkg)
}

function handlePickerConfirm(payload: {
  pkg: CatalogPackage
  selectedAccountIds: string[]
  publicationStyle: PublicationStyle
  editingItemId?: string | null
  replaceItemIds?: readonly string[]
}) {
  composer.upsertAllInBundle(payload)
  pickerState.value.isOpen = false
  isNotaOpen.value = true
}

function handlePickerSwitchToAlaCarte(payload: { contentFormat: DirectContentFormat; selectedAccountIds: string[]; publicationStyle: PublicationStyle }) {
  const removeIds = [
    ...(pickerState.value.editingItemId ? [pickerState.value.editingItemId] : []),
    ...pickerState.value.replaceItemIds,
  ]
  composer.replaceItemsWithAlaCarte({
    contentFormat: payload.contentFormat,
    selectedAccountIds: payload.selectedAccountIds,
    publicationStyle: payload.publicationStyle,
    removeItemIds: removeIds,
  })
  pickerState.value.isOpen = false
  isNotaOpen.value = true
}

function handleEditAllInLine(line: ResolvedNotaLineItem) {
  const pkg = activePackages.value.find((p) => p.id === line.packageId)
  if (!pkg) return
  isNotaOpen.value = false
  openAllInPicker(pkg, {
    initialIds: line.accounts.map((a) => a.account.id),
    initialStyle: line.publicationStyle ?? 'SEPARATE',
    editingItemId: line.id,
  })
}

function handleApplySavings(suggestion: SmartSavingsSuggestion) {
  if (suggestion.direction === 'UPGRADE_TO_ALL_IN' && suggestion.missingSlotsCount > 0) {
    const pkg = activePackages.value.find((p) => p.id === suggestion.targetPackageId)
    if (!pkg) return
    const firstAffected = composer.items.value.find((item) => suggestion.affectedItemIds.includes(item.id))
    const preservedStyle: PublicationStyle =
      pkg.contentFormat === 'FEED_REELS' && firstAffected?.itemKind === 'A_LA_CARTE' ? firstAffected.publicationStyle : 'SEPARATE'
    isNotaOpen.value = false
    openAllInPicker(pkg, { initialIds: suggestion.currentAccountIds, initialStyle: preservedStyle, replaceItemIds: suggestion.affectedItemIds })
    return
  }
  composer.applyDirectSavingsConversion(suggestion)
}

function handleCatalogTabKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const order: CatalogTab[] = ['ALL_IN', 'ALA_CARTE', 'VISIT']
  const nextIdx = (order.indexOf(activeTab.value) + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length
  activeTab.value = order[nextIdx]!
  nextTick(() => document.getElementById(`catalog-tab-${activeTab.value}`)?.focus())
}

async function handleProceedCheckout() {
  isNotaOpen.value = false
  await nextTick()
  await navigateTo('/checkout')
}

watch([activeTab, () => catalogState.value.status], async () => {
  if (!import.meta.client) return
  await nextTick()
  ScrollTrigger.refresh()
})

onMounted(async () => {
  await hydrateCatalogOverrides()
  composer.hydrateOrderDraft(allAccounts.value, activePackages.value)
  const section = catalogSection.value
  if (route.query.editDraft === '1' && composer.orderDraft.value) {
    section?.querySelector<HTMLElement>('#catalog-section-title')?.focus({ preventScroll: true })
    isNotaOpen.value = true
    const { editDraft: _removed, ...restQuery } = route.query
    void router.replace({ query: restQuery, hash: route.hash || '#katalog' })
  }
  if (!section || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  gsap.registerPlugin(ScrollTrigger)
  animationContext = gsap.context(() => {
    const headerItems = gsap.utils.toArray<HTMLElement>('[data-catalog-reveal]', section)
    const rules = gsap.utils.toArray<HTMLElement>('[data-catalog-rule]', section)
    const tl = gsap.timeline({ scrollTrigger: { trigger: section, start: 'top 82%', once: true } })
    if (rules.length) {
      tl.from(rules, { scaleX: 0, transformOrigin: 'left center', duration: 0.7, ease: 'power4.out', stagger: 0.08, force3D: true, clearProps: 'transform' })
    }
    if (headerItems.length) {
      tl.from(headerItems, { y: 18, opacity: 0, duration: 0.5, stagger: 0.06, ease: 'power3.out', force3D: true, clearProps: 'transform,opacity' }, '<0.05')
    }
  }, section)
})

onBeforeUnmount(() => {
  animationContext?.revert()
})
</script>

<template>
  <section
    id="katalog"
    ref="catalogSection"
    class="bg-[#f6f5f2] px-[6%] py-[clamp(96px,12vw,160px)] text-[#0b0b0b] max-[700px]:px-[5%] max-[700px]:py-[80px]"
    aria-labelledby="catalog-section-title"
  >
    <div class="mx-auto w-full max-w-[1600px]">
      <!-- Editorial Eyebrow -->
      <div data-catalog-reveal class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-[10px] text-[10px] tracking-[2px] text-[#525252] uppercase">
          <span class="h-[7px] w-[7px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
          KATALOG &amp; HARGA RESMI HALLOPEDIA
        </div>
        <span class="text-[10px] tracking-[2px] text-[#595959] uppercase">PENUH · DP 50% · INVOICE</span>
      </div>

      <!-- Display Header -->
      <div class="mt-[clamp(32px,5vw,64px)] grid gap-10 lg:grid-cols-[1.25fr_0.75fr] lg:items-end lg:gap-16">
        <h2
          id="catalog-section-title"
          tabindex="-1"
          data-catalog-reveal
          class="text-[clamp(38px,5.4vw,84px)] font-extrabold leading-[0.9] tracking-[-0.055em] focus:outline-none"
        >
          Paket Iklan.<br />
          <span class="text-[#ed3541]">Harga Resmi.</span>
        </h2>

        <div data-catalog-reveal class="flex flex-col items-start gap-5 lg:max-w-[400px] lg:justify-self-end">
          <p class="m-0 text-[14px] leading-[1.7] text-[#555]">
            Pilih <strong>Paket Hemat All In</strong>, <strong>Tarif Satuan ({{ sellableAccounts.length }} Akun Feed &amp; Story)</strong>,
            atau <strong>Paket Visit + Talent</strong>. Gabungkan beberapa layanan dalam <strong>1 nota &amp; 1 kali checkout</strong>.
          </p>
          <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
            <button
              type="button"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border-b border-[#0b0b0b] pb-1 text-[11px] font-bold tracking-[1.4px] text-[#0b0b0b] uppercase hover:border-[#ed3541] hover:text-[#ed3541]"
              @click="isNotaOpen = true"
            >
              <span>BUKA NOTA ({{ composer.itemCount.value }} ITEM)</span>
              <span aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border-b border-black/25 pb-1 text-[11px] font-semibold tracking-[1px] text-[#525252] uppercase hover:border-[#ed3541] hover:text-[#ed3541]"
              @click="openWidget({ tab: 'AI_CHAT' })"
            >
              <span>BINGUNG PILIH? TANYA AI</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Active Order Nota Banner + Floating Bar -->
      <CatalogDraftBanner
        v-if="composer.orderDraft.value"
        :draft="composer.orderDraft.value"
        :accounts="allAccounts"
        :packages="activePackages"
        :savings-suggestions="composer.savingsSuggestions.value"
        :show-floating-bar="!isNotaOpen && !pickerState.isOpen"
        @open-nota="isNotaOpen = true"
        @clear="composer.clearOrderDraft()"
      />

      <!-- 3-Tab Editorial Switcher -->
      <div data-catalog-rule class="mt-[clamp(44px,6vw,72px)] border-t border-black/15"></div>

      <div class="flex flex-wrap items-center justify-between gap-4 py-5">
        <div
          class="flex flex-wrap items-center gap-6"
          role="tablist"
          aria-label="Kategori katalog harga Hallopedia"
          @keydown="handleCatalogTabKeydown"
        >
          <button
            v-for="tab in catalogTabs"
            :id="`catalog-tab-${tab.value}`"
            :key="tab.value"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.value"
            :aria-controls="`catalog-panel-${tab.value}`"
            :tabindex="activeTab === tab.value ? 0 : -1"
            class="inline-flex min-h-[44px] cursor-pointer items-baseline gap-2 border-b-2 bg-transparent pb-1.5 text-[13px] font-bold tracking-[0.2px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ed3541]"
            :class="activeTab === tab.value ? 'border-[#ed3541] text-[#0b0b0b]' : 'border-transparent text-[#555] hover:text-[#0b0b0b]'"
            @click="activeTab = tab.value"
          >
            <span>{{ tab.label }}</span>
            <span class="text-[10px] font-semibold tracking-[1px] text-[#525252] uppercase">{{ tab.meta }}</span>
          </button>
        </div>

        <button
          v-if="composer.itemCount.value > 0"
          type="button"
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 bg-[#0b0b0b] px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-white uppercase hover:bg-[#c81e2b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
          @click="isNotaOpen = true"
        >
          <span>NOTA: {{ composer.itemCount.value }} ITEM · {{ formatIdr(composer.totalPriceIdr.value) }}</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>

      <div data-catalog-rule class="border-t border-black/15"></div>

      <!-- Loading / Error / Tab Views -->
      <div v-if="catalogState.status === 'loading'" class="mt-10 grid gap-7 md:grid-cols-3" aria-busy="true">
        <div v-for="n in 3" :key="n" class="h-80 border border-black/15 bg-white p-7"></div>
      </div>

      <div v-else-if="catalogState.status === 'error'" role="alert" class="mt-10 border border-[#ed3541] bg-white p-8 text-center">
        <p class="text-[14px] font-semibold text-[#0b0b0b]">{{ catalogState.message }}</p>
        <button type="button" class="mt-4 min-h-[44px] cursor-pointer bg-[#0b0b0b] px-5 py-2.5 text-[11px] font-bold tracking-[1.3px] text-white uppercase hover:bg-[#ed3541]" @click="loadCatalog()">
          MUAT ULANG KATALOG
        </button>
      </div>

      <Transition
        v-else
        mode="out-in"
        enter-active-class="transition-opacity duration-200 ease-out motion-reduce:transition-none"
        enter-from-class="opacity-0" enter-to-class="opacity-100"
        leave-active-class="transition-opacity duration-150 ease-in motion-reduce:transition-none"
        leave-from-class="opacity-100" leave-to-class="opacity-0"
      >
        <div v-if="activeTab === 'ALL_IN'" id="catalog-panel-ALL_IN" key="ALL_IN" role="tabpanel" aria-labelledby="catalog-tab-ALL_IN" class="mt-10 space-y-12">
          <div>
            <div class="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-black/15 pb-3">
              <h3 class="m-0 text-[13px] font-extrabold tracking-[1.6px] uppercase">PAKET HEMAT ALL IN — FEED ATAU REELS</h3>
              <span class="text-[11px] text-[#525252]">Bebas pilih akun · Collab atau Post Sendiri</span>
            </div>
            <div v-if="allInFeedPackages.length" class="grid gap-7 md:grid-cols-2 xl:grid-cols-3">
              <CatalogPackageCard v-for="pkg in allInFeedPackages" :key="pkg.id" :pkg="pkg" :accounts="allAccounts" @select="handlePackageSelect" />
            </div>
            <p v-else class="m-0 border border-dashed border-black/20 bg-white p-6 text-[13px] text-[#525252]">Paket All In Feed / Reels sedang tidak tersedia. Silakan pilih Tarif Satuan atau hubungi Admin.</p>
          </div>

          <div>
            <div class="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-black/15 pb-3">
              <h3 class="m-0 text-[13px] font-extrabold tracking-[1.6px] uppercase">PAKET HEMAT ALL IN — INSTASTORY</h3>
              <span class="text-[11px] text-[#525252]">1x Posting Instastory 24 jam · Bebas pilih akun</span>
            </div>
            <div v-if="allInStoryPackages.length" class="grid gap-7 md:grid-cols-2">
              <CatalogPackageCard v-for="pkg in allInStoryPackages" :key="pkg.id" :pkg="pkg" :accounts="allAccounts" @select="handlePackageSelect" />
            </div>
            <p v-else class="m-0 border border-dashed border-black/20 bg-white p-6 text-[13px] text-[#525252]">Paket All In Instastory sedang tidak tersedia. Silakan pilih Tarif Satuan atau hubungi Admin.</p>
          </div>
        </div>

        <CatalogAlaCarteList
          v-else-if="activeTab === 'ALA_CARTE'"
          id="catalog-panel-ALA_CARTE"
          key="ALA_CARTE"
          role="tabpanel"
          aria-labelledby="catalog-tab-ALA_CARTE"
          :accounts="sellableAccounts"
          :region-groups="sellableRegionGroups"
          :is-selected="composer.isAlaCarteSelected"
          :savings-suggestions="composer.savingsSuggestions.value"
          @toggle="composer.toggleAlaCarteAccount($event.accountId, $event.format)"
          @apply-savings="handleApplySavings"
        />

        <div v-else id="catalog-panel-VISIT" key="VISIT" role="tabpanel" aria-labelledby="catalog-tab-VISIT" class="mt-10">
          <div class="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-black/15 pb-3">
            <h3 class="m-0 text-[13px] font-extrabold tracking-[1.6px] uppercase">KUNJUNGAN PRODUKSI VIDEO WITH TALENT / MODEL</h3>
            <span class="text-[11px] text-[#525252]">Produksi lapangan + distribusi 5 akun utama &amp; mirroring TikTok</span>
          </div>
          <div v-if="visitPackages.length" class="grid gap-7" :class="visitPackages.length > 1 ? 'md:grid-cols-2' : 'max-w-[780px]'">
            <CatalogPackageCard
              v-for="pkg in visitPackages"
              :key="pkg.id"
              :pkg="pkg"
              :accounts="allAccounts"
              :is-added="composer.hasVisitPackageInNota(pkg.id)"
              @select="handlePackageSelect"
            />
          </div>
          <p v-else class="m-0 border border-dashed border-black/20 bg-white p-6 text-[13px] text-[#525252]">Paket Visit + Talent sedang diperbarui. Silakan konsultasi jadwal produksi melalui tombol Tanya AI / Admin.</p>
        </div>
      </Transition>
    </div>

    <AllInPickerDrawer
      :is-open="pickerState.isOpen"
      :pkg="pickerState.pkg"
      :accounts="allAccounts"
      :region-groups="sellableRegionGroups"
      :initial-selected-ids="pickerState.initialIds"
      :initial-publication-style="pickerState.initialStyle"
      :editing-item-id="pickerState.editingItemId"
      :replace-item-ids="pickerState.replaceItemIds"
      @close="pickerState.isOpen = false"
      @confirm="handlePickerConfirm"
      @switch-to-ala-carte="handlePickerSwitchToAlaCarte"
    />

    <OrderNotaDrawer
      :is-open="isNotaOpen"
      :draft="composer.orderDraft.value"
      :resolved-lines="composer.resolvedLines.value"
      :savings-suggestions="composer.savingsSuggestions.value"
      :payment-scheme="composer.paymentScheme.value"
      @close="isNotaOpen = false"
      @remove-item="composer.removeLineItem($event)"
      @remove-ala-carte-account="composer.removeAccountFromAlaCarte($event.itemId, $event.accountId)"
      @edit-all-in-item="handleEditAllInLine"
      @set-publication-style="composer.setItemPublicationStyle($event.itemId, $event.style)"
      @set-payment-scheme="composer.setPaymentScheme($event)"
      @apply-savings="handleApplySavings"
      @clear-all="composer.clearOrderDraft()"
      @checkout="handleProceedCheckout"
    />
  </section>
</template>
