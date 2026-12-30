<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowDown, ArrowLeft, Building2, Clock, CreditCard, History, Layers, MessageSquareMore, RotateCcw, Video } from '@lucide/vue'
import CheckoutPaymentModal from '~/components/checkout/CheckoutPaymentModal.vue'
import OrderAdminChatCard from '~/components/portal/OrderAdminChatCard.vue'
import OrderPaymentBillingCard from '~/components/portal/OrderPaymentBillingCard.vue'
import OrderScheduleBriefCard from '~/components/portal/OrderScheduleBriefCard.vue'
import OrderScheduleTimelineCard from '~/components/portal/OrderScheduleTimelineCard.vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import { useCatalogData } from '~/composables/useCatalogData'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { getAdminStatusBadgeClass } from '~/data/admin-analytics'
import { CONTENT_FORMAT_LABELS, DISTRIBUTION_MODE_LABELS, PAYMENT_SCHEME_LABELS, SERVICE_TYPE_LABELS, formatIdr } from '~/data/catalog'
import { canPayInvoiceOnline, resolveInvoiceDueState } from '~/data/invoice-paylater'
import { ORDER_PAYMENT_EXPIRY_HOURS, ORDER_STATUS_LABELS, formatRemainingPaymentWindow, formatShortDateTime, formatWitaExpiryTimestamp, resolveEffectivePaymentExpiryIso } from '~/data/orders'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { currentCustomer, isAuthHydrated, hydrateAuth } = useCustomerAuth()
const { fetchOrderById, syncExpiredOrders, getCustomerOrderById, recreateDraftFromOrder } = useOrderPortal()

const isPaymentModalOpen = ref(false)
const isDetailLoading = ref(true)
const recreateError = ref('')
const nowMs = ref(Date.now())
let expirySyncTimer: ReturnType<typeof setInterval> | null = null
const chatContainerRef = ref<HTMLElement | null>(null)
const adminChatCardRef = ref<InstanceType<typeof OrderAdminChatCard> | null>(null)
const orderId = computed(() => String(route.params.id ?? ''))
const order = computed(() => (orderId.value ? getCustomerOrderById(orderId.value) : null))
const orderExpiryIso = computed(() => (order.value ? resolveEffectivePaymentExpiryIso(order.value) : null))
const orderExpiryLabel = computed(() => formatWitaExpiryTimestamp(orderExpiryIso.value))
const orderRemainingWindow = computed(() => formatRemainingPaymentWindow(orderExpiryIso.value, nowMs.value))

const unreadAdminCount = computed(() =>
  order.value ? order.value.messages.filter((m) => m.senderRole === 'ADMIN' && !m.readByCustomer).length : 0,
)
const canTriggerPaymentModal = computed(() => {
  if (!order.value || order.value.status === 'CANCELLED' || order.value.status === 'EXPIRED') return false
  if (canPayInvoiceOnline(order.value)) return true
  return order.value.paymentSummary.scheme !== 'INVOICE' && !orderRemainingWindow.value?.isExpired && order.value.paymentSummary.remainingIdr > 0
})
const invoiceDueState = computed(() => (order.value ? resolveInvoiceDueState(order.value, nowMs.value) : null))
const paymentCtaLabel = computed(() => {
  if (!order.value) return 'Bayar Sekarang'
  if (order.value.paymentSummary.scheme === 'INVOICE') return 'Bayar Tagihan Invoice'
  return order.value.paymentSummary.paidIdr === 0 ? 'Bayar Sekarang' : 'Lunasi Sisa Tagihan'
})
const invoiceStatusLabel = computed(() => {
  if (!order.value || order.value.paymentSummary.scheme !== 'INVOICE') return ''
  const s = order.value.paymentSummary.approvalStatus
  return s === 'SETTLED' ? 'Lunas' : s === 'APPROVED' ? 'Disetujui Admin' : 'Menunggu Persetujuan Admin'
})
const visitBaseFeeIdr = computed(() => order.value?.visitBaseFeeIdr ?? 0)
const accountsSubtotalIdr = computed(() =>
  !order.value ? 0 : typeof order.value.accountsSubtotalIdr === 'number'
    ? order.value.accountsSubtotalIdr
    : Math.max(0, order.value.paymentSummary.totalIdr - visitBaseFeeIdr.value),
)

async function loadDetail(id: string) {
  isDetailLoading.value = true
  try { await fetchOrderById(id) } finally { isDetailLoading.value = false }
}

watch(orderId, (nextId, prevId) => {
  if (nextId && nextId !== prevId && currentCustomer.value) void loadDetail(nextId)
})

onMounted(async () => {
  await hydrateAuth()
  if (!currentCustomer.value) {
    await navigateTo({ path: '/login', query: { redirect: route.fullPath } })
    return
  }
  await loadDetail(orderId.value)
  expirySyncTimer = setInterval(() => { nowMs.value = Date.now(); syncExpiredOrders() }, 60_000)
})
onBeforeUnmount(() => { if (expirySyncTimer) clearInterval(expirySyncTimer) })

async function handleRecreateExpiredOrder() {
  if (!order.value) return
  await hydrateCatalogOverrides(true)
  recreateError.value = ''
  const res = await recreateDraftFromOrder(order.value.id, accounts.value, packages.value)
  if (!res.ok) {
    recreateError.value = res.error
    return
  }
  await navigateTo('/checkout')
}

function handlePaymentSynced() {
  isPaymentModalOpen.value = false
  if (orderId.value) void loadDetail(orderId.value)
}

async function openUnreadAdminChat() {
  adminChatCardRef.value?.openChat({ focusInput: true })
  await nextTick()
  chatContainerRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <div class="min-h-screen bg-[#f4f3ef] text-[#0b0b0b]">
    <PortalTopBar />

    <section class="mx-auto max-w-[1400px] px-[5%] py-[clamp(28px,4.5vw,56px)] sm:px-[6%]">
      <div class="no-print mb-5">
        <NuxtLink
          to="/dashboard/orders"
          class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-1 text-[13px] font-bold text-[#525252] no-underline transition-colors hover:text-[#0b0b0b] max-lg:min-h-[44px]"
        >
          <ArrowLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Kembali ke Daftar Pesanan</span>
        </NuxtLink>
      </div>

      <div v-if="!isAuthHydrated || isDetailLoading" class="portal-card p-8 text-[14px] text-[#525252]">
        Memuat rincian pesanan...
      </div>

      <div v-else-if="!order" class="portal-card p-8 sm:p-12">
        <h1 class="mt-0 mb-2 text-[24px] font-extrabold tracking-[-0.02em]">Pesanan Tidak Ditemukan</h1>
        <p class="mt-0 mb-6 text-[14px] text-[#525252]">
          Kode pesanan ini tidak ditemukan di akun Anda. Pastikan Anda masuk menggunakan akun yang sama saat checkout.
        </p>
        <NuxtLink
          to="/dashboard/orders"
          class="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#0b0b0b] px-5 py-2.5 text-[13px] font-bold text-white no-underline hover:bg-[#c81e2b]"
        >
          <ArrowLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Lihat Semua Pesanan</span>
        </NuxtLink>
      </div>

      <template v-else>
        <!-- Contrasting Dark Order Hero Card (Matching Admin Modern Editorial) -->
        <div class="rounded-2xl border border-white/15 border-t-2 border-t-[#ed3541] bg-[#0b0b0b] p-6 text-white shadow-[0_12px_32px_rgba(11,11,11,0.16)] sm:p-7 print:border print:border-[#0b0b0b] print:bg-white print:text-[#0b0b0b]">
          <div class="flex flex-wrap items-start justify-between gap-6">
            <div>
              <div class="flex flex-wrap items-center gap-2.5">
                <span
                  class="rounded-full border px-3 py-1 text-[11px] font-extrabold print:border-[#0b0b0b] print:bg-white print:text-[#0b0b0b]"
                  :class="getAdminStatusBadgeClass(order.status)"
                >
                  {{ ORDER_STATUS_LABELS[order.status] }}
                </span>
                <span class="text-[12px] font-medium text-[#b8b8c0] print:text-[#525252]">
                  Dibuat {{ formatShortDateTime(order.createdAt) }}
                </span>
              </div>
              <h1 class="mt-3 mb-1 text-[clamp(24px,3.2vw,36px)] font-black tracking-[-0.03em] text-white tabular-nums print:text-[#0b0b0b]">
                {{ order.orderCode }}
              </h1>
              <p class="m-0 text-[14px] text-[#d4d4dc] print:text-[#525252]">
                <strong class="text-white print:text-[#0b0b0b]">{{ order.sourceName }}</strong> · {{ order.brandName }} · {{ SERVICE_TYPE_LABELS[order.serviceType] }}
              </p>
            </div>

            <div class="flex w-full flex-col items-stretch gap-3 sm:w-auto sm:items-end">
              <div class="grid grid-cols-1 divide-y divide-white/10 rounded-xl border border-white/10 bg-[#17171a] px-4 py-2.5 text-left sm:grid-cols-3 sm:gap-5 sm:divide-y-0 sm:py-3 sm:text-right print:grid-cols-3 print:border-black/20 print:bg-[#f4f3ef]">
                <div class="flex items-center justify-between gap-3 py-1.5 sm:block sm:py-0">
                  <div class="text-[11px] font-semibold text-[#a6a6b0] print:text-[#525252]">Total ({{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }})</div>
                  <div class="text-[16px] font-black whitespace-nowrap text-white tabular-nums sm:mt-0.5 print:text-[#0b0b0b]">
                    {{ formatIdr(order.paymentSummary.totalIdr) }}
                  </div>
                </div>
                <div class="flex items-center justify-between gap-3 py-1.5 sm:block sm:py-0">
                  <div class="text-[11px] font-semibold text-[#a6a6b0] print:text-[#525252]">Terbayar</div>
                  <div class="text-[16px] font-black whitespace-nowrap text-emerald-400 tabular-nums sm:mt-0.5 print:text-[#0b0b0b]">
                    {{ formatIdr(order.paymentSummary.paidIdr) }}
                  </div>
                </div>
                <div class="flex items-center justify-between gap-3 py-1.5 sm:block sm:py-0">
                  <div class="text-[11px] font-semibold text-[#a6a6b0] print:text-[#525252]">Sisa Tagihan</div>
                  <div class="text-[16px] font-black whitespace-nowrap text-white tabular-nums sm:mt-0.5 print:text-[#0b0b0b]">
                    {{ formatIdr(order.status === 'CANCELLED' || order.status === 'EXPIRED' ? 0 : order.paymentSummary.remainingIdr) }}
                  </div>
                </div>
              </div>

              <button
                v-if="canTriggerPaymentModal"
                type="button"
                class="no-print inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
                @click="isPaymentModalOpen = true"
              >
                <CreditCard class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                <span>{{ paymentCtaLabel }}</span>
              </button>
              <button
                v-else-if="order.status === 'EXPIRED'"
                type="button"
                class="no-print inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
                @click="handleRecreateExpiredOrder"
              >
                <RotateCcw class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                <span>Buat Ulang Nota</span>
              </button>
            </div>
          </div>

          <div
            v-if="order.paymentSummary.scheme === 'INVOICE'"
            class="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-[13px] text-[#d4d4dc] print:border-black/20 print:bg-[#f4f3ef] print:text-[#0b0b0b]"
          >
            <Building2 class="h-4 w-4 shrink-0 text-[#ff6b74] print:text-[#0b0b0b]" :stroke-width="2" aria-hidden="true" />
            <span>
              <strong class="text-white print:text-[#0b0b0b]">Invoice Instansi:</strong>
              {{ order.paymentSummary.companyName }}
              <span v-if="order.paymentSummary.poNumber"> · PO/Ref: {{ order.paymentSummary.poNumber }}</span>
              · Status: <strong class="text-white print:text-[#0b0b0b]">{{ invoiceStatusLabel }}</strong>
              <span v-if="invoiceDueState && 'badgeLabel' in invoiceDueState" class="font-bold text-[#ff858d] print:text-[#0b0b0b]"> · {{ invoiceDueState.badgeLabel }}</span>
            </span>
          </div>
          <div
            v-else-if="order.status === 'PENDING_PAYMENT' && orderExpiryLabel && orderRemainingWindow && !orderRemainingWindow.isExpired"
            class="mt-5 flex items-center gap-2 rounded-xl border-l-4 border-l-[#ed3541] bg-white/[0.06] px-4 py-3 text-[13px] text-[#d4d4dc] print:border print:border-black/20 print:bg-[#f4f3ef] print:text-[#0b0b0b]"
          >
            <Clock class="h-4 w-4 shrink-0 text-[#ff6b74] print:text-[#b81d28]" :stroke-width="2" aria-hidden="true" />
            <span>
              <strong class="text-white print:text-[#0b0b0b]">Batas Bayar {{ ORDER_PAYMENT_EXPIRY_HOURS }} Jam:</strong>
              {{ orderExpiryLabel }} ({{ orderRemainingWindow.label }}) · Slot jadwal terkunci setelah pembayaran masuk.
            </span>
          </div>
        </div>

        <p v-if="recreateError" role="alert" class="no-print mt-4 mb-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-3 text-[13px] font-semibold text-[#8f141e]">
          {{ recreateError }}
        </p>

        <!-- Pita Lompat Cepat Pesan Admin Baru -->
        <div
          v-if="unreadAdminCount > 0"
          role="status"
          class="no-print mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c81e2b]/30 bg-[#0b0b0b] px-5 py-3.5 text-white shadow-sm"
        >
          <div class="flex flex-wrap items-center gap-2.5 text-[13px]">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-[#c81e2b] px-3 py-1 text-[11px] font-extrabold text-white tabular-nums">
              <MessageSquareMore class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>{{ unreadAdminCount }} Pesan Baru</span>
            </span>
            <span class="text-[#e5e5ea]">Admin Operasional mengirim balasan atau pembaruan untuk pesanan ini.</span>
          </div>
          <button
            type="button"
            class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[12px] font-extrabold text-[#0b0b0b] transition-colors hover:bg-[#ed3541] hover:text-white max-lg:min-h-[44px]"
            @click="openUnreadAdminChat"
          >
            <span>Lihat &amp; Buka Chat</span>
            <ArrowDown class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </div>

        <!-- Grid Konten Utama -->
        <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
          <div class="space-y-6">
            <!-- Rincian Nota Terkunci -->
            <section class="portal-card p-5 sm:p-6">
              <template v-if="order.itemsSnapshot && order.itemsSnapshot.length > 0">
                <header class="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] pb-3.5">
                  <div>
                    <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[#525252] uppercase">
                      <Layers class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
                      <span>Rincian Nota Pesanan ({{ order.itemsSnapshot.length }} Item)</span>
                    </div>
                    <h2 class="mt-1 mb-0 text-[18px] font-extrabold text-[#0b0b0b]">{{ order.sourceName }}</h2>
                  </div>
                  <span class="rounded-full border border-black/10 bg-[#f4f3ef] px-3 py-1 text-[11px] font-bold text-[#404040]">
                    Tarif Terkunci
                  </span>
                </header>

                <ul class="m-0 list-none space-y-3 p-0">
                  <li v-for="item in order.itemsSnapshot" :key="item.id" class="portal-card-muted p-4">
                    <div class="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <span class="inline-block rounded-full border border-[#c81e2b]/30 bg-[#fef2f2] px-2.5 py-0.5 text-[11px] font-bold text-[#8f141e] print:border-[#0b0b0b] print:bg-white print:text-[#0b0b0b]">
                          {{ CONTENT_FORMAT_LABELS[item.contentFormat] }}
                        </span>
                        <div class="mt-1.5 text-[14px] font-extrabold text-[#0b0b0b]">{{ item.label }}</div>
                        <div class="text-[12px] text-[#525252]">{{ item.sublabel }}</div>
                      </div>
                      <div class="shrink-0 text-[16px] font-black text-[#0b0b0b] tabular-nums">
                        {{ formatIdr(item.subtotalIdr) }}
                      </div>
                    </div>

                    <div v-if="item.itemKind === 'A_LA_CARTE'" class="mt-2.5 space-y-1 border-l-2 border-black/15 pl-3 text-[12px]">
                      <div v-for="acc in item.accounts" :key="`${item.id}-${acc.id}`" class="flex items-baseline justify-between gap-2 text-[#262626]">
                        <span>1x {{ CONTENT_FORMAT_LABELS[item.contentFormat] }} — <strong>{{ acc.handle }}</strong></span>
                        <span class="font-semibold tabular-nums">{{ acc.appliedUnitPriceIdr !== null ? formatIdr(acc.appliedUnitPriceIdr) : 'Paket' }}</span>
                      </div>
                    </div>
                    <div v-else class="mt-2.5 flex flex-wrap gap-1.5">
                      <span v-for="acc in item.accounts" :key="`${item.id}-${acc.id}`" class="rounded-lg border border-black/10 bg-white px-2.5 py-0.5 text-[12px] font-semibold text-[#262626]">
                        {{ acc.handle }}
                      </span>
                    </div>
                    <div
                      v-if="item.bonusMirroringNote"
                      class="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#c81e2b]/25 bg-[#fef2f2] px-3 py-1 text-[11px] font-bold text-[#8f141e] print:text-[#0b0b0b]"
                    >
                      <Video class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
                      <span>Bonus: {{ item.bonusMirroringNote }}</span>
                    </div>
                  </li>
                </ul>

                <div class="mt-4 flex items-baseline justify-between gap-2 border-t border-black/[0.08] pt-3.5 text-[14px] font-extrabold text-[#0b0b0b]">
                  <span>Total Nota Resmi</span>
                  <span class="text-[18px] text-[#b81d28] tabular-nums print:text-[#0b0b0b]">{{ formatIdr(order.paymentSummary.totalIdr) }}</span>
                </div>
              </template>

              <template v-else>
                <header class="mb-4 flex items-center justify-between border-b border-black/[0.08] pb-3">
                  <h2 class="m-0 inline-flex items-center gap-2 text-[16px] font-extrabold text-[#0b0b0b]">
                    <Layers class="h-4 w-4 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
                    <span>Akun Media Terkunci ({{ order.accountsSnapshot.length }})</span>
                  </h2>
                  <span class="text-[12px] font-semibold text-[#525252]">{{ DISTRIBUTION_MODE_LABELS[order.distributionMode] }}</span>
                </header>
                <div class="divide-y divide-black/[0.07]">
                  <div v-for="acc in order.accountsSnapshot" :key="acc.id" class="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                    <div>
                      <div class="font-bold text-[#0b0b0b]">{{ acc.name }}</div>
                      <div class="text-[12px] text-[#525252]">{{ acc.handle }} · {{ acc.regionLabel }}</div>
                    </div>
                    <div class="font-bold text-[#0b0b0b] tabular-nums">
                      {{ acc.appliedUnitPriceIdr !== null ? formatIdr(acc.appliedUnitPriceIdr) : 'Paket Tetap' }}
                    </div>
                  </div>
                </div>
                <div v-if="visitBaseFeeIdr > 0" class="mt-4 space-y-2 border-t border-black/[0.08] pt-3.5 text-[13px]">
                  <div class="flex items-baseline justify-between gap-2 text-[#525252]">
                    <span>Subtotal {{ order.accountsSnapshot.length }} Akun Media</span>
                    <span class="font-semibold text-[#0b0b0b] tabular-nums">{{ formatIdr(accountsSubtotalIdr) }}</span>
                  </div>
                  <div class="flex items-baseline justify-between gap-2 text-[#525252]">
                    <span>Biaya Kru Liputan &amp; Editing Visit</span>
                    <span class="font-semibold text-[#0b0b0b] tabular-nums">{{ formatIdr(visitBaseFeeIdr) }}</span>
                  </div>
                  <div class="flex items-baseline justify-between gap-2 border-t border-black/[0.08] pt-2 font-extrabold text-[#0b0b0b]">
                    <span>Total Pesanan</span>
                    <span class="text-[#b81d28] tabular-nums">{{ formatIdr(order.paymentSummary.totalIdr) }}</span>
                  </div>
                </div>
              </template>
            </section>

            <OrderPaymentBillingCard :order="order" @open-payment="isPaymentModalOpen = true" />
            <OrderScheduleBriefCard :order="order" />
            <OrderScheduleTimelineCard :order="order" />
          </div>

          <div ref="chatContainerRef" class="space-y-6 lg:sticky lg:top-24">
            <div class="no-print">
              <OrderAdminChatCard ref="adminChatCardRef" :order="order" />
            </div>

            <section class="portal-card p-5 sm:p-6">
              <header class="border-b border-black/[0.08] pb-3.5">
                <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[#525252] uppercase">
                  <History class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
                  <span>Jejak Audit Status</span>
                </div>
                <h2 class="mt-1 mb-0 text-[17px] font-extrabold text-[#0b0b0b]">
                  Riwayat Pembaruan Pesanan
                </h2>
              </header>
              <ol class="mt-4 mb-0 list-none space-y-2.5 p-0">
                <li v-for="log in order.statusLogs" :key="log.id" class="rounded-xl border-l-4 border-l-[#c81e2b] bg-[#f4f3ef] py-3 pr-3.5 pl-4">
                  <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                    <span class="text-[#0b0b0b]">{{ ORDER_STATUS_LABELS[log.status] }}</span>
                    <span class="text-[#525252] tabular-nums">{{ formatShortDateTime(log.createdAt) }}</span>
                  </div>
                  <p class="mt-1 mb-0 text-[13px] leading-[1.55] text-[#404040]">{{ log.note }}</p>
                </li>
              </ol>
            </section>
          </div>
        </div>
      </template>
    </section>

    <CheckoutPaymentModal
      :is-open="isPaymentModalOpen"
      :order="order"
      @close="isPaymentModalOpen = false"
      @synced="handlePaymentSynced"
    />
  </div>
</template>
