<script setup lang="ts">
import { computed } from 'vue'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  HelpCircle,
  MessageSquareMore,
} from '@lucide/vue'
import type { AdminAnalyticsSummary } from '~/data/admin-analytics'
import type { AdminActionQueueItem } from '~/data/admin-timeseries'
import { formatIdr } from '~/data/catalog'

const props = defineProps<{
  globalAnalytics: AdminAnalyticsSummary
  actionQueue: readonly AdminActionQueueItem[]
}>()

const executionProgressPercent = computed(() => {
  const active = props.globalAnalytics.activeOrders
  if (active <= 0) return 0
  const progressed =
    props.globalAnalytics.pipeline.scheduled + props.globalAnalytics.pipeline.published
  return Math.round((progressed / active) * 100)
})

const totalActiveValueIdr = computed(
  () => props.globalAnalytics.confirmedRevenueIdr + props.globalAnalytics.outstandingReceivablesIdr,
)

function actionIcon(kind: AdminActionQueueItem['kind']) {
  if (kind === 'INVOICE_DUE') return AlertTriangle
  if (kind === 'INVOICE_REVIEW') return FileCheck2
  if (kind === 'UNREAD_CHAT') return MessageSquareMore
  if (kind === 'PRE_INQUIRY') return HelpCircle
  return CalendarClock
}
</script>

<template>
  <aside class="min-w-0 space-y-4" aria-label="Status operasional dan daftar tindakan cepat">
    <!-- Hero Dark Status Card (Foundra Payroll-status inspired) -->
    <section
      class="admin-bento-enter rounded-2xl border border-[var(--adm-hero-border)] border-t-2 border-t-[#ed3541] bg-[var(--adm-hero-bg)] p-5 text-[var(--adm-hero-text)] shadow-sm"
      style="animation-delay: 140ms"
    >
      <div class="flex items-start justify-between gap-2">
        <div>
          <h2 class="m-0 text-[15px] font-extrabold tracking-[-0.02em] text-white">
            Status Eksekusi
          </h2>
          <p class="mt-0.5 mb-0 text-[12px] text-[var(--adm-hero-muted)]">
            {{ globalAnalytics.pipeline.scheduled + globalAnalytics.pipeline.published }} dari {{ globalAnalytics.activeOrders }} pesanan aktif terjadwal/tayang
          </p>
        </div>
        <span class="rounded-full bg-[#c81e2b] px-2.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
          {{ executionProgressPercent }}%
        </span>
      </div>

      <!-- Sleek Slim Progress Bar -->
      <div class="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
        <div
          class="h-full rounded-full bg-[#ed3541] transition-all duration-500 ease-out"
          :style="{ width: `${executionProgressPercent}%` }"
        />
      </div>

      <div class="mt-4 text-center">
        <div class="text-[11px] font-semibold text-[var(--adm-hero-muted)]">Total Nilai Kampanye Aktif</div>
        <div class="mt-0.5 text-[19px] font-black tracking-[-0.02em] text-white tabular-nums">
          {{ formatIdr(totalActiveValueIdr) }}
        </div>
        <div class="mt-1 text-[11px] text-[var(--adm-hero-muted)] tabular-nums">
          {{ globalAnalytics.pipeline.invoiceReview }} Review Invoice · {{ globalAnalytics.pipeline.readyForSchedule }} Siap Jadwal
        </div>
      </div>

      <NuxtLink
        to="/admin/orders"
        class="mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-white px-4 text-[12px] font-extrabold text-[#0b0b0b] no-underline transition-colors hover:bg-[#ed3541] hover:text-white"
      >
        <span>Lihat Semua Pesanan</span>
        <ArrowRight class="h-3.5 w-3.5" :stroke-width="2.2" aria-hidden="true" />
      </NuxtLink>
    </section>

    <!-- Interactive Action Queue (Foundra Your to-do list inspired) -->
    <section class="admin-card admin-bento-enter rounded-2xl p-5" style="animation-delay: 240ms">
      <header class="flex items-center justify-between gap-2">
        <h2 class="m-0 text-[15px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
          Perlu Tindakan Hari Ini
        </h2>
        <span class="text-[11px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
          {{ actionQueue.length }} item
        </span>
      </header>

      <div
        v-if="actionQueue.length === 0"
        class="mt-4 flex items-center gap-2.5 rounded-xl bg-[var(--adm-surface-muted)] p-3.5 text-[12px] font-semibold text-[var(--adm-text-muted)]"
      >
        <CheckCircle2 class="h-4 w-4 shrink-0 text-[var(--adm-success-text)]" :stroke-width="2" aria-hidden="true" />
        <span>Semua antrean Invoice, jadwal, dan pesan sudah tertangani.</span>
      </div>

      <ul v-else class="mt-3.5 mb-0 list-none space-y-2 p-0">
        <li v-for="item in actionQueue" :key="item.id">
          <NuxtLink
            :to="item.to"
            class="group flex items-center gap-3 rounded-xl p-2.5 no-underline transition-colors hover:bg-[var(--adm-surface-muted)]"
          >
            <span
              class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors"
              :class="
                item.urgency === 'HIGH'
                  ? 'bg-[#c81e2b] text-white'
                  : 'bg-[var(--adm-surface-muted)] text-[var(--adm-text)] group-hover:bg-[var(--adm-pill-active-bg)] group-hover:text-[var(--adm-pill-active-text)]'
              "
            >
              <component :is="actionIcon(item.kind)" class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
            </span>

            <div class="min-w-0 flex-1">
              <div class="line-clamp-2 text-[13px] leading-[1.35] font-bold text-[var(--adm-text)]">
                {{ item.title }}
              </div>
              <div class="mt-0.5 truncate text-[11px] text-[var(--adm-text-muted)]">
                {{ item.subtitle }}
              </div>
            </div>

            <ArrowRight
              class="h-3.5 w-3.5 shrink-0 text-[var(--adm-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--adm-accent-text)]"
              :stroke-width="2.1"
              aria-hidden="true"
            />
          </NuxtLink>
        </li>
      </ul>
    </section>
  </aside>
</template>

