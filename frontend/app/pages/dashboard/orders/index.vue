<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ArrowRight, CalendarClock, ClipboardList, Clock, CreditCard, FileCheck2, MessageSquareMore, Plus, RotateCcw, Search, ShoppingBag } from '@lucide/vue'
import CheckoutPaymentModal from '~/components/checkout/CheckoutPaymentModal.vue'
import OrderDashboardSummaryStrip from '~/components/portal/OrderDashboardSummaryStrip.vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import PwaPortalBanner from '~/components/portal/PwaPortalBanner.vue'
import { useCatalogData } from '~/composables/useCatalogData'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { getAdminStatusBadgeClass } from '~/data/admin-analytics'
import { DISTRIBUTION_MODE_LABELS, PAYMENT_SCHEME_LABELS, SERVICE_TYPE_LABELS, formatIdr } from '~/data/catalog'
import { resolveInvoiceDueState } from '~/data/invoice-paylater'
import { ORDER_DASHBOARD_TABS, computeDashboardMetrics, countOrderUnreadAdmin, filterAndSearchOrders, matchesOrderTab, resolveOrderCardAction, type OrderDashboardFilter, type OrderDashboardTab } from '~/data/order-dashboard'
import { ORDER_PAYMENT_EXPIRY_HOURS, ORDER_STATUS_LABELS, formatIndonesianFullDateTime, formatRemainingPaymentWindow, formatShortDateTime, formatWitaExpiryTimestamp, resolveEffectivePaymentExpiryIso, type OrderRecord } from '~/data/orders'

definePageMeta({ middleware: 'auth' })

const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { currentCustomer, isAuthHydrated, hydrateAuth } = useCustomerAuth()
const { customerOrders, isOrdersHydrated, hydrateOrders, syncExpiredOrders, getCustomerOrderById, recreateDraftFromOrder } = useOrderPortal()

const nowMs = ref(Date.now())
let expiryTimer: ReturnType<typeof setInterval> | null = null
const recreateError = ref('')

const filters = reactive<OrderDashboardFilter>({ tab: 'ALL', query: '', scheme: 'ALL', unreadOnly: false, sortBy: 'NEWEST' })

const quickPayOrderId = ref<string | null>(null)
const quickPayOrder = computed(() => (quickPayOrderId.value ? getCustomerOrderById(quickPayOrderId.value) : null))

const metrics = computed(() => computeDashboardMetrics(customerOrders.value))
const filteredOrders = computed(() => filterAndSearchOrders(customerOrders.value, filters))
const hasActiveFilters = computed(
  () => filters.tab !== 'ALL' || filters.query.trim().length > 0 || filters.scheme !== 'ALL' || filters.unreadOnly || filters.sortBy !== 'NEWEST',
)

function countOrdersInTab(tab: OrderDashboardTab): number {
  return customerOrders.value.filter((o) => matchesOrderTab(o, tab)).length
}

function resetFilters() {
  Object.assign(filters, { tab: 'ALL', query: '', scheme: 'ALL', unreadOnly: false, sortBy: 'NEWEST' })
}

function handleSummaryTabSelect(tab: OrderDashboardTab) {
  filters.tab = tab
  filters.unreadOnly = false
}

function handleToggleUnread() {
  const nextUnread = !filters.unreadOnly
  filters.unreadOnly = nextUnread
  if (nextUnread) filters.tab = 'ALL'
}

function handleQuickPaymentSynced() {
  quickPayOrderId.value = null
  void hydrateOrders(true)
}

function getOrderExpiryHint(order: OrderRecord): string | null {
  const due = resolveInvoiceDueState(order, nowMs.value)
  if (due && 'dueDateLabel' in due) return `Invoice: ${due.badgeLabel} (${due.dueDateLabel})`
  const iso = resolveEffectivePaymentExpiryIso(order)
  if (!iso) return null
  const label = formatWitaExpiryTimestamp(iso)
  const rem = formatRemainingPaymentWindow(iso, nowMs.value)
  return label && rem && !rem.isExpired ? `Batas bayar: ${label} (${rem.label})` : null
}

function handleRecreateFromCard(orderId: string) {
  recreateError.value = ''
  void hydrateCatalogOverrides(true).then(async () => {
    const res = await recreateDraftFromOrder(orderId, accounts.value, packages.value)
    if (!res.ok) { recreateError.value = res.error; return }
    await navigateTo('/checkout')
  })
}

onMounted(async () => {
  await hydrateAuth()
  if (!currentCustomer.value) { await navigateTo({ path: '/login', query: { redirect: '/dashboard/orders' } }); return }
  await hydrateOrders(true)
  syncExpiredOrders()
  expiryTimer = setInterval(() => { nowMs.value = Date.now(); syncExpiredOrders() }, 60_000)
})

onBeforeUnmount(() => { if (expiryTimer) clearInterval(expiryTimer) })
</script>

<template>
  <div class="min-h-screen bg-[#f4f3ef] text-[#0b0b0b]">
    <PortalTopBar />

    <section class="mx-auto max-w-[1400px] px-[5%] py-[clamp(32px,5vw,60px)] sm:px-[6%]">
      <div class="flex flex-wrap items-end justify-between gap-5 border-b border-black/[0.09] pb-6">
        <div>
          <div class="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-3 py-1 text-[11px] font-bold text-[#404040] shadow-sm">
            <ClipboardList class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
            <span>Portal Pesanan Pelanggan</span>
          </div>
          <h1 class="mt-3 mb-2 text-[clamp(28px,3.8vw,44px)] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0b0b0b]">
            Pesanan Iklan Saya
          </h1>
          <p class="m-0 text-[14px] leading-[1.6] text-[#525252]">
            Pantau tagihan &amp; pelunasan DP 50%, pengiriman brief, jadwal tayang WITA, serta pesan Admin secara terpusat.
          </p>
        </div>

        <NuxtLink
          to="/#katalog"
          class="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#0b0b0b] px-5 py-2.5 text-[13px] font-bold text-white no-underline transition-colors hover:bg-[#c81e2b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        >
          <Plus class="h-4 w-4" :stroke-width="2.3" aria-hidden="true" />
          <span>Buat Pesanan Baru</span>
        </NuxtLink>
      </div>

      <PwaPortalBanner />

      <div v-if="!isAuthHydrated || !isOrdersHydrated" class="portal-card mt-7 p-8 text-[14px] text-[#525252]">
        Memuat daftar pesanan Anda...
      </div>

      <div v-else-if="!customerOrders.length" class="portal-card mt-7 p-8 sm:p-12">
        <div class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f4f3ef] text-[#c81e2b]">
          <ShoppingBag class="h-6 w-6" :stroke-width="2" aria-hidden="true" />
        </div>
        <h2 class="mt-4 mb-2 text-[22px] font-extrabold tracking-[-0.02em]">Belum Ada Pesanan Terdaftar</h2>
        <p class="mt-0 mb-6 max-w-[520px] text-[14px] leading-[1.6] text-[#525252]">
          Setelah Anda melakukan checkout paket iklan di katalog, seluruh riwayat tagihan, brief, dan jadwal tayang akan muncul di sini.
        </p>
        <NuxtLink
          to="/#katalog"
          class="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#c81e2b] px-6 py-2.5 text-[13px] font-bold text-white no-underline transition-colors hover:bg-[#ed3541]"
        >
          <span>Lihat Paket Katalog</span>
          <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
        </NuxtLink>
      </div>

      <template v-else>
        <OrderDashboardSummaryStrip
          :metrics="metrics"
          :active-tab="filters.tab"
          :unread-only="filters.unreadOnly"
          @select-tab="handleSummaryTabSelect"
          @toggle-unread="handleToggleUnread"
        />

        <!-- Toolbar Filter Tab, Search, Skema & Urutan -->
        <div class="portal-card mt-6 p-4 sm:p-5">
          <div class="flex flex-wrap gap-2" role="group" aria-label="Filter status pesanan">
            <button
              v-for="tab in ORDER_DASHBOARD_TABS"
              :key="tab.value"
              type="button"
              :aria-pressed="filters.tab === tab.value"
              class="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-[12px] font-bold transition-colors max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              :class="
                filters.tab === tab.value
                  ? 'border-[#0b0b0b] bg-[#0b0b0b] text-white'
                  : 'border-black/[0.12] bg-[#f4f3ef] text-[#262626] hover:border-[#0b0b0b]/40 hover:bg-white'
              "
              @click="filters.tab = tab.value"
            >
              <span>{{ tab.label }}</span>
              <span
                class="rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums"
                :class="filters.tab === tab.value ? 'bg-white/20 text-white' : 'bg-white text-[#525252]'"
              >
                {{ countOrdersInTab(tab.value) }}
              </span>
            </button>
          </div>

          <div class="mt-4 grid grid-cols-1 gap-3 border-t border-black/[0.08] pt-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.8fr_0.8fr_auto]">
            <div class="relative sm:col-span-2 lg:col-span-1">
              <label for="orders-search-input" class="sr-only">Cari kode order, paket, brand, atau akun media</label>
              <Search class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#737373]" :stroke-width="2" aria-hidden="true" />
              <input
                id="orders-search-input"
                v-model="filters.query"
                name="orderSearch"
                type="search"
                placeholder="Cari kode HLP-..., paket, brand, atau @akun"
                class="portal-input !bg-[#f4f3ef] !pl-10 focus:!bg-white"
              />
            </div>

            <div>
              <label for="orders-scheme-filter" class="sr-only">Filter skema pembayaran</label>
              <select
                id="orders-scheme-filter"
                v-model="filters.scheme"
                name="orderScheme"
                class="portal-input !bg-[#f4f3ef] font-semibold focus:!bg-white"
              >
                <option value="ALL">Semua Skema Bayar</option>
                <option value="FULL">Pembayaran Penuh (100%)</option>
                <option value="DP">Uang Muka (DP 50%)</option>
                <option value="INVOICE">Invoice Resmi</option>
              </select>
            </div>

            <div>
              <label for="orders-sort-select" class="sr-only">Urutkan pesanan</label>
              <select
                id="orders-sort-select"
                v-model="filters.sortBy"
                name="orderSort"
                class="portal-input !bg-[#f4f3ef] font-semibold focus:!bg-white"
              >
                <option value="NEWEST">Urutkan: Terbaru</option>
                <option value="HIGHEST_REMAINING">Sisa Tagihan Terbesar</option>
                <option value="UNREAD_FIRST">Pesan Admin Baru Dulu</option>
              </select>
            </div>

            <button
              v-if="hasActiveFilters"
              type="button"
              class="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#c81e2b]/35 bg-[#fef2f2] px-4 py-2 text-[12px] font-bold text-[#8f141e] transition-colors hover:bg-[#c81e2b] hover:text-white sm:col-span-2 lg:col-span-1"
              @click="resetFilters"
            >
              <RotateCcw class="h-3.5 w-3.5" :stroke-width="2.2" aria-hidden="true" />
              <span>Reset Filter</span>
            </button>
          </div>
        </div>

        <p v-if="recreateError" role="alert" class="mt-4 mb-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-3 text-[13px] font-semibold text-[#8f141e]">
          {{ recreateError }}
        </p>

        <div v-if="!filteredOrders.length" class="portal-card mt-6 p-10 text-center">
          <h2 class="mt-0 mb-2 text-[19px] font-extrabold tracking-[-0.02em]">Tidak Ada Pesanan yang Cocok</h2>
          <p class="mt-0 mb-5 text-[14px] text-[#525252]">
            Ubah kata kunci pencarian atau pilih tab status lainnya untuk melihat pesanan Anda.
          </p>
          <button
            type="button"
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#0b0b0b] px-5 py-2.5 text-[13px] font-bold text-white transition-colors hover:bg-[#c81e2b]"
            @click="resetFilters"
          >
            <RotateCcw class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Tampilkan Semua Pesanan</span>
          </button>
        </div>

        <div v-else class="mt-6 space-y-4">
          <article
            v-for="order in filteredOrders"
            :key="order.id"
            class="portal-card flex flex-col justify-between gap-5 p-5 transition-all hover:border-black/20 sm:p-6 lg:flex-row lg:items-center"
            :class="order.status === 'CANCELLED' || order.status === 'EXPIRED' ? 'opacity-85' : ''"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-full bg-[#0b0b0b] px-3 py-1 text-[11px] font-extrabold text-white tabular-nums">
                  {{ order.orderCode }}
                </span>
                <span
                  class="rounded-full border px-3 py-1 text-[11px] font-bold"
                  :class="getAdminStatusBadgeClass(order.status)"
                >
                  {{ ORDER_STATUS_LABELS[order.status] }}
                </span>
                <span
                  v-if="order.brief"
                  class="inline-flex items-center gap-1 rounded-full border border-emerald-700/25 bg-[#ecfdf5] px-2.5 py-1 text-[11px] font-bold text-[#064e3b]"
                >
                  <FileCheck2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                  <span>Brief Terkirim</span>
                </span>
                <span
                  v-if="countOrderUnreadAdmin(order) > 0"
                  class="inline-flex items-center gap-1 rounded-full bg-[#c81e2b] px-2.5 py-1 text-[11px] font-extrabold text-white tabular-nums"
                >
                  <MessageSquareMore class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                  <span>{{ countOrderUnreadAdmin(order) }} Pesan Baru</span>
                </span>
                <span class="text-[12px] font-medium text-[#737373]">{{ formatShortDateTime(order.createdAt) }}</span>
              </div>

              <h2 class="mt-3 mb-1 text-[20px] font-extrabold tracking-[-0.02em] text-[#0b0b0b]">
                {{ order.sourceName }}
              </h2>
              <p class="m-0 text-[13px] text-[#525252]">
                <strong class="font-semibold text-[#262626]">{{ order.brandName }}</strong> · {{ SERVICE_TYPE_LABELS[order.serviceType] }} ·
                <template v-if="order.itemsSnapshot && order.itemsSnapshot.length > 0">
                  {{ order.itemsSnapshot.length }} Item Nota · {{ order.accountsSnapshot.length }} Slot Tayang
                </template>
                <template v-else>
                  {{ DISTRIBUTION_MODE_LABELS[order.distributionMode] }} · {{ order.accountsSnapshot.length }} Akun Media
                </template>
              </p>
              <p
                v-if="formatIndonesianFullDateTime(order.schedulePreference?.preferredDate ?? order.targetPublishDate, order.schedulePreference?.preferredTimeWita)"
                class="mt-1.5 mb-0 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#262626]"
              >
                <CalendarClock class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
                <span>
                  {{ order.serviceType === 'VISIT_PRODUCTION' ? 'Jadwal Visit:' : 'Target Tayang:' }}
                  {{ formatIndonesianFullDateTime(order.schedulePreference?.preferredDate ?? order.targetPublishDate, order.schedulePreference?.preferredTimeWita) }}
                </span>
              </p>
              <p v-if="getOrderExpiryHint(order)" class="mt-1.5 mb-0 flex items-center gap-1.5 text-[12px] font-bold text-[#b81d28]">
                <Clock class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
                <span>{{ getOrderExpiryHint(order) }}</span>
              </p>
              <p v-else-if="order.status === 'EXPIRED'" class="mt-1.5 mb-0 text-[12px] text-[#525252]">
                Melewati batas bayar {{ ORDER_PAYMENT_EXPIRY_HOURS }} jam — gunakan Buat Ulang Nota untuk memesan ulang dengan tarif terbaru.
              </p>
            </div>

            <div class="flex flex-col items-stretch justify-between gap-4 border-t border-black/[0.08] pt-4 sm:flex-row sm:items-center lg:shrink-0 lg:justify-end lg:gap-6 lg:border-t-0 lg:pt-0">
              <div class="text-left lg:text-right">
                <div class="text-[11px] font-bold text-[#525252]">
                  Skema {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}
                </div>
                <div class="mt-0.5 text-[22px] font-black tracking-[-0.02em] text-[#0b0b0b] tabular-nums">
                  {{ formatIdr(order.paymentSummary.totalIdr) }}
                </div>
                <div
                  v-if="order.status !== 'CANCELLED' && order.status !== 'EXPIRED' && order.paymentSummary.remainingIdr > 0"
                  class="text-[12px] font-bold text-[#c81e2b] tabular-nums"
                >
                  <template v-if="order.paymentSummary.scheme === 'DP' && order.paymentSummary.paidIdr > 0">
                    DP Terbayar {{ formatIdr(order.paymentSummary.paidIdr) }} · Sisa {{ formatIdr(order.paymentSummary.remainingIdr) }}
                  </template>
                  <template v-else>
                    Sisa tagihan: {{ formatIdr(order.paymentSummary.remainingIdr) }}
                  </template>
                </div>
                <div
                  v-else-if="order.status !== 'CANCELLED' && order.status !== 'EXPIRED' && order.paymentSummary.remainingIdr === 0"
                  class="text-[12px] font-bold text-[#047857]"
                >
                  Pembayaran Lunas 100%
                </div>
              </div>

              <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  v-if="resolveOrderCardAction(order).canQuickPay"
                  type="button"
                  class="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
                  @click="quickPayOrderId = order.id"
                >
                  <CreditCard class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                  <span>{{ resolveOrderCardAction(order).quickPayLabel }}</span>
                </button>
                <button
                  v-else-if="resolveOrderCardAction(order).canRecreateNota"
                  type="button"
                  class="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
                  @click="handleRecreateFromCard(order.id)"
                >
                  <RotateCcw class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                  <span>Buat Ulang Nota</span>
                </button>

                <NuxtLink
                  :to="`/dashboard/orders/${order.id}`"
                  class="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-5 py-2.5 text-[12px] font-bold no-underline transition-colors"
                  :class="
                    resolveOrderCardAction(order).canQuickPay || resolveOrderCardAction(order).canRecreateNota
                      ? 'border border-black/20 bg-white text-[#0b0b0b] hover:bg-[#0b0b0b] hover:text-white'
                      : 'bg-[#0b0b0b] text-white hover:bg-[#c81e2b]'
                  "
                >
                  <span>{{ resolveOrderCardAction(order).primaryLabel }}</span>
                  <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                </NuxtLink>
              </div>
            </div>
          </article>
        </div>
      </template>
    </section>

    <CheckoutPaymentModal
      :is-open="Boolean(quickPayOrder)"
      :order="quickPayOrder"
      @close="quickPayOrderId = null"
      @synced="handleQuickPaymentSynced"
    />
  </div>
</template>
