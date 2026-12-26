<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, watch } from 'vue'
import {
  ArrowRight,
  CalendarClock,
  MessageSquareMore,
  ReceiptText,
  Wallet,
} from '@lucide/vue'
import type { AdminAnalyticsSummary } from '~/data/admin-analytics'
import { formatIdr } from '~/data/catalog'

const props = defineProps<{
  periodAnalytics: AdminAnalyticsSummary
  globalAnalytics: AdminAnalyticsSummary
  pendingInquiriesCount: number
  totalInboxAttentionCount: number
}>()

const queueCount = computed(
  () => props.globalAnalytics.pendingInvoiceCount + props.globalAnalytics.needsScheduleCount,
)

const animated = reactive({
  confirmedRevenueIdr: props.periodAnalytics.confirmedRevenueIdr,
  outstandingReceivablesIdr: props.periodAnalytics.outstandingReceivablesIdr,
  queueCount: queueCount.value,
  inboxCount: props.totalInboxAttentionCount,
})

let rafId: number | null = null

function animateNumbers(targets: {
  confirmedRevenueIdr: number
  outstandingReceivablesIdr: number
  queueCount: number
  inboxCount: number
}) {
  if (!import.meta.client) {
    Object.assign(animated, targets)
    return
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Object.assign(animated, targets)
    return
  }
  if (rafId !== null) cancelAnimationFrame(rafId)

  const startValues = { ...animated }
  const startTime = performance.now()
  const duration = 420

  const step = (now: number) => {
    const progress = Math.min(1, (now - startTime) / duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    animated.confirmedRevenueIdr = Math.round(
      startValues.confirmedRevenueIdr + (targets.confirmedRevenueIdr - startValues.confirmedRevenueIdr) * eased,
    )
    animated.outstandingReceivablesIdr = Math.round(
      startValues.outstandingReceivablesIdr +
        (targets.outstandingReceivablesIdr - startValues.outstandingReceivablesIdr) * eased,
    )
    animated.queueCount = Math.round(startValues.queueCount + (targets.queueCount - startValues.queueCount) * eased)
    animated.inboxCount = Math.round(startValues.inboxCount + (targets.inboxCount - startValues.inboxCount) * eased)
    if (progress < 1) {
      rafId = requestAnimationFrame(step)
    } else {
      rafId = null
    }
  }
  rafId = requestAnimationFrame(step)
}

watch(
  () => ({
    confirmedRevenueIdr: props.periodAnalytics.confirmedRevenueIdr,
    outstandingReceivablesIdr: props.periodAnalytics.outstandingReceivablesIdr,
    queueCount: queueCount.value,
    inboxCount: props.totalInboxAttentionCount,
  }),
  (next) => animateNumbers(next),
)

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
})
</script>

<template>
  <section aria-label="Ringkasan KPI Operasional" class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
    <!-- 01 Confirmed Revenue -->
    <article
      class="admin-card admin-bento-enter flex min-w-0 flex-col justify-between rounded-2xl p-5 transition-colors hover:border-[var(--adm-border-strong)] xl:p-4"
      style="animation-delay: 20ms"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-text)]">
          <Wallet class="h-[18px] w-[18px]" :stroke-width="1.85" aria-hidden="true" />
        </span>
        <span class="shrink-0 whitespace-nowrap rounded-full bg-[var(--adm-accent-soft)] px-2.5 py-0.5 text-[10px] font-extrabold text-[var(--adm-accent-text)] tabular-nums">
          {{ periodAnalytics.collectionRatePercent }}% lunas
        </span>
      </div>
      <div class="mt-4">
        <div class="truncate text-[clamp(16px,1.25vw,19px)] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums" :title="formatIdr(periodAnalytics.confirmedRevenueIdr)">
          {{ formatIdr(animated.confirmedRevenueIdr) }}
        </div>
        <div class="mt-1 text-[12px] font-medium text-[var(--adm-text-muted)]">
          Omzet terkonfirmasi
        </div>
      </div>
    </article>

    <!-- 02 Active Receivables -->
    <article
      class="admin-card admin-bento-enter flex min-w-0 flex-col justify-between rounded-2xl p-5 transition-colors hover:border-[var(--adm-border-strong)] xl:p-4"
      style="animation-delay: 70ms"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-text)]">
          <ReceiptText class="h-[18px] w-[18px]" :stroke-width="1.85" aria-hidden="true" />
        </span>
        <span class="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
          {{ periodAnalytics.activeOrders }} aktif
        </span>
      </div>
      <div class="mt-4">
        <div class="truncate text-[clamp(16px,1.25vw,19px)] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums" :title="formatIdr(periodAnalytics.outstandingReceivablesIdr)">
          {{ formatIdr(animated.outstandingReceivablesIdr) }}
        </div>
        <div class="mt-1 text-[12px] font-medium text-[var(--adm-text-muted)]">
          Sisa piutang aktif
        </div>
      </div>
    </article>

    <!-- 03 Real-Time Operational Queue -->
    <article
      class="admin-card admin-bento-enter flex min-w-0 flex-col justify-between rounded-2xl p-5 transition-colors hover:border-[var(--adm-border-strong)] xl:p-4"
      style="animation-delay: 120ms"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-accent-text)]">
          <CalendarClock class="h-[18px] w-[18px]" :stroke-width="1.85" aria-hidden="true" />
        </span>
        <NuxtLink
          to="/admin/orders?tab=ACTION_NEEDED"
          class="inline-flex min-h-[28px] items-center gap-1 text-[11px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
        >
          <span>Antrean</span>
          <ArrowRight class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
        </NuxtLink>
      </div>
      <div class="mt-4">
        <div class="text-[clamp(18px,1.35vw,21px)] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">
          {{ animated.queueCount }}
        </div>
        <div class="mt-1 flex flex-wrap gap-x-2 text-[11px] font-semibold text-[var(--adm-text-muted)]">
          <span>{{ globalAnalytics.pendingInvoiceCount }} Invoice</span>
          <span>·</span>
          <span>{{ globalAnalytics.needsScheduleCount }} Jadwal</span>
        </div>
      </div>
    </article>

    <!-- 04 Real-Time Dual-Channel Inbox -->
    <article
      class="admin-card admin-bento-enter flex min-w-0 flex-col justify-between rounded-2xl p-5 transition-colors hover:border-[var(--adm-border-strong)] xl:p-4"
      style="animation-delay: 170ms"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-accent-text)]">
          <MessageSquareMore class="h-[18px] w-[18px]" :stroke-width="1.85" aria-hidden="true" />
        </span>
        <NuxtLink
          to="/admin/conversations"
          class="inline-flex min-h-[28px] items-center gap-1 text-[11px] font-bold text-[var(--adm-text-muted)] no-underline hover:text-[var(--adm-text)] hover:underline"
        >
          <span>Inbox</span>
          <ArrowRight class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
        </NuxtLink>
      </div>
      <div class="mt-4">
        <div
          class="text-[clamp(18px,1.35vw,21px)] font-black tracking-[-0.03em] tabular-nums"
          :class="totalInboxAttentionCount > 0 ? 'text-[var(--adm-accent-text)]' : 'text-[var(--adm-text)]'"
        >
          {{ animated.inboxCount }}
        </div>
        <div class="mt-1 truncate text-[11px] font-semibold text-[var(--adm-text-muted)]">
          {{ globalAnalytics.unreadCustomerMessagesCount }} Chat · {{ pendingInquiriesCount }} Katalog
        </div>
      </div>
    </article>
  </section>
</template>
