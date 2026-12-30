<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  ArrowLeft,
  CalendarClock,
  Clock,
  ExternalLink,
  FileText,
  History,
  Layers,
  MapPin,
  Phone,
  Printer,
  Video,
} from '@lucide/vue'
import AdminOrderBillingPanel from '~/components/admin/AdminOrderBillingPanel.vue'
import AdminOrderChatPanel from '~/components/admin/AdminOrderChatPanel.vue'
import AdminOrderSchedulePanel from '~/components/admin/AdminOrderSchedulePanel.vue'
import OrderBriefReadSummary from '~/components/portal/OrderBriefReadSummary.vue'
import { buildWhatsappDirectUrl, getAdminStatusBadgeClass } from '~/data/admin-analytics'
import {
  CONTENT_FORMAT_LABELS,
  formatIdr,
  PAYMENT_SCHEME_LABELS,
  PUBLICATION_STYLE_LABELS,
} from '~/data/catalog'
import {
  formatRemainingPaymentWindow,
  formatWitaExpiryTimestamp,
  resolveEffectivePaymentExpiryIso,
} from '~/data/order-expiry'
import {
  formatIndonesianFullDateTime,
  formatShortDateTime,
  ORDER_STATUS_LABELS,
  sanitizeGoogleDriveOrHttpsUrl,
} from '~/data/orders'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
})

useSeoMeta({
  title: 'Kelola Pesanan · Admin Hallopedia',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const { allOrders, fetchAdminOrderById } = useAdminPortal()
const orderId = computed(() => String(route.params.id ?? ''))
const isLoadingDetail = ref(false)
const order = computed(() => allOrders.value.find((item) => item.id === orderId.value) ?? null)

async function loadOrderDetail(id: string) {
  if (!id) return
  isLoadingDetail.value = true
  try { await fetchAdminOrderById(id) } finally { isLoadingDetail.value = false }
}

onMounted(() => { void loadOrderDetail(orderId.value) })
watch(orderId, (nextId, prevId) => { if (nextId && nextId !== prevId) void loadOrderDetail(nextId) })

const expiryIso = computed(() => (order.value ? resolveEffectivePaymentExpiryIso(order.value) : null))
const expiryWindow = computed(() => (expiryIso.value ? formatRemainingPaymentWindow(expiryIso.value) : null))
const expiryWitaLabel = computed(() => formatWitaExpiryTimestamp(expiryIso.value))

const whatsappUrl = computed(() => {
  if (!order.value) return null
  return buildWhatsappDirectUrl(
    order.value.customerWhatsapp,
    `Halo Kak ${order.value.customerName}, saya dari Admin Operasional Hallopedia terkait pesanan ${order.value.orderCode} (${order.value.brandName}).`,
  )
})

const checkoutScheduleLabel = computed(() => {
  if (!order.value) return null
  return formatIndonesianFullDateTime(
    order.value.schedulePreference?.preferredDate ?? order.value.targetPublishDate,
    order.value.schedulePreference?.preferredTimeWita ?? null,
  )
})

const checkoutVisitLocation = computed(() =>
  order.value?.schedulePreference?.serviceType === 'VISIT_PRODUCTION'
    ? order.value.schedulePreference.meetingLocation.trim()
    : '',
)

const checkoutVisitMapsUrl = computed(() => {
  if (order.value?.schedulePreference?.serviceType !== 'VISIT_PRODUCTION') return null
  const raw = order.value.schedulePreference.meetingMapsUrl
  return raw ? sanitizeGoogleDriveOrHttpsUrl(raw) : null
})

const hasMixedDirectAndVisit = computed(
  () =>
    order.value?.serviceType === 'VISIT_PRODUCTION' &&
    Boolean(order.value.itemsSnapshot?.some((item) => item.itemKind !== 'VISIT_PACKAGE')),
)

function handlePrintOrder() {
  if (!import.meta.client) return
  window.print()
}
</script>

<template>
  <div v-if="!order" class="admin-card rounded-2xl p-8 text-center">
    <h1 class="m-0 text-[22px] font-extrabold text-[var(--adm-text)]">
      {{ isLoadingDetail ? 'Memuat Detail Pesanan...' : 'Pesanan Tidak Ditemukan' }}
    </h1>
    <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
      {{ isLoadingDetail ? 'Mengambil data terbaru pesanan dari server operasional Hallopedia.' : 'ID pesanan tidak tersedia di data operasional saat ini.' }}
    </p>
    <div class="mt-5">
      <NuxtLink
        to="/admin/orders"
        class="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-bold text-[var(--adm-pill-active-text)] no-underline hover:bg-[#c81e2b] hover:text-white"
      >
        <ArrowLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        <span>Kembali ke Antrean Pesanan</span>
      </NuxtLink>
    </div>
  </div>

  <div v-else class="space-y-5">
    <!-- Top Utility Bar -->
    <div class="no-print flex flex-wrap items-center justify-between gap-3">
      <NuxtLink
        to="/admin/orders"
        class="inline-flex min-h-[40px] items-center gap-1.5 text-[12px] font-bold text-[var(--adm-text-muted)] no-underline hover:text-[var(--adm-text)]"
      >
        <ArrowLeft class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
        <span>Kembali ke Antrean Pesanan</span>
      </NuxtLink>

      <div class="flex flex-wrap items-center gap-2">
        <a
          v-if="whatsappUrl"
          :href="whatsappUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[11px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
        >
          <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>WhatsApp PIC</span>
          <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
        </a>
        <button
          v-if="(order.status !== 'CANCELLED' && order.status !== 'EXPIRED') || order.hasReconciliationFlag"
          type="button"
          class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[11px] font-bold text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
          @click="handlePrintOrder"
        >
          <Printer class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>{{ order.status === 'CANCELLED' || order.status === 'EXPIRED' ? 'Cetak Bukti Rekonsiliasi' : 'Cetak Nota / Invoice' }}</span>
        </button>
      </div>
    </div>

    <!-- Contrasting Dark Order Hero Card -->
    <section class="admin-bento-enter rounded-2xl border border-[var(--adm-hero-border)] border-t-2 border-t-[#ed3541] bg-[var(--adm-hero-bg)] p-5 text-white sm:p-6 print:border print:border-[#0b0b0b] print:bg-white print:text-[#0b0b0b]">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[11px] font-extrabold tracking-[1.3px] text-[#ff6b74] uppercase tabular-nums print:text-[#0b0b0b]">
              {{ order.orderCode }} · {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}
            </span>
            <span
              class="rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
              :class="getAdminStatusBadgeClass(order.status)"
            >
              {{ ORDER_STATUS_LABELS[order.status] }}
            </span>
          </div>
          <h1 class="mt-2 mb-0 text-[24px] font-extrabold tracking-[-0.03em] text-white sm:text-[28px] print:text-[#0b0b0b]">
            {{ order.brandName }}
          </h1>
          <div class="mt-1.5 text-[13px] text-[#ccc] print:text-[#404040]">
            PIC Pelanggan: <strong class="text-white print:text-[#0b0b0b]">{{ order.customerName }}</strong> · {{ order.customerEmail }} · WA {{ order.customerWhatsapp }}
          </div>
        </div>

        <div class="grid w-full grid-cols-1 divide-y divide-white/10 rounded-xl border border-white/10 bg-[var(--adm-hero-surface)] px-4 py-2.5 text-left sm:w-auto sm:grid-cols-3 sm:gap-4 sm:divide-y-0 sm:py-3 sm:text-right print:grid-cols-3 print:gap-3 print:divide-y-0 print:border-black/20 print:bg-[#f6f5f2]">
          <div class="flex items-center justify-between gap-3 py-1.5 sm:block sm:py-0">
            <div class="text-[9px] font-bold tracking-[1.1px] text-[#a6a6b0] uppercase print:text-[#525252]">Total Nota</div>
            <div class="text-[15px] font-black whitespace-nowrap text-white tabular-nums sm:mt-0.5 print:text-[#0b0b0b]">
              {{ formatIdr(order.paymentSummary.totalIdr) }}
            </div>
          </div>
          <div class="flex items-center justify-between gap-3 py-1.5 sm:block sm:py-0">
            <div class="text-[9px] font-bold tracking-[1.1px] text-[#a6a6b0] uppercase print:text-[#525252]">Terbayar</div>
            <div class="text-[15px] font-black whitespace-nowrap text-emerald-400 tabular-nums sm:mt-0.5 print:text-[#0b0b0b]">
              {{ formatIdr(order.paymentSummary.paidIdr) }}
            </div>
          </div>
          <div class="flex items-center justify-between gap-3 py-1.5 sm:block sm:py-0">
            <div class="text-[9px] font-bold tracking-[1.1px] text-[#a6a6b0] uppercase print:text-[#525252]">Sisa Tagihan</div>
            <div class="text-[15px] font-black whitespace-nowrap text-white tabular-nums sm:mt-0.5 print:text-[#0b0b0b]">
              {{ formatIdr(order.paymentSummary.remainingIdr) }}
            </div>
          </div>
        </div>
      </div>

      <div
        v-if="expiryWindow && expiryWitaLabel"
        class="mt-4 flex items-center gap-2 rounded-xl border-l-2 border-[#ed3541] bg-white/[0.06] px-3.5 py-2.5 text-[12px] text-[#d4d4d4] print:border print:border-black/20 print:border-l-[#b81d28] print:bg-[#f6f5f2] print:text-[#404040]"
      >
        <Clock class="h-4 w-4 shrink-0 text-[#ff6b74] print:text-[#b81d28]" :stroke-width="2" aria-hidden="true" />
        <span><strong class="text-white print:text-[#0b0b0b]">Batas Pembayaran 12 Jam:</strong> {{ expiryWitaLabel }} ({{ expiryWindow.label }})</span>
      </div>
    </section>

    <AdminOrderBillingPanel :order="order" />

    <!-- Main 2-Column Operational Workspace -->
    <div class="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] print:block">
      <div class="min-w-0 space-y-5">
        <!-- Locked Multi-Item Nota Breakdown -->
        <section class="admin-card rounded-2xl p-5 sm:p-6">
          <header class="border-b border-[var(--adm-border)] pb-3.5">
            <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
              <Layers class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
              <span>Rincian Item Nota Terkunci</span>
            </div>
            <h2 class="mt-1 mb-0 text-[17px] font-extrabold text-[var(--adm-text)]">
              {{ order.sourceName }}
            </h2>
          </header>

          <ul v-if="order.itemsSnapshot && order.itemsSnapshot.length > 0" class="mt-4 mb-0 list-none space-y-3 p-0">
            <li
              v-for="item in order.itemsSnapshot"
              :key="item.id"
              class="rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-3.5"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface)] px-2.5 py-0.5 text-[9px] font-extrabold text-[var(--adm-text)] uppercase">
                      {{ CONTENT_FORMAT_LABELS[item.contentFormat] }}
                    </span>
                    <span
                      v-if="item.publicationStyle"
                      class="rounded-full border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2.5 py-0.5 text-[9px] font-extrabold text-[var(--adm-code-text)] uppercase"
                    >
                      {{ PUBLICATION_STYLE_LABELS[item.publicationStyle] }}
                    </span>
                  </div>
                  <div class="mt-1.5 text-[14px] font-extrabold text-[var(--adm-text)]">
                    {{ item.label }}
                  </div>
                  <div v-if="item.sublabel" class="mt-0.5 text-[11px] text-[var(--adm-text-muted)]">
                    {{ item.sublabel }}
                  </div>
                </div>
                <div class="text-[15px] font-black text-[var(--adm-text)] tabular-nums">
                  {{ formatIdr(item.subtotalIdr) }}
                </div>
              </div>

              <div
                v-if="item.bonusMirroringNote"
                class="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[#c81e2b]/30 bg-[var(--adm-accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--adm-accent-text)]"
              >
                <Video class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
                <span>Bonus Termasuk: {{ item.bonusMirroringNote }}</span>
              </div>

              <div class="mt-2.5 flex flex-wrap gap-1.5">
                <span
                  v-for="acc in item.accounts"
                  :key="`${item.id}-${acc.id}`"
                  class="rounded-lg border border-[var(--adm-border)] bg-[var(--adm-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--adm-text)]"
                >
                  {{ acc.handle }}
                </span>
              </div>
            </li>
          </ul>

          <div v-else class="mt-4 flex flex-wrap gap-1.5">
            <span
              v-for="acc in order.accountsSnapshot"
              :key="acc.id"
              class="rounded-lg border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--adm-text)]"
            >
              {{ acc.name }} ({{ acc.handle }})
            </span>
          </div>
        </section>

        <!-- Checkout Preferences + Brief & Materials -->
        <section class="admin-card rounded-2xl p-5 sm:p-6">
          <header class="border-b border-[var(--adm-border)] pb-3.5">
            <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
              <FileText class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
              <span>Preferensi Checkout, Brief &amp; Materi</span>
            </div>
            <h2 class="mt-1 mb-0 text-[17px] font-extrabold text-[var(--adm-text)]">
              Dokumen Brief &amp; Lokasi Koordinasi
            </h2>
          </header>

          <dl class="mt-4 mb-0 space-y-2.5 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-4 text-[12px]">
            <div v-if="hasMixedDirectAndVisit" class="rounded-lg border-l-2 border-[#c81e2b] bg-[var(--adm-surface)] px-3 py-2 text-[11px] font-semibold text-[var(--adm-text)]">
              Nota Gabungan: mencakup paket Visit Produksi sekaligus item Publikasi Langsung.
            </div>
            <div class="grid gap-1 sm:grid-cols-[170px_1fr]">
              <dt class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1px] text-[var(--adm-text-muted)] uppercase">
                <CalendarClock class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
                <span>{{ order.serviceType === 'VISIT_PRODUCTION' ? 'Target Visit Awal' : 'Target Tayang Awal' }}</span>
              </dt>
              <dd class="m-0 font-bold text-[var(--adm-text)]">
                {{ checkoutScheduleLabel || 'Fleksibel (belum ditentukan saat checkout)' }}
              </dd>
            </div>
            <div v-if="order.serviceType === 'VISIT_PRODUCTION'" class="grid gap-1 sm:grid-cols-[170px_1fr]">
              <dt class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1px] text-[var(--adm-text-muted)] uppercase">
                <MapPin class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
                <span>Lokasi Visit Checkout</span>
              </dt>
              <dd class="m-0 text-[var(--adm-text)]">
                <span class="font-semibold">{{ checkoutVisitLocation || 'Menunggu pelengkapan alamat di brief' }}</span>
                <a
                  v-if="checkoutVisitMapsUrl"
                  :href="checkoutVisitMapsUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="ml-2 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
                >
                  <span>Buka Maps</span>
                  <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
                </a>
              </dd>
            </div>
            <div v-if="order.initialNotes" class="grid gap-1 border-t border-[var(--adm-border)] pt-2 sm:grid-cols-[170px_1fr]">
              <dt class="text-[10px] font-bold tracking-[1px] text-[var(--adm-text-muted)] uppercase">Catatan Awal</dt>
              <dd class="m-0 text-[var(--adm-text)]">{{ order.initialNotes }}</dd>
            </div>
          </dl>

          <div class="mt-4">
            <div v-if="order.brief || order.materials.length > 0" class="rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface)] p-4 text-[var(--adm-text)]">
              <OrderBriefReadSummary
                :order-id="order.id"
                :brief="order.brief"
                :materials="order.materials"
                :allow-download="true"
              />
            </div>
            <p v-else class="m-0 rounded-xl border border-dashed border-[var(--adm-border-strong)] p-4 text-[12px] text-[var(--adm-text-muted)]">
              Pelanggan belum mengirimkan formulir brief lanjutan atau lampiran materi. Gunakan preferensi checkout di atas atau koordinasikan via Live Chat.
            </p>
          </div>
        </section>

        <AdminOrderSchedulePanel :order="order" />
      </div>

      <!-- Right Column: Live Chat + Audit Log (Hidden when Printing Official Nota/Invoice) -->
      <div class="no-print space-y-5">
        <AdminOrderChatPanel :order="order" />

        <section class="admin-card rounded-2xl p-5 sm:p-6">
          <header class="border-b border-[var(--adm-border)] pb-3.5">
            <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
              <History class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
              <span>Jejak Audit Status</span>
            </div>
            <h2 class="mt-1 mb-0 text-[17px] font-extrabold text-[var(--adm-text)]">
              Riwayat Pembaruan Pesanan
            </h2>
          </header>

          <ol class="mt-4 mb-0 list-none space-y-2.5 p-0">
            <li
              v-for="log in order.statusLogs"
              :key="log.id"
              class="rounded-xl border-l-2 border-l-[#c81e2b] bg-[var(--adm-surface-muted)] py-2.5 pr-3 pl-3.5"
            >
              <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold tracking-[0.8px] uppercase">
                <span class="text-[var(--adm-text)]">{{ ORDER_STATUS_LABELS[log.status] }}</span>
                <span class="text-[var(--adm-text-muted)] tabular-nums">{{ formatShortDateTime(log.createdAt) }}</span>
              </div>
              <p class="mt-1 mb-0 text-[12px] leading-[1.5] text-[var(--adm-text-muted)]">
                {{ log.note }}
              </p>
            </li>
          </ol>
        </section>
      </div>
    </div>
  </div>
</template>
