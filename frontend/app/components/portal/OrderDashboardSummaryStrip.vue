<script setup lang="ts">
import { CalendarCheck2, ClipboardList, MessageSquareMore, Wallet } from '@lucide/vue'
import { formatIdr } from '~/data/catalog'
import type { DashboardOrderMetrics, OrderDashboardTab } from '~/data/order-dashboard'

defineProps<{
  metrics: DashboardOrderMetrics
  activeTab: OrderDashboardTab
  unreadOnly: boolean
}>()

const emit = defineEmits<{
  selectTab: [tab: OrderDashboardTab]
  toggleUnread: []
}>()
</script>

<template>
  <div
    class="mt-6 grid grid-cols-1 gap-3.5 min-[420px]:grid-cols-2 lg:grid-cols-4"
    role="region"
    aria-label="Ringkasan pesanan pelanggan"
  >
    <button
      type="button"
      class="portal-card flex min-h-[124px] min-w-0 cursor-pointer flex-col justify-between p-4 text-left transition-all hover:border-black/25 sm:p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
      :class="activeTab === 'ALL' && !unreadOnly ? 'ring-2 ring-[#0b0b0b]' : ''"
      :aria-pressed="activeTab === 'ALL' && !unreadOnly"
      @click="emit('selectTab', 'ALL')"
    >
      <div class="flex w-full items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#f4f3ef] text-[#0b0b0b]">
          <ClipboardList class="h-[18px] w-[18px]" :stroke-width="2" aria-hidden="true" />
        </span>
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="activeTab === 'ALL' && !unreadOnly ? 'bg-[#ed3541]' : 'bg-black/15'"
          aria-hidden="true"
        ></span>
      </div>
      <div class="mt-3 min-w-0">
        <div class="text-[12px] font-semibold text-[#525252]">Total Pesanan</div>
        <div class="mt-1 text-[clamp(22px,2.4vw,28px)] font-black leading-[1.1] tracking-[-0.03em] text-[#0b0b0b] tabular-nums">
          {{ metrics.totalOrders }}
        </div>
        <div class="mt-1 truncate text-[12px] text-[#525252]">
          {{ metrics.activeOrders }} kampanye aktif
        </div>
      </div>
    </button>

    <button
      type="button"
      class="portal-card flex min-h-[124px] min-w-0 cursor-pointer flex-col justify-between p-4 text-left transition-all hover:border-[#c81e2b]/40 sm:p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
      :class="activeTab === 'ACTION_PAYMENT' && !unreadOnly ? 'ring-2 ring-[#c81e2b]' : ''"
      :aria-pressed="activeTab === 'ACTION_PAYMENT' && !unreadOnly"
      @click="emit('selectTab', 'ACTION_PAYMENT')"
    >
      <div class="flex w-full items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#fef2f2] text-[#c81e2b]">
          <Wallet class="h-[18px] w-[18px]" :stroke-width="2" aria-hidden="true" />
        </span>
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="activeTab === 'ACTION_PAYMENT' && !unreadOnly ? 'bg-[#ed3541]' : 'bg-black/15'"
          aria-hidden="true"
        ></span>
      </div>
      <div class="mt-3 min-w-0">
        <div class="text-[12px] font-semibold text-[#525252]">Sisa Tagihan &amp; DP</div>
        <div
          class="mt-1 truncate text-[clamp(20px,2.2vw,26px)] font-black leading-[1.1] tracking-[-0.03em] tabular-nums"
          :class="metrics.outstandingPaymentIdr > 0 ? 'text-[#c81e2b]' : 'text-[#0b0b0b]'"
          :title="formatIdr(metrics.outstandingPaymentIdr)"
        >
          {{ formatIdr(metrics.outstandingPaymentIdr) }}
        </div>
        <div class="mt-1 truncate text-[12px] text-[#525252]">
          {{ metrics.actionPaymentCount }} perlu bayar / DP
        </div>
      </div>
    </button>

    <button
      type="button"
      class="portal-card flex min-h-[124px] min-w-0 cursor-pointer flex-col justify-between p-4 text-left transition-all hover:border-black/25 sm:p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
      :class="activeTab === 'BRIEF_AND_SCHEDULE' && !unreadOnly ? 'ring-2 ring-[#0b0b0b]' : ''"
      :aria-pressed="activeTab === 'BRIEF_AND_SCHEDULE' && !unreadOnly"
      @click="emit('selectTab', 'BRIEF_AND_SCHEDULE')"
    >
      <div class="flex w-full items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#ecfdf5] text-[#047857]">
          <CalendarCheck2 class="h-[18px] w-[18px]" :stroke-width="2" aria-hidden="true" />
        </span>
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="activeTab === 'BRIEF_AND_SCHEDULE' && !unreadOnly ? 'bg-[#ed3541]' : 'bg-black/15'"
          aria-hidden="true"
        ></span>
      </div>
      <div class="mt-3 min-w-0">
        <div class="text-[12px] font-semibold text-[#525252]">Brief &amp; Terjadwal</div>
        <div class="mt-1 text-[clamp(22px,2.4vw,28px)] font-black leading-[1.1] tracking-[-0.03em] text-[#0b0b0b] tabular-nums">
          {{ metrics.activeProcessCount }}
        </div>
        <div class="mt-1 truncate text-[12px] text-[#525252]">
          {{ metrics.completedCount }} selesai tayang
        </div>
      </div>
    </button>

    <button
      type="button"
      class="flex min-h-[124px] min-w-0 cursor-pointer flex-col justify-between rounded-2xl border p-4 text-left shadow-[0_1px_2px_rgba(11,11,11,0.04),0_4px_14px_rgba(11,11,11,0.03)] transition-all sm:p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
      :class="
        unreadOnly
          ? 'border-[#ed3541] bg-[#0b0b0b] text-white ring-2 ring-[#ed3541]'
          : 'border-black/[0.09] bg-white text-[#0b0b0b] hover:border-black/25'
      "
      :aria-pressed="unreadOnly"
      @click="emit('toggleUnread')"
    >
      <div class="flex w-full items-center justify-between gap-2">
        <span
          class="inline-flex h-9 w-9 items-center justify-center rounded-xl"
          :class="unreadOnly ? 'bg-white/12 text-[#ff6b74]' : 'bg-[#fef3c7] text-[#92400e]'"
        >
          <MessageSquareMore class="h-[18px] w-[18px]" :stroke-width="2" aria-hidden="true" />
        </span>
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="unreadOnly ? 'bg-[#ed3541]' : 'bg-black/15'"
          aria-hidden="true"
        ></span>
      </div>
      <div class="mt-3 min-w-0">
        <div class="text-[12px] font-semibold" :class="unreadOnly ? 'text-[#d4d4dc]' : 'text-[#525252]'">
          Pesan Admin Baru
        </div>
        <div
          class="mt-1 text-[clamp(22px,2.4vw,28px)] font-black leading-[1.1] tracking-[-0.03em] tabular-nums"
          :class="unreadOnly ? 'text-white' : metrics.unreadAdminMessages > 0 ? 'text-[#c81e2b]' : 'text-[#0b0b0b]'"
        >
          {{ metrics.unreadAdminMessages }}
        </div>
        <div class="mt-1 truncate text-[12px]" :class="unreadOnly ? 'text-[#b8b8c0]' : 'text-[#525252]'">
          {{ unreadOnly ? 'Filter pesan baru aktif' : 'Saring pesan belum dibaca' }}
        </div>
      </div>
    </button>
  </div>
</template>
