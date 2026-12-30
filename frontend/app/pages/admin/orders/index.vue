<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowRight, CalendarClock, CheckCircle2, Clock, FileCheck2, Kanban, List, MessageSquareMore, Phone, RotateCcw, Search } from '@lucide/vue'
import AdminOrdersKanbanBoard from '~/components/admin/AdminOrdersKanbanBoard.vue'
import { useAppToast } from '~/composables/useAppToast'
import { ADMIN_ORDER_QUEUE_TABS, countOrderUnreadByAdmin, filterAdminOrders, getAdminStatusBadgeClass, matchesAdminOrderTab, type AdminOrderQueueTab, type AdminOrderSort } from '~/data/admin-analytics'
import { formatIdr, PAYMENT_SCHEME_LABELS, SERVICE_TYPE_LABELS, type PaymentScheme } from '~/data/catalog'
import { formatRemainingPaymentWindow, resolveEffectivePaymentExpiryIso } from '~/data/order-expiry'
import { formatIndonesianFullDateTime, formatShortDateTime, ORDER_STATUS_LABELS, type OrderRecord } from '~/data/orders'

definePageMeta({ layout: 'admin', middleware: 'admin-auth' })
useSeoMeta({ title: 'Manajemen Pesanan · Admin Hallopedia', robots: 'noindex, nofollow' })

const route = useRoute()
const { allOrders, hydrateAdminOrders, approveOrderInvoice, settleOrderInvoice } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()

const validTabs = new Set<AdminOrderQueueTab>(ADMIN_ORDER_QUEUE_TABS.map((t) => t.value))
function resolveTabFromQuery(raw: unknown): AdminOrderQueueTab {
  return typeof raw === 'string' && validTabs.has(raw as AdminOrderQueueTab)
    ? (raw as AdminOrderQueueTab)
    : 'ALL'
}

const viewMode = ref<'LIST' | 'BOARD'>('LIST')
const activeTab = ref<AdminOrderQueueTab>(resolveTabFromQuery(route.query.tab))
const schemeFilter = ref<'ALL' | PaymentScheme>('ALL')
const sortBy = ref<AdminOrderSort>('NEWEST')
const searchQuery = ref('')
const feedbackMessage = ref('')
const feedbackError = ref('')

watch(
  () => route.query.tab,
  (nextTab) => {
    if (nextTab !== undefined) {
      activeTab.value = resolveTabFromQuery(nextTab)
      viewMode.value = 'LIST'
    }
  },
)

const busyOrderId = ref<string | null>(null)

onMounted(() => {
  void hydrateAdminOrders(true)
})

const hasActiveFilters = computed(
  () => activeTab.value !== 'ALL' || schemeFilter.value !== 'ALL' || sortBy.value !== 'NEWEST' || searchQuery.value.trim().length > 0,
)

function resetFilters() {
  activeTab.value = 'ALL'
  schemeFilter.value = 'ALL'
  sortBy.value = 'NEWEST'
  searchQuery.value = ''
}

const tabCounts = computed<Record<AdminOrderQueueTab, number>>(() => {
  const counts = {} as Record<AdminOrderQueueTab, number>
  for (const tab of ADMIN_ORDER_QUEUE_TABS) counts[tab.value] = allOrders.value.filter((o) => matchesAdminOrderTab(o, tab.value)).length
  return counts
})

const filteredOrders = computed(() =>
  filterAdminOrders(allOrders.value, {
    tab: viewMode.value === 'BOARD' ? 'ALL' : activeTab.value,
    scheme: schemeFilter.value,
    query: searchQuery.value,
    sortBy: sortBy.value,
  }),
)

const canQuickApproveInvoice = (o: OrderRecord) =>
  o.paymentSummary.scheme === 'INVOICE' && o.paymentSummary.approvalStatus === 'PENDING_REVIEW' && o.status !== 'CANCELLED' && o.status !== 'EXPIRED'

const canQuickSettleInvoice = (o: OrderRecord) =>
  o.paymentSummary.scheme === 'INVOICE' && o.paymentSummary.approvalStatus === 'APPROVED' && o.paymentSummary.remainingIdr > 0 && o.status !== 'CANCELLED' && o.status !== 'EXPIRED'

async function handleQuickApprove(orderId: string, orderCode: string) {
  if (busyOrderId.value) return
  feedbackError.value = ''
  busyOrderId.value = orderId
  try {
    const res = await approveOrderInvoice(orderId)
    if (!res.ok) { feedbackError.value = res.error; toastError(res.error); return }
    feedbackMessage.value = `Invoice ${orderCode} disetujui. Pelanggan kini dapat melengkapi brief & penjadwalan.`
    toastSuccess(feedbackMessage.value)
  } finally { busyOrderId.value = null }
}

async function handleQuickSettle(orderId: string, orderCode: string) {
  if (busyOrderId.value) return
  feedbackError.value = ''
  busyOrderId.value = orderId
  try {
    const res = await settleOrderInvoice(orderId)
    if (!res.ok) { feedbackError.value = res.error; toastError(res.error); return }
    feedbackMessage.value = `Pembayaran Invoice ${orderCode} ditandai LUNAS.`
    toastSuccess(feedbackMessage.value)
  } finally { busyOrderId.value = null }
}

function paymentExpiryHint(order: OrderRecord): string | null {
  const expiryIso = resolveEffectivePaymentExpiryIso(order)
  return expiryIso ? (formatRemainingPaymentWindow(expiryIso)?.label ?? null) : null
}

const itemSummaryLabel = (o: OrderRecord) =>
  `${SERVICE_TYPE_LABELS[o.serviceType]} · ${o.itemsSnapshot?.length || 1} Item Nota · ${o.accountsSnapshot.length} Akun`
</script>

<template>
  <div class="space-y-5">
    <!-- Clean Header + List/Board Switcher (Foundra Tasks inspired) -->
    <section class="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--adm-border)] pb-4">
      <div>
        <h1 class="m-0 text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-0.035em] text-[var(--adm-text)]">
          Manajemen <span class="text-[var(--adm-accent-text)]">Pesanan.</span>
        </h1>
        <p class="mt-1 mb-0 text-[13px] text-[var(--adm-text-muted)]">
          {{ allOrders.length }} total terdaftar · {{ tabCounts.INVOICE_REVIEW }} review Invoice · {{ tabCounts.NEEDS_SCHEDULE }} siap jadwal WITA
        </p>

        <!-- Animated Underline View Switcher -->
        <div class="mt-4 flex items-center gap-5" role="tablist" aria-label="Mode tampilan pesanan">
          <button
            type="button"
            role="tab"
            :aria-selected="viewMode === 'LIST'"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent pb-2 text-[12px] font-bold transition-colors"
            :class="viewMode === 'LIST' ? 'border-[#c81e2b] text-[var(--adm-text)]' : 'border-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="viewMode = 'LIST'"
          >
            <List class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Daftar</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="viewMode === 'BOARD'"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent pb-2 text-[12px] font-bold transition-colors"
            :class="viewMode === 'BOARD' ? 'border-[#c81e2b] text-[var(--adm-text)]' : 'border-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="viewMode = 'BOARD'"
          >
            <Kanban class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Papan Pipeline</span>
          </button>
        </div>
      </div>

      <NuxtLink
        to="/admin"
        class="inline-flex min-h-[40px] items-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)] max-lg:min-h-[44px]"
      >
        ← Ringkasan
      </NuxtLink>
    </section>

    <div
      v-if="feedbackMessage"
      role="status"
      class="admin-card flex items-center gap-2.5 rounded-xl border-l-4 border-l-[var(--adm-success-border)] px-4 py-3 text-[13px] font-semibold text-[var(--adm-text)]"
    >
      <CheckCircle2 class="h-4 w-4 shrink-0 text-[var(--adm-success-text)]" :stroke-width="2" aria-hidden="true" />
      <span>{{ feedbackMessage }}</span>
    </div>
    <div
      v-if="feedbackError"
      role="alert"
      class="adm-badge-crimson rounded-xl border border-l-4 border-l-[#c81e2b] px-4 py-3 text-[13px] font-semibold"
    >
      {{ feedbackError }}
    </div>

    <!-- Pill Filter & Search Toolbar -->
    <section class="admin-card rounded-2xl p-4 sm:p-5">
      <div v-if="viewMode === 'LIST'" class="flex flex-wrap gap-2" role="tablist" aria-label="Filter antrean status pesanan">
        <button
          v-for="tab in ADMIN_ORDER_QUEUE_TABS"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.value"
          class="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
          :class="activeTab === tab.value ? 'border-transparent bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'border-[var(--adm-border)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] hover:border-[var(--adm-border-strong)]'"
          @click="activeTab = tab.value"
        >
          <span>{{ tab.label }}</span>
          <span
            class="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums"
            :class="activeTab === tab.value ? 'bg-[#c81e2b] text-white' : 'bg-[var(--adm-surface)] text-[var(--adm-text)]'"
          >
            {{ tabCounts[tab.value] }}
          </span>
        </button>
      </div>

      <div
        class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_200px_210px_auto]"
        :class="viewMode === 'LIST' ? 'mt-4 border-t border-[var(--adm-border)] pt-4' : ''"
      >
        <div class="relative sm:col-span-2 lg:col-span-1">
          <label for="admin-order-search" class="sr-only">Cari kode nota, brand, pelanggan, atau akun media</label>
          <Search
            class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--adm-text-muted)]"
            :stroke-width="1.9"
            aria-hidden="true"
          />
          <input
            id="admin-order-search"
            v-model="searchQuery"
            type="search"
            placeholder="Cari kode HLP-..., nama brand, pelanggan, atau @akun..."
            class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] pr-3.5 pl-10 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>
        <div>
          <label for="admin-scheme-filter" class="sr-only">Filter skema pembayaran</label>
          <select
            id="admin-scheme-filter"
            v-model="schemeFilter"
            class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none"
          >
            <option value="ALL">Semua Skema Bayar</option>
            <option value="FULL">Bayar Penuh (100%)</option>
            <option value="DP">DP 50%</option>
            <option value="INVOICE">Invoice Resmi</option>
          </select>
        </div>
        <div>
          <label for="admin-sort-filter" class="sr-only">Urutkan pesanan</label>
          <select
            id="admin-sort-filter"
            v-model="sortBy"
            class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none"
          >
            <option value="NEWEST">Urutkan: Terbaru</option>
            <option value="HIGHEST_REMAINING">Sisa Tagihan Terbesar</option>
            <option value="UNREAD_FIRST">Chat Pelanggan Baru Dulu</option>
          </select>
        </div>
        <button
          v-if="hasActiveFilters"
          type="button"
          class="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[11px] font-bold text-[var(--adm-accent-text)] transition-colors hover:border-[#c81e2b] hover:bg-[#c81e2b] hover:text-white sm:col-span-2 lg:col-span-1"
          @click="resetFilters"
        >
          <RotateCcw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>
    </section>

    <!-- Board View -->
    <AdminOrdersKanbanBoard
      v-if="viewMode === 'BOARD'"
      :orders="filteredOrders"
      @quick-approve="handleQuickApprove"
    />

    <!-- List Empty State -->
    <section v-else-if="filteredOrders.length === 0" class="admin-card rounded-2xl p-8 text-center">
      <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Tidak Ada Pesanan pada Filter Ini</h2>
      <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
        Coba reset filter atau muat contoh pesanan dari halaman Ringkasan Admin.
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-3">
        <button
          v-if="hasActiveFilters"
          type="button"
          class="min-h-[44px] cursor-pointer rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-bold text-[var(--adm-pill-active-text)] hover:bg-[#c81e2b] hover:text-white"
          @click="resetFilters"
        >
          Tampilkan Semua Pesanan
        </button>
        <NuxtLink
          to="/admin"
          class="inline-flex min-h-[44px] items-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)]"
        >
          ← Kembali ke Ringkasan
        </NuxtLink>
      </div>
    </section>

    <!-- List View Cards -->
    <ul v-else class="m-0 list-none space-y-3.5 p-0">
      <li
        v-for="(order, idx) in filteredOrders"
        :key="order.id"
        class="admin-card admin-bento-enter rounded-2xl p-5 transition-colors hover:border-[var(--adm-border-strong)]"
        :style="{ animationDelay: `${Math.min(idx, 6) * 45}ms` }"
      >
        <div class="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
                {{ order.orderCode }}
              </span>
              <span
                class="rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
                :class="getAdminStatusBadgeClass(order.status)"
              >
                {{ ORDER_STATUS_LABELS[order.status] }}
              </span>
              <span class="rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--adm-text)]">
                {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}
              </span>
              <span
                v-if="countOrderUnreadByAdmin(order) > 0"
                class="inline-flex items-center gap-1 rounded-full bg-[#c81e2b] px-2.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums"
              >
                <MessageSquareMore class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
                {{ countOrderUnreadByAdmin(order) }} Chat Baru
              </span>
            </div>

            <h2 class="m-0 text-[18px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
              {{ order.brandName }}
            </h2>

            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--adm-text-muted)]">
              <span>PIC: <strong class="text-[var(--adm-text)]">{{ order.customerName }}</strong></span>
              <span class="inline-flex items-center gap-1 tabular-nums">
                <Phone class="h-3.5 w-3.5" :stroke-width="1.9" aria-hidden="true" />
                {{ order.customerWhatsapp }}
              </span>
              <span>· {{ itemSummaryLabel(order) }}</span>
            </div>

            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--adm-text-muted)]">
              <span>Dibuat {{ formatShortDateTime(order.createdAt) }}</span>
              <span
                v-if="order.paymentSummary.scheme === 'INVOICE' && order.paymentSummary.invoiceDueAt"
                class="inline-flex items-center gap-1 font-semibold text-[var(--adm-text)]"
              >
                <CalendarClock class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
                Jatuh Tempo: {{ formatIndonesianFullDateTime(order.paymentSummary.invoiceDueAt) }}
              </span>
              <span
                v-else-if="paymentExpiryHint(order)"
                class="inline-flex items-center gap-1 font-semibold text-[var(--adm-accent-text)]"
              >
                <Clock class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                {{ paymentExpiryHint(order) }}
              </span>
            </div>
          </div>

          <div class="flex flex-col items-start gap-2.5 border-t border-[var(--adm-border)] pt-3 md:items-end md:border-t-0 md:pt-0">
            <div class="text-left md:text-right">
              <div class="text-[10px] font-bold tracking-[1px] text-[var(--adm-text-muted)] uppercase">Total Nota</div>
              <div class="text-[20px] font-black text-[var(--adm-text)] tabular-nums">
                {{ formatIdr(order.paymentSummary.totalIdr) }}
              </div>
              <div class="text-[11px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
                Terbayar {{ formatIdr(order.paymentSummary.paidIdr) }} · Sisa {{ formatIdr(order.paymentSummary.remainingIdr) }}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="canQuickApproveInvoice(order)"
                type="button"
                class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
                @click="handleQuickApprove(order.id, order.orderCode)"
              >
                <FileCheck2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                <span>Setujui Invoice</span>
              </button>
              <button
                v-if="canQuickSettleInvoice(order)"
                type="button"
                class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-success-border)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-success-text)] transition-colors hover:border-emerald-700 hover:bg-emerald-700 hover:text-white max-lg:min-h-[44px]"
                @click="handleQuickSettle(order.id, order.orderCode)"
              >
                <CheckCircle2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                <span>Tandai Lunas</span>
              </button>
              <NuxtLink
                :to="`/admin/orders/${order.id}`"
                class="group inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white no-underline transition-colors hover:bg-[#ed3541] max-lg:min-h-[44px]"
              >
                <span>Kelola Pesanan</span>
                <ArrowRight class="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" :stroke-width="2.2" aria-hidden="true" />
              </NuxtLink>
            </div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
