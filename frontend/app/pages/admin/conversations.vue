<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  ArrowRight,
  HelpCircle,
  MessageSquareMore,
  Phone,
  Search,
} from '@lucide/vue'
import AdminOrderChatPanel from '~/components/admin/AdminOrderChatPanel.vue'
import AdminPreInquiriesPanel from '~/components/admin/AdminPreInquiriesPanel.vue'
import { buildWhatsappDirectUrl, getAdminStatusBadgeClass } from '~/data/admin-analytics'
import { formatShortDateTime, ORDER_STATUS_LABELS } from '~/data/orders'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
})

useSeoMeta({
  title: 'Inbox Live Chat · Admin Hallopedia',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const {
  allOrders,
  conversationThreads,
  preTransactionInquiries,
  totalUnreadCustomerMessages,
  pendingInquiriesCount,
  hydrateAdminOrders,
  markOrderCustomerMessagesRead,
} = useAdminPortal()

const activeChannel = ref<'POST_ORDER' | 'PRE_INQUIRIES'>(
  route.query.channel === 'PRE_INQUIRIES' ? 'PRE_INQUIRIES' : 'POST_ORDER',
)
const filterMode = ref<'ALL' | 'UNREAD'>('ALL')
const searchQuery = ref('')
const selectedOrderId = ref<string>(
  typeof route.query.orderId === 'string' ? route.query.orderId : '',
)

watch(
  () => route.query.channel,
  (val) => {
    if (val === 'PRE_INQUIRIES') activeChannel.value = 'PRE_INQUIRIES'
    else if (val === 'POST_ORDER') activeChannel.value = 'POST_ORDER'
  },
)

watch(
  () => route.query.orderId,
  (val) => {
    if (typeof val === 'string' && val.trim()) {
      activeChannel.value = 'POST_ORDER'
      selectedOrderId.value = val.trim()
    }
  },
)

onMounted(() => {
  hydrateAdminOrders(true)
})

const filteredThreads = computed(() => {
  const needle = searchQuery.value.trim().toLowerCase()
  return conversationThreads.value.filter((thread) => {
    if (filterMode.value === 'UNREAD' && thread.unreadByAdminCount === 0) return false
    if (!needle) return true
    const haystack = `${thread.orderCode} ${thread.brandName} ${thread.customerName}`.toLowerCase()
    return haystack.includes(needle)
  })
})

watch(
  filteredThreads,
  (threads) => {
    if (threads.length === 0) {
      selectedOrderId.value = ''
      return
    }
    const requestedOrderId =
      typeof route.query.orderId === 'string' ? route.query.orderId.trim() : ''
    if (requestedOrderId && threads.some((t) => t.orderId === requestedOrderId) && !selectedOrderId.value) {
      selectedOrderId.value = requestedOrderId
      return
    }
    const stillExists = threads.some((t) => t.orderId === selectedOrderId.value)
    if (!stillExists) {
      selectedOrderId.value =
        requestedOrderId && threads.some((t) => t.orderId === requestedOrderId)
          ? requestedOrderId
          : threads[0]!.orderId
    }
  },
  { immediate: true },
)

const selectedOrder = computed(
  () => allOrders.value.find((order) => order.id === selectedOrderId.value) ?? null,
)

const selectedOrderWaUrl = computed(() =>
  selectedOrder.value
    ? buildWhatsappDirectUrl(
        selectedOrder.value.customerWhatsapp,
        `Halo Kak ${selectedOrder.value.customerName}, Admin Hallopedia ingin koordinasi pesanan ${selectedOrder.value.orderCode}.`,
      )
    : null,
)

function selectThread(orderId: string, unreadCount: number) {
  selectedOrderId.value = orderId
  if (unreadCount > 0) {
    void markOrderCustomerMessagesRead(orderId)
  }
}
</script>

<template>
  <div class="space-y-5">
    <!-- Clean Editorial Header -->
    <section class="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--adm-border)] pb-5">
      <div>
        <h1 class="m-0 text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-0.035em] text-[var(--adm-text)]">
          Live Chat &amp; <span class="text-[var(--adm-accent-text)]">Tanya Admin.</span>
        </h1>
        <p class="mt-1 mb-0 max-w-[660px] text-[13px] text-[var(--adm-text-muted)]">
          Kelola koordinasi pasca-transaksi yang terikat kode nota sekaligus tindak lanjuti pertanyaan calon klien dari widget Katalog.
        </p>
      </div>

      <!-- Pill Channel Switcher -->
      <div class="inline-flex flex-wrap gap-2" role="tablist" aria-label="Pilih saluran kotak masuk Admin">
        <button
          type="button"
          role="tab"
          :aria-selected="activeChannel === 'POST_ORDER'"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-full border px-4 text-[12px] font-bold transition-colors"
          :class="activeChannel === 'POST_ORDER' ? 'border-transparent bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]'"
          @click="activeChannel = 'POST_ORDER'"
        >
          <MessageSquareMore class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Chat Pesanan</span>
          <span
            class="rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums"
            :class="totalUnreadCustomerMessages > 0 ? 'bg-[#c81e2b] text-white' : activeChannel === 'POST_ORDER' ? 'bg-[var(--adm-pill-active-chip-bg)] text-[var(--adm-pill-active-chip-text)]' : 'bg-[var(--adm-surface-muted)] text-[var(--adm-text)]'"
          >
            {{ totalUnreadCustomerMessages > 0 ? `${totalUnreadCustomerMessages} Baru` : conversationThreads.length }}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          :aria-selected="activeChannel === 'PRE_INQUIRIES'"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-full border px-4 text-[12px] font-bold transition-colors"
          :class="activeChannel === 'PRE_INQUIRIES' ? 'border-transparent bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]'"
          @click="activeChannel = 'PRE_INQUIRIES'"
        >
          <HelpCircle class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Tanya Katalog</span>
          <span
            class="rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums"
            :class="pendingInquiriesCount > 0 ? 'bg-[#c81e2b] text-white' : activeChannel === 'PRE_INQUIRIES' ? 'bg-[var(--adm-pill-active-chip-bg)] text-[var(--adm-pill-active-chip-text)]' : 'bg-[var(--adm-surface-muted)] text-[var(--adm-text)]'"
          >
            {{ pendingInquiriesCount > 0 ? `${pendingInquiriesCount} Baru` : preTransactionInquiries.length }}
          </span>
        </button>
      </div>
    </section>

    <template v-if="activeChannel === 'POST_ORDER'">
      <section v-if="conversationThreads.length === 0" class="admin-card rounded-2xl p-8 text-center">
        <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Belum Ada Utas Percakapan Pesanan</h2>
        <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
          Utas chat otomatis terbentuk ketika pelanggan membuat pesanan baru melalui halaman Katalog &amp; Checkout.
        </p>
        <div class="mt-4">
          <NuxtLink
            to="/admin"
            class="inline-flex min-h-[44px] items-center rounded-full bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-bold text-[var(--adm-pill-active-text)] no-underline hover:bg-[#c81e2b] hover:text-white"
          >
            ← Buka Ringkasan Admin
          </NuxtLink>
        </div>
      </section>

      <div v-else class="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[376px_minmax(0,1fr)]">
        <section class="admin-card min-w-0 overflow-hidden rounded-2xl">
          <div class="space-y-3 border-b border-[var(--adm-border)] p-4">
            <div class="inline-flex w-full rounded-full bg-[var(--adm-surface-muted)] p-0.5" role="group" aria-label="Filter utas percakapan">
              <button
                type="button"
                class="min-h-[38px] flex-1 cursor-pointer rounded-full border-0 text-[11px] font-bold transition-colors max-lg:min-h-[44px]"
                :class="filterMode === 'ALL' ? 'bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
                @click="filterMode = 'ALL'"
              >
                Semua ({{ conversationThreads.length }})
              </button>
              <button
                type="button"
                class="min-h-[38px] flex-1 cursor-pointer rounded-full border-0 text-[11px] font-bold transition-colors max-lg:min-h-[44px]"
                :class="filterMode === 'UNREAD' ? 'bg-[#c81e2b] text-white' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
                @click="filterMode = 'UNREAD'"
              >
                Belum Dibaca
              </button>
            </div>

            <div class="relative">
              <label for="admin-inbox-search" class="sr-only">Cari utas percakapan</label>
              <Search
                class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--adm-text-muted)]"
                :stroke-width="1.9"
                aria-hidden="true"
              />
              <input
                id="admin-inbox-search"
                v-model="searchQuery"
                type="search"
                placeholder="Cari brand, pelanggan, atau HLP-..."
                class="min-h-[42px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] pr-3 pl-10 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              />
            </div>
          </div>

          <p v-if="filteredThreads.length === 0" class="p-5 text-[13px] text-[var(--adm-text-muted)]">
            Tidak ada utas yang cocok dengan filter ini.
          </p>

          <ul v-else data-lenis-prevent class="m-0 max-h-[600px] list-none divide-y divide-[var(--adm-border)] overflow-y-auto overscroll-contain p-0">
            <li v-for="thread in filteredThreads" :key="thread.orderId">
              <button
                type="button"
                class="block w-full cursor-pointer border-0 px-4 py-3.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541]"
                :class="
                  selectedOrderId === thread.orderId
                    ? 'border-l-4 border-[#c81e2b] bg-[var(--adm-surface-muted)]'
                    : 'bg-transparent hover:bg-[var(--adm-surface-muted)]'
                "
                @click="selectThread(thread.orderId, thread.unreadByAdminCount)"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
                    {{ thread.orderCode }}
                  </span>
                  <span
                    v-if="thread.unreadByAdminCount > 0"
                    class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums"
                  >
                    {{ thread.unreadByAdminCount }} Baru
                  </span>
                  <span v-else class="text-[10px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
                    {{ formatShortDateTime(thread.lastActivityIso) }}
                  </span>
                </div>

                <div class="mt-1.5 text-[14px] font-extrabold text-[var(--adm-text)]">
                  {{ thread.brandName }}
                </div>
                <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span class="font-semibold text-[var(--adm-text-muted)]">{{ thread.customerName }}</span>
                  <span
                    class="rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase"
                    :class="getAdminStatusBadgeClass(thread.status)"
                  >
                    {{ ORDER_STATUS_LABELS[thread.status] }}
                  </span>
                </div>
                <p v-if="thread.lastMessage" class="mt-1.5 mb-0 truncate text-[12px] text-[var(--adm-text-muted)]">
                  {{ thread.lastMessage.senderRole === 'ADMIN' ? 'Admin: ' : '' }}{{ thread.lastMessage.text }}
                </p>
              </button>
            </li>
          </ul>
        </section>

        <div v-if="selectedOrder" class="min-w-0 space-y-4">
          <div class="admin-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5">
            <div>
              <div class="text-[10px] font-bold tracking-[1.3px] text-[var(--adm-text-muted)] uppercase">
                {{ selectedOrder.orderCode }} · {{ ORDER_STATUS_LABELS[selectedOrder.status] }}
              </div>
              <div class="mt-0.5 text-[16px] font-extrabold text-[var(--adm-text)]">
                {{ selectedOrder.brandName }}
                <span class="text-[12px] font-semibold text-[var(--adm-text-muted)]">
                  ({{ selectedOrder.customerName }} · {{ selectedOrder.customerWhatsapp }})
                </span>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <a
                v-if="selectedOrderWaUrl"
                :href="selectedOrderWaUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
              >
                <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                <span>WA</span>
              </a>
              <NuxtLink
                :to="`/admin/orders/${selectedOrder.id}`"
                class="group inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[11px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
              >
                <span>Detail Pesanan</span>
                <ArrowRight class="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" :stroke-width="2" aria-hidden="true" />
              </NuxtLink>
            </div>
          </div>

          <AdminOrderChatPanel
            :order="selectedOrder"
            :compact-header="true"
            :auto-mark-read-on-mount="false"
          />
        </div>
      </div>
    </template>

    <AdminPreInquiriesPanel v-else :inquiries="preTransactionInquiries" />
  </div>
</template>
