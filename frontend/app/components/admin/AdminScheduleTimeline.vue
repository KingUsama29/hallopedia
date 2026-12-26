<script setup lang="ts">
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  ExternalLink,
  Link2,
  MapPin,
  MessageSquareMore,
  Video,
} from '@lucide/vue'
import type { AdminScheduleDayGroup, AdminScheduleEntry, AdminScheduleEntryStatus } from '~/data/admin-schedules'
import { CONTENT_FORMAT_LABELS, formatIdr, sanitizeInstagramPermalink } from '~/data/catalog'
import { sanitizeGoogleDriveOrHttpsUrl } from '~/data/orders'

defineProps<{
  datedGroups: readonly AdminScheduleDayGroup[]
  undatedEntries: readonly AdminScheduleEntry[]
  hasActiveFilters: boolean
}>()

const emit = defineEmits<{
  openScheduleModal: [entry: AdminScheduleEntry]
  openPublishModal: [entry: AdminScheduleEntry]
  resetFilters: []
}>()

const safeMapsUrl = (raw: string | null) => (raw ? sanitizeGoogleDriveOrHttpsUrl(raw) : null)
const safeIgUrl = (raw: string | null) => (raw ? sanitizeInstagramPermalink(raw) : null)

function entryStatusBadge(status: AdminScheduleEntryStatus): string {
  if (status === 'PUBLISHED') return 'adm-badge-emerald'
  if (status === 'CONFIRMED') return 'adm-badge-dark'
  return 'adm-badge-crimson'
}

function entryStatusLabel(status: AdminScheduleEntryStatus): string {
  if (status === 'PUBLISHED') return 'SUDAH TAYANG'
  if (status === 'CONFIRMED') return 'TERKONFIRMASI WITA'
  return 'PERLU KUNCI JADWAL'
}
</script>

<template>
  <section
    v-if="datedGroups.length === 0 && undatedEntries.length === 0"
    class="admin-card rounded-2xl p-8 text-center"
  >
    <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Belum Ada Agenda Jadwal pada Filter Ini</h2>
    <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
      Hanya pesanan yang sudah terkonfirmasi pembayaran atau Invoice disetujui yang masuk ke agenda operasional WITA.
    </p>
    <div class="mt-4 flex flex-wrap justify-center gap-2.5">
      <button
        v-if="hasActiveFilters"
        type="button"
        class="min-h-[44px] cursor-pointer rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-bold text-[var(--adm-pill-active-text)] hover:bg-[#c81e2b] hover:text-white"
        @click="emit('resetFilters')"
      >
        Tampilkan Semua Jadwal
      </button>
      <NuxtLink
        to="/admin/orders"
        class="inline-flex min-h-[44px] items-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)]"
      >
        Buka Manajemen Pesanan →
      </NuxtLink>
    </div>
  </section>

  <div v-else class="space-y-5">
    <section
      v-for="group in [
        ...(undatedEntries.length > 0 ? [{ dateIso: 'undated', headingLabel: 'Belum Memiliki Tanggal Target WITA', isToday: false, isTomorrow: false, entries: undatedEntries }] : []),
        ...datedGroups,
      ]"
      :key="group.dateIso"
      class="space-y-3"
    >
      <header class="flex items-center justify-between gap-2 px-1">
        <div class="flex items-center gap-2">
          <span class="h-2.5 w-2.5 rounded-full" :class="group.isToday ? 'bg-[#ed3541]' : 'bg-[var(--adm-text-muted)]'" aria-hidden="true" />
          <h2 class="m-0 text-[14px] font-extrabold tracking-[-0.01em] text-[var(--adm-text)]">
            {{ group.headingLabel }}
          </h2>
        </div>
        <span class="rounded-full bg-[var(--adm-surface-muted)] px-2.5 py-0.5 text-[10px] font-extrabold text-[var(--adm-text-muted)] tabular-nums">
          {{ group.entries.length }} agenda
        </span>
      </header>

      <ul class="m-0 list-none space-y-3 p-0">
        <li
          v-for="item in group.entries"
          :key="item.id"
          class="admin-card rounded-2xl p-4 transition-colors hover:border-[var(--adm-border-strong)] sm:p-5"
        >
          <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div class="min-w-0 flex-1 space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
                  {{ item.timeWita ? `${item.timeWita} WITA` : 'Jam Fleksibel' }}
                </span>
                <span class="rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase" :class="entryStatusBadge(item.status)">
                  {{ entryStatusLabel(item.status) }}
                </span>
                <span class="inline-flex items-center gap-1 rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--adm-text)]">
                  <Video v-if="item.serviceType === 'VISIT_PRODUCTION'" class="h-3 w-3 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
                  <span>{{ item.serviceType === 'VISIT_PRODUCTION' ? 'Kunjungan Visit' : item.contentFormats.map((f) => CONTENT_FORMAT_LABELS[f]).join(' + ') }}</span>
                </span>
              </div>

              <div class="flex flex-wrap items-baseline gap-2">
                <h3 class="m-0 text-[17px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
                  {{ item.brandName }}
                </h3>
                <span class="text-[12px] font-semibold text-[var(--adm-text-muted)]">
                  {{ item.orderCode }} · PIC {{ item.customerName }}
                </span>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <span
                  v-for="handle in item.accountHandles"
                  :key="`${item.id}-${handle}`"
                  class="rounded-lg border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--adm-text)]"
                >
                  {{ handle }}
                </span>
              </div>

              <div v-if="item.meetingLocation" class="flex flex-wrap items-start gap-x-2.5 gap-y-1 text-[12px] text-[var(--adm-text-muted)]">
                <span class="flex min-w-0 items-start gap-1.5">
                  <MapPin class="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
                  <span class="font-semibold text-[var(--adm-text)]">{{ item.meetingLocation }}</span>
                </span>
                <a
                  v-if="safeMapsUrl(item.meetingMapsUrl)"
                  :href="safeMapsUrl(item.meetingMapsUrl)!"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
                >
                  <span>Buka Maps</span>
                  <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
                </a>
              </div>

              <div v-if="item.conflicts.length > 0" class="adm-badge-amber inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-bold">
                <AlertTriangle class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
                <span>{{ item.conflicts[0]?.label }}</span>
              </div>

              <div v-if="item.hasUnsettledDp" class="text-[11px] font-semibold text-[var(--adm-accent-text)]">
                Perhatian DP 50%: Sisa {{ formatIdr(item.remainingIdr) }} belum dilunasi pelanggan.
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 border-t border-[var(--adm-border)] pt-3 lg:shrink-0 lg:border-t-0 lg:pt-0">
              <button
                v-if="item.status !== 'PUBLISHED'"
                type="button"
                class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
                @click="emit('openScheduleModal', item)"
              >
                <CalendarCheck2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                <span>{{ item.status === 'CONFIRMED' ? 'Ubah Jadwal' : 'Kunci Jadwal' }}</span>
              </button>
              <button
                v-if="item.status !== 'PUBLISHED'"
                type="button"
                class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[#c81e2b] px-3.5 text-[11px] font-extrabold text-white transition-colors hover:bg-[#ed3541] max-lg:min-h-[44px]"
                @click="emit('openPublishModal', item)"
              >
                <Link2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                <span>Tandai Tayang</span>
              </button>
              <a
                v-else-if="safeIgUrl(item.publishedPermalink)"
                :href="safeIgUrl(item.publishedPermalink)!"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-success-border)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-success-text)] no-underline hover:bg-emerald-700 hover:text-white max-lg:min-h-[44px]"
              >
                <span>Bukti IG</span>
                <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
              </a>
              <NuxtLink
                :to="`/admin/conversations?orderId=${encodeURIComponent(item.orderId)}`"
                :aria-label="`Buka Live Chat pesanan ${item.orderCode}`"
                class="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] no-underline hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:h-11 max-lg:w-11"
              >
                <MessageSquareMore class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              </NuxtLink>
              <NuxtLink
                :to="`/admin/orders/${item.orderId}`"
                class="inline-flex min-h-[40px] items-center gap-1 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)] max-lg:min-h-[44px]"
              >
                <span>Kelola</span>
                <ArrowRight class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              </NuxtLink>
            </div>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

