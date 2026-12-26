<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  MapPin,
} from '@lucide/vue'
import { buildWitaMonthCalendar, type AdminScheduleEntry } from '~/data/admin-schedules'
import { getWitaIsoDate } from '~/data/admin-timeseries'
import { sanitizeInstagramPermalink } from '~/data/catalog'
import { formatIndonesianFullDateTime } from '~/data/orders'

const props = defineProps<{
  entries: readonly AdminScheduleEntry[]
}>()

const emit = defineEmits<{
  openScheduleModal: [entry: AdminScheduleEntry]
  openPublishModal: [entry: AdminScheduleEntry]
}>()

const todayWita = getWitaIsoDate(Date.now())
const safeIgUrl = (raw: string | null) => (raw ? sanitizeInstagramPermalink(raw) : null)
const [initYear, initMonth] = todayWita.split('-').map(Number)
const viewYear = ref(initYear || 2026)
const viewMonth = ref((initMonth || 1) - 1)
const selectedDateIso = ref(todayWita)

const WEEKDAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const

const monthHeading = computed(() =>
  new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(viewYear.value, viewMonth.value, 1, 12, 0, 0))),
)

const cells = computed(() =>
  buildWitaMonthCalendar(viewYear.value, viewMonth.value, props.entries),
)

const selectedDateEntries = computed(() =>
  props.entries.filter((item) => item.dateIso === selectedDateIso.value),
)

const selectedDateLabel = computed(
  () => formatIndonesianFullDateTime(selectedDateIso.value) ?? selectedDateIso.value,
)

watch(
  () => props.entries,
  (list) => {
    if (list.some((item) => item.dateIso === selectedDateIso.value)) return
    const firstDated = list.find((item) => Boolean(item.dateIso))
    if (firstDated?.dateIso) {
      selectedDateIso.value = firstDated.dateIso
      const [y, m] = firstDated.dateIso.split('-').map(Number)
      if (y && m) {
        viewYear.value = y
        viewMonth.value = m - 1
      }
    }
  },
  { immediate: true },
)

function shiftMonth(delta: number) {
  const next = new Date(Date.UTC(viewYear.value, viewMonth.value + delta, 1, 12, 0, 0))
  viewYear.value = next.getUTCFullYear()
  viewMonth.value = next.getUTCMonth()
}

function jumpToToday() {
  const [y, m] = todayWita.split('-').map(Number)
  if (y && m) {
    viewYear.value = y
    viewMonth.value = m - 1
  }
  selectedDateIso.value = todayWita
}
</script>

<template>
  <div class="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.25fr)_360px] xl:items-start">
    <!-- Monthly Calendar Grid -->
    <section class="admin-card min-w-0 rounded-2xl p-4 sm:p-5">
      <header class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--adm-border)] pb-3.5">
        <h2 class="m-0 text-[17px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)] capitalize">
          {{ monthHeading }}
        </h2>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            class="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:h-11 max-lg:w-11"
            @click="shiftMonth(-1)"
          >
            <ChevronLeft class="h-4 w-4" :stroke-width="2.1" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="min-h-[36px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)] max-lg:min-h-[44px]"
            @click="jumpToToday"
          >
            Hari Ini
          </button>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            class="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:h-11 max-lg:w-11"
            @click="shiftMonth(1)"
          >
            <ChevronRight class="h-4 w-4" :stroke-width="2.1" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-[var(--adm-text-muted)]">
        <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-[#ed3541]" aria-hidden="true" />Visit</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-[var(--adm-text)]" aria-hidden="true" />Direct Post</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />Tayang</span>
        <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />Bentrok</span>
      </div>

      <div class="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] font-bold tracking-[1px] text-[var(--adm-text-muted)] uppercase">
        <div v-for="day in WEEKDAY_HEADERS" :key="day" class="py-1.5">{{ day }}</div>
      </div>

      <div class="grid grid-cols-7 gap-1.5" role="group" :aria-label="`Kalender jadwal WITA ${monthHeading}`">
        <button
          v-for="cell in cells"
          :key="cell.dateIso"
          type="button"
          :aria-pressed="selectedDateIso === cell.dateIso"
          :aria-label="`${cell.dateIso}: ${cell.totalCount} jadwal${cell.conflictCount > 0 ? ', ada bentrok' : ''}`"
          class="flex min-h-[58px] cursor-pointer flex-col items-start justify-between rounded-xl border p-2 text-left transition-colors sm:min-h-[70px]"
          :class="[
            selectedDateIso === cell.dateIso
              ? 'border-[#ed3541] bg-[var(--adm-accent-soft)]'
              : cell.isToday
                ? 'border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)]'
                : 'border-[var(--adm-border)] bg-[var(--adm-surface)] hover:border-[var(--adm-border-strong)]',
            !cell.inCurrentMonth ? 'opacity-45' : '',
          ]"
          @click="selectedDateIso = cell.dateIso"
        >
          <span
            class="inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold tabular-nums"
            :class="cell.isToday ? 'bg-[#c81e2b] text-white' : 'text-[var(--adm-text)]'"
          >
            {{ cell.dayNumber }}
          </span>

          <div v-if="cell.totalCount > 0" class="flex flex-wrap items-center gap-1">
            <span v-if="cell.visitCount > 0" class="h-2 w-2 rounded-full bg-[#ed3541]" aria-hidden="true" />
            <span v-if="cell.directCount > 0" class="h-2 w-2 rounded-full bg-[var(--adm-text)]" aria-hidden="true" />
            <span v-if="cell.publishedCount > 0" class="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span v-if="cell.conflictCount > 0" class="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
            <span class="text-[10px] font-bold text-[var(--adm-text-muted)] tabular-nums">{{ cell.totalCount }}</span>
          </div>
        </button>
      </div>
    </section>

    <!-- Selected Day Detail Rail -->
    <aside class="admin-card min-w-0 rounded-2xl p-5" aria-label="Detail agenda tanggal terpilih">
      <header class="border-b border-[var(--adm-border)] pb-3">
        <div class="text-[10px] font-bold tracking-[1.3px] text-[var(--adm-accent-text)] uppercase">
          AGENDA TANGGAL TERPILIH
        </div>
        <h3 class="mt-1 mb-0 text-[15px] font-extrabold text-[var(--adm-text)]">
          {{ selectedDateLabel }}
        </h3>
      </header>

      <p
        v-if="selectedDateEntries.length === 0"
        class="mt-4 mb-0 rounded-xl border border-dashed border-[var(--adm-border-strong)] p-4 text-[12px] text-[var(--adm-text-muted)]"
      >
        Tidak ada jadwal tayang maupun kunjungan Visit pada tanggal ini.
      </p>

      <ul v-else class="mt-4 mb-0 list-none space-y-3 p-0">
        <li
          v-for="item in selectedDateEntries"
          :key="item.id"
          class="rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-3.5"
        >
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
              {{ item.timeWita ? `${item.timeWita} WITA` : 'Jam fleksibel' }}
            </span>
            <span
              class="rounded-md border px-2 py-0.5 text-[9px] font-extrabold uppercase"
              :class="item.status === 'PUBLISHED' ? 'adm-badge-emerald' : item.status === 'CONFIRMED' ? 'adm-badge-dark' : 'adm-badge-crimson'"
            >
              {{ item.status === 'PUBLISHED' ? 'Sudah Tayang' : item.status === 'CONFIRMED' ? 'Terkonfirmasi' : 'Perlu Kunci' }}
            </span>
          </div>

          <div class="mt-2 text-[14px] font-extrabold text-[var(--adm-text)]">{{ item.brandName }}</div>
          <div class="mt-0.5 text-[11px] text-[var(--adm-text-muted)]">
            {{ item.orderCode }} · {{ item.serviceType === 'VISIT_PRODUCTION' ? 'Visit Produksi' : 'Publikasi Langsung' }}
          </div>

          <div v-if="item.meetingLocation" class="mt-1.5 flex items-start gap-1.5 text-[11px] text-[var(--adm-text)]">
            <MapPin class="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
            <span>{{ item.meetingLocation }}</span>
          </div>

          <div v-if="item.conflicts.length > 0" class="adm-badge-amber mt-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold">
            <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
            <span>{{ item.conflicts[0]?.label }}</span>
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--adm-border)] pt-2.5">
            <button
              v-if="item.status !== 'PUBLISHED'"
              type="button"
              class="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
              @click="emit('openScheduleModal', item)"
            >
              <CalendarCheck2 class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
              <span>{{ item.status === 'CONFIRMED' ? 'Ubah Jam' : 'Kunci WITA' }}</span>
            </button>
            <button
              v-if="item.status !== 'PUBLISHED'"
              type="button"
              class="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border-0 bg-[#c81e2b] px-3 text-[10px] font-extrabold text-white hover:bg-[#ed3541] max-lg:min-h-[44px]"
              @click="emit('openPublishModal', item)"
            >
              <Link2 class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
              <span>Tandai Tayang</span>
            </button>
            <a
              v-if="safeIgUrl(item.publishedPermalink)"
              :href="safeIgUrl(item.publishedPermalink)!"
              target="_blank"
              rel="noopener noreferrer"
              class="adm-badge-emerald inline-flex min-h-[34px] items-center gap-1 rounded-full border px-3 text-[10px] font-extrabold no-underline hover:opacity-85 max-lg:min-h-[44px]"
            >
              <span>Bukti IG</span>
              <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
            </a>
            <NuxtLink
              :to="`/admin/orders/${item.orderId}`"
              class="ml-auto inline-flex min-h-[34px] items-center gap-1 text-[11px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
            >
              <span>Detail</span>
              <ArrowRight class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
            </NuxtLink>
          </div>
        </li>
      </ul>
    </aside>
  </div>
</template>

