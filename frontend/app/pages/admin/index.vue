<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Image,
  MessageSquareMore,
  Smartphone,
  Video,
  Zap,
} from '@lucide/vue'
import AdminActionRail from '~/components/admin/AdminActionRail.vue'
import AdminKpiPipelineGrid from '~/components/admin/AdminKpiPipelineGrid.vue'
import AdminRevenueChart from '~/components/admin/AdminRevenueChart.vue'
import {
  computeAdminAnalytics,
  countOrderUnreadByAdmin,
  filterOrdersByDateRange,
  getAdminStatusBadgeClass,
  type AdminAnalyticsSummary,
  type AdminFormatRevenueRow,
} from '~/data/admin-analytics'
import {
  buildAdminActionQueue,
  formatWitaTodayHeader,
  getWitaGreeting,
  getWitaIsoDate,
  type AdminChartWindow,
} from '~/data/admin-timeseries'
import { formatIdr, PAYMENT_SCHEME_LABELS } from '~/data/catalog'
import { formatShortDateTime, ORDER_STATUS_LABELS } from '~/data/orders'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
})

useSeoMeta({
  title: 'Ringkasan Operasional · Admin Hallopedia',
  robots: 'noindex, nofollow',
})

const {
  allOrders,
  isOrdersHydrated,
  preTransactionInquiries,
  globalAnalytics,
  pendingInquiriesCount,
  totalInboxAttentionCount,
  hydrateAdminOrders,
  fetchAdminAnalytics,
  loadPreviewSeedOrders,
} = useAdminPortal()
const { accounts, packages } = useCatalogData()

const selectedWindow = ref<AdminChartWindow>('ALL')
const serverPeriodAnalytics = ref<AdminAnalyticsSummary | null>(null)
const seedFeedback = ref('')

async function refreshAnalytics(windowKey: AdminChartWindow) {
  const data = await fetchAdminAnalytics(windowKey)
  if (data && selectedWindow.value === windowKey) serverPeriodAnalytics.value = data
}

watch(selectedWindow, (nextWindow) => {
  void refreshAnalytics(nextWindow)
})

onMounted(() => {
  void hydrateAdminOrders()
  void refreshAnalytics(selectedWindow.value)
})

const greetingText = computed(() => getWitaGreeting())
const todayHeaderText = computed(() => formatWitaTodayHeader())

const windowFilteredOrders = computed(() => {
  if (selectedWindow.value === 'ALL') return allOrders.value
  const preset =
    selectedWindow.value === '7D'
      ? 'LAST_7_DAYS'
      : selectedWindow.value === '30D'
        ? 'LAST_30_DAYS'
        : 'CUSTOM'
  const fromDate =
    selectedWindow.value === '90D'
      ? getWitaIsoDate(Date.now() - 89 * 24 * 60 * 60 * 1000)
      : ''
  const todayWita = selectedWindow.value === '90D' ? getWitaIsoDate(Date.now()) : ''
  return filterOrdersByDateRange(allOrders.value, {
    preset,
    fromDate,
    toDate: todayWita,
  })
})

const periodAnalytics = computed(
  () => serverPeriodAnalytics.value ?? computeAdminAnalytics(windowFilteredOrders.value),
)
const actionQueue = computed(() =>
  buildAdminActionQueue(allOrders.value, preTransactionInquiries.value),
)

const recentOrders = computed(() =>
  [...allOrders.value]
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))
    .slice(0, 4),
)

function handleLoadSeedOrders() {
  const inserted = loadPreviewSeedOrders(accounts.value, packages.value)
  seedFeedback.value =
    inserted > 0
      ? `${inserted} contoh pesanan operasional berhasil dimuat ke antrean Admin.`
      : 'Contoh pesanan tidak dapat dimuat.'
}

function formatIcon(format: AdminFormatRevenueRow['format']) {
  if (format === 'VISIT_BUNDLE') return Video
  if (format === 'INSTASTORY') return Smartphone
  return Image
}

function formatSegmentColor(format: AdminFormatRevenueRow['format']): string {
  if (format === 'VISIT_BUNDLE') return '#c81e2b'
  if (format === 'INSTASTORY') return 'var(--adm-text-muted)'
  return 'var(--adm-text)'
}
</script>

<template>
  <div class="space-y-5">
    <!-- Greeting Header (Foundra-inspired clean top banner) -->
    <section class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="m-0 text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-0.035em] text-[var(--adm-text)]">
          {{ greetingText }}, <span class="text-[var(--adm-accent-text)]">Tim Operasional.</span>
        </h1>
        <p class="mt-1 mb-0 text-[13px] text-[var(--adm-text-muted)]">
          {{ todayHeaderText }} ·
          <strong class="text-[var(--adm-text)]">{{ actionQueue.length }} hal butuh perhatian</strong>
          · {{ globalAnalytics.activeOrders }} kampanye aktif
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <NuxtLink
          to="/admin/orders"
          class="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-surface-muted)] max-lg:min-h-[44px]"
        >
          <span>Papan Pesanan</span>
        </NuxtLink>
        <NuxtLink
          to="/admin/conversations"
          class="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#c81e2b] px-4 text-[12px] font-bold text-white no-underline transition-colors hover:bg-[#ed3541] max-lg:min-h-[44px]"
        >
          <span>Buka Inbox</span>
          <span v-if="totalInboxAttentionCount > 0" class="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-[#8f141e] tabular-nums">
            {{ totalInboxAttentionCount }}
          </span>
        </NuxtLink>
      </div>
    </section>

    <div
      v-if="seedFeedback"
      role="status"
      class="admin-card flex items-center gap-2.5 rounded-xl border-l-4 border-l-[var(--adm-success-border)] px-4 py-3 text-[13px] font-semibold text-[var(--adm-text)]"
    >
      <CheckCircle2 class="h-4 w-4 shrink-0 text-[var(--adm-success-text)]" :stroke-width="2" aria-hidden="true" />
      <span>{{ seedFeedback }}</span>
    </div>

    <!-- Opt-in Seed Empty Banner (Hydration-Safe, 0 CLS) -->
    <section
      v-if="isOrdersHydrated && allOrders.length === 0"
      class="admin-card admin-bento-enter rounded-2xl p-6"
    >
      <div class="inline-flex items-center gap-1.5 rounded-full bg-[var(--adm-accent-soft)] px-3 py-1 text-[10px] font-extrabold tracking-[1.2px] text-[var(--adm-accent-text)] uppercase">
        <Zap class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        <span>BELUM ADA DATA PESANAN</span>
      </div>
      <h2 class="mt-2.5 mb-0 text-[19px] font-extrabold text-[var(--adm-text)]">
        Mulai Uji Operasional dengan Pesanan Nyata atau Data Contoh
      </h2>
      <p class="mt-1.5 mb-0 max-w-[660px] text-[13px] leading-[1.6] text-[var(--adm-text-muted)]">
        Pesanan dari halaman katalog/checkout otomatis tersinkron ke dasbor ini. Untuk menguji grafik tren, ACC Invoice, jadwal WITA, dan Live Chat secara langsung, muat 2 contoh pesanan realistis.
      </p>
      <div class="mt-4 flex flex-wrap gap-2.5">
        <button
          type="button"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[12px] font-bold text-white transition-colors hover:bg-[#ed3541]"
          @click="handleLoadSeedOrders"
        >
          <Zap class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Muat Contoh Pesanan Uji</span>
        </button>
        <NuxtLink
          to="/#katalog"
          class="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)]"
        >
          <span>Buka Katalog</span>
          <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </NuxtLink>
      </div>
    </section>

    <!-- Main Asymmetric Bento Grid (2/3 Left + 1/3 Right Action Rail) -->
    <div class="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_304px] xl:items-start">
      <div class="min-w-0 space-y-5">
        <!-- 4 Compact KPI Cards with Rolling Counter -->
        <AdminKpiPipelineGrid
          :period-analytics="periodAnalytics"
          :global-analytics="globalAnalytics"
          :pending-inquiries-count="pendingInquiriesCount"
          :total-inbox-attention-count="totalInboxAttentionCount"
        />

        <!-- Middle Analytics Row: 2 Compact Metric Cards + Smooth Spline Area Chart -->
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-[232px_minmax(0,1fr)]">
          <div class="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <!-- Compact Card 1: Collection Ratio (Slim proportional bar) -->
            <article class="admin-card admin-bento-enter flex flex-col justify-between rounded-2xl p-5" style="animation-delay: 180ms">
              <div class="text-[12px] font-bold text-[var(--adm-text-muted)]">
                Rasio Pelunasan
              </div>
              <div class="mt-2 flex items-baseline gap-2">
                <span class="text-[28px] font-black tracking-[-0.04em] text-[var(--adm-text)] tabular-nums">
                  {{ periodAnalytics.collectionRatePercent }}%
                </span>
                <span class="rounded-full bg-[var(--adm-surface-muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--adm-text-muted)]">
                  Terkonfirmasi
                </span>
              </div>
              <div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--adm-surface-muted)]">
                <div
                  class="h-full rounded-full bg-[#c81e2b] transition-all duration-500 ease-out"
                  :style="{ width: `${periodAnalytics.collectionRatePercent}%` }"
                />
              </div>
              <div class="mt-2.5 flex items-center justify-between text-[11px] text-[var(--adm-text-muted)] tabular-nums">
                <span>Masuk {{ formatIdr(periodAnalytics.confirmedRevenueIdr) }}</span>
              </div>
            </article>

            <!-- Compact Card 2: Format Mix (1 Slim Segmented Bar + Clean 3-Row Legend) -->
            <article class="admin-card admin-bento-enter flex flex-col justify-between rounded-2xl p-5" style="animation-delay: 230ms">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[12px] font-bold text-[var(--adm-text-muted)]">Porsi Format</span>
                <span class="text-[10px] font-bold text-[var(--adm-text-muted)] tabular-nums">
                  {{ periodAnalytics.activeOrders }} nota
                </span>
              </div>

              <!-- 1 Slim Multi-Segment Proportion Bar -->
              <div class="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--adm-surface-muted)]">
                <span
                  v-for="row in periodAnalytics.revenueByFormat"
                  :key="`seg-${row.format}`"
                  class="h-full transition-all duration-500"
                  :style="{ width: `${row.sharePercent}%`, backgroundColor: formatSegmentColor(row.format) }"
                  :title="`${row.label}: ${row.sharePercent}%`"
                />
              </div>

              <ul class="mt-3.5 mb-0 list-none space-y-2 p-0 text-[11px]">
                <li
                  v-for="row in periodAnalytics.revenueByFormat"
                  :key="row.format"
                  class="flex items-center justify-between gap-2"
                >
                  <span class="inline-flex min-w-0 items-center gap-1.5 text-[var(--adm-text-muted)]">
                    <component
                      :is="formatIcon(row.format)"
                      class="h-3.5 w-3.5 shrink-0"
                      :style="{ color: row.format === 'VISIT_BUNDLE' ? '#c81e2b' : 'var(--adm-text)' }"
                      :stroke-width="2"
                      aria-hidden="true"
                    />
                    <span class="truncate font-semibold text-[var(--adm-text)]">
                      {{ row.format === 'VISIT_BUNDLE' ? 'Visit + Talent' : row.label }}
                    </span>
                  </span>
                  <span class="shrink-0 font-bold text-[var(--adm-text)] tabular-nums">
                    {{ row.sharePercent }}%
                  </span>
                </li>
              </ul>
            </article>
          </div>

          <!-- Wide Interactive Smooth Spline Chart -->
          <AdminRevenueChart
            v-model:selected-window="selectedWindow"
            :orders="allOrders"
          />
        </div>

        <!-- Bottom Recent Orders / Activity Strip (Foundra Recent emails inspired) -->
        <section class="admin-card admin-bento-enter rounded-2xl p-5" style="animation-delay: 280ms">
          <header class="flex items-center justify-between gap-3 pb-3">
            <h2 class="m-0 text-[15px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
              Pesanan &amp; Aktivitas Terbaru
            </h2>
            <NuxtLink
              to="/admin/orders"
              class="inline-flex min-h-[28px] shrink-0 items-center gap-1 whitespace-nowrap text-[12px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
            >
              <span>Lihat semua</span>
              <ArrowRight class="h-3.5 w-3.5" :stroke-width="2.2" aria-hidden="true" />
            </NuxtLink>
          </header>

          <p v-if="recentOrders.length === 0" class="m-0 rounded-xl bg-[var(--adm-surface-muted)] p-4 text-[13px] text-[var(--adm-text-muted)]">
            Belum ada pesanan terbaru.
          </p>

          <ul v-else class="m-0 list-none divide-y divide-[var(--adm-border)] p-0">
            <li v-for="order in recentOrders" :key="order.id">
              <NuxtLink
                :to="`/admin/orders/${order.id}`"
                class="group flex flex-col gap-2 py-3 no-underline transition-colors sm:flex-row sm:items-center sm:justify-between"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--adm-surface-muted)] text-[11px] font-black text-[var(--adm-text)]">
                    {{ order.brandName.slice(0, 2).toUpperCase() }}
                  </span>
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="truncate text-[13px] font-bold text-[var(--adm-text)] group-hover:text-[var(--adm-accent-text)]">
                        {{ order.brandName }}
                      </span>
                      <span
                        class="rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase"
                        :class="getAdminStatusBadgeClass(order.status)"
                      >
                        {{ ORDER_STATUS_LABELS[order.status] }}
                      </span>
                      <span
                        v-if="countOrderUnreadByAdmin(order) > 0"
                        class="inline-flex items-center gap-1 rounded-full bg-[#c81e2b] px-2 py-0.5 text-[9px] font-extrabold text-white tabular-nums"
                      >
                        <MessageSquareMore class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
                        {{ countOrderUnreadByAdmin(order) }}
                      </span>
                    </div>
                    <div class="mt-0.5 truncate text-[11px] text-[var(--adm-text-muted)]">
                      {{ order.orderCode }} · {{ order.customerName }} · {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}
                    </div>
                  </div>
                </div>

                <div class="flex items-center justify-between gap-3 sm:shrink-0 sm:text-right">
                  <div>
                    <div class="text-[13px] font-extrabold text-[var(--adm-text)] tabular-nums">
                      {{ formatIdr(order.paymentSummary.totalIdr) }}
                    </div>
                    <div class="text-[10px] text-[var(--adm-text-muted)] tabular-nums">
                      {{ formatShortDateTime(order.createdAt) }}
                    </div>
                  </div>
                  <ArrowRight class="h-4 w-4 text-[var(--adm-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
                </div>
              </NuxtLink>
            </li>
          </ul>
        </section>
      </div>

      <!-- Right 1/3 Priority Action Rail -->
      <AdminActionRail
        :global-analytics="globalAnalytics"
        :action-queue="actionQueue"
      />
    </div>
  </div>
</template>
