<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  List,
  RotateCcw,
  Search,
} from '@lucide/vue'
import AdminScheduleActionModal, { type ScheduleModalMode } from '~/components/admin/AdminScheduleActionModal.vue'
import AdminScheduleCalendar from '~/components/admin/AdminScheduleCalendar.vue'
import AdminScheduleTimeline from '~/components/admin/AdminScheduleTimeline.vue'
import { useAdminPortal } from '~/composables/useAdminPortal'
import { useCatalogData } from '~/composables/useCatalogData'
import {
  buildAdminScheduleEntries,
  computeScheduleKpis,
  filterAdminScheduleEntries,
  groupScheduleEntriesByDate,
  type AdminScheduleEntry,
  type AdminScheduleEntryStatus,
} from '~/data/admin-schedules'
import type { ServiceType } from '~/data/catalog'

definePageMeta({
  layout: 'admin',
  middleware: 'admin-auth',
})

useSeoMeta({
  title: 'Agenda Jadwal WITA · Admin Hallopedia',
  robots: 'noindex, nofollow',
})

const { allOrders, hydrateAdminOrders } = useAdminPortal()
const { accounts } = useCatalogData()

const viewMode = ref<'TIMELINE' | 'CALENDAR'>('TIMELINE')
const serviceFilter = ref<'ALL' | ServiceType>('ALL')
const statusFilter = ref<'ALL' | AdminScheduleEntryStatus>('ALL')
const accountFilter = ref<string>('ALL')
const searchQuery = ref('')
const feedbackMessage = ref('')

const modalState = ref<{ entry: AdminScheduleEntry | null; mode: ScheduleModalMode }>({
  entry: null,
  mode: 'SCHEDULE',
})

onMounted(() => {
  hydrateAdminOrders(true)
})

const allEntries = computed(() => buildAdminScheduleEntries(allOrders.value))
const filterAccountHandles = computed(() =>
  Array.from(
    new Set([
      ...accounts.value.map((a) => a.handle),
      ...allEntries.value.flatMap((e) => e.accountHandles),
    ]),
  ),
)
const kpis = computed(() => computeScheduleKpis(allEntries.value))
const filteredEntries = computed(() =>
  filterAdminScheduleEntries(allEntries.value, {
    serviceType: serviceFilter.value,
    status: statusFilter.value,
    accountHandle: accountFilter.value,
    query: searchQuery.value,
  }),
)
const timelineGroups = computed(() => groupScheduleEntriesByDate(filteredEntries.value))
const hasActiveFilters = computed(
  () =>
    serviceFilter.value !== 'ALL' ||
    statusFilter.value !== 'ALL' ||
    accountFilter.value !== 'ALL' ||
    searchQuery.value.trim().length > 0,
)

function resetFilters() {
  serviceFilter.value = 'ALL'
  statusFilter.value = 'ALL'
  accountFilter.value = 'ALL'
  searchQuery.value = ''
}

function openModal(entry: AdminScheduleEntry, mode: ScheduleModalMode) {
  feedbackMessage.value = ''
  modalState.value = { entry, mode }
}

function handleViewTabKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const nextMode = viewMode.value === 'TIMELINE' ? 'CALENDAR' : 'TIMELINE'
  viewMode.value = nextMode
  nextTick(() => document.getElementById(`schedule-tab-${nextMode}`)?.focus())
}

function handleModalCompleted(message: string) {
  modalState.value = { entry: null, mode: 'SCHEDULE' }
  feedbackMessage.value = message
}
</script>

<template>
  <div class="space-y-5">
    <section class="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--adm-border)] pb-4">
      <div>
        <h1 class="m-0 text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-0.035em] text-[var(--adm-text)]">
          Agenda Jadwal <span class="text-[var(--adm-accent-text)]">WITA.</span>
        </h1>
        <p class="mt-1 mb-0 text-[13px] text-[var(--adm-text-muted)]">
          Koordinasi jadwal Kunjungan Produksi (Visit) dan slot tayang Publikasi Langsung lintas {{ accounts.length }} akun jaringan Hallopedia.
        </p>

        <div
          class="mt-4 flex items-center gap-5"
          role="tablist"
          aria-label="Mode tampilan agenda jadwal"
          @keydown="handleViewTabKeydown"
        >
          <button
            id="schedule-tab-TIMELINE"
            type="button"
            role="tab"
            :aria-selected="viewMode === 'TIMELINE'"
            aria-controls="schedule-panel-TIMELINE"
            :tabindex="viewMode === 'TIMELINE' ? 0 : -1"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent pb-2 text-[12px] font-bold transition-colors"
            :class="viewMode === 'TIMELINE' ? 'border-[#c81e2b] text-[var(--adm-text)]' : 'border-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="viewMode = 'TIMELINE'"
          >
            <List class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Linimasa Agenda</span>
          </button>
          <button
            id="schedule-tab-CALENDAR"
            type="button"
            role="tab"
            :aria-selected="viewMode === 'CALENDAR'"
            aria-controls="schedule-panel-CALENDAR"
            :tabindex="viewMode === 'CALENDAR' ? 0 : -1"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent pb-2 text-[12px] font-bold transition-colors"
            :class="viewMode === 'CALENDAR' ? 'border-[#c81e2b] text-[var(--adm-text)]' : 'border-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="viewMode = 'CALENDAR'"
          >
            <CalendarDays class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Kalender Bulan WITA</span>
          </button>
        </div>
      </div>

      <NuxtLink
        to="/admin/orders"
        class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] no-underline hover:bg-[var(--adm-surface-muted)] max-lg:min-h-[44px]"
      >
        <span>Antrean Pesanan</span>
        <ArrowRight class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
      </NuxtLink>
    </section>

    <section aria-label="Ringkasan jadwal WITA" class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-text)]">
            <CalendarClock class="h-[18px] w-[18px]" :stroke-width="1.9" aria-hidden="true" />
          </span>
          <span class="shrink-0 whitespace-nowrap rounded-full bg-[var(--adm-surface-muted)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--adm-text-muted)]">WITA</span>
        </div>
        <div class="mt-3.5 text-[24px] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">{{ kpis.todayCount }}</div>
        <div class="mt-0.5 text-[12px] font-medium text-[var(--adm-text-muted)]">Jadwal Hari Ini</div>
      </article>

      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4" style="animation-delay: 45ms">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-text)]">
            <CalendarDays class="h-[18px] w-[18px]" :stroke-width="1.9" aria-hidden="true" />
          </span>
          <span class="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[var(--adm-text-muted)]">7 hari</span>
        </div>
        <div class="mt-3.5 text-[24px] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">{{ kpis.next7DaysCount }}</div>
        <div class="mt-0.5 text-[12px] font-medium text-[var(--adm-text-muted)]">Agenda Minggu Ini</div>
      </article>

      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4" style="animation-delay: 90ms">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-accent-text)]">
            <CalendarCheck2 class="h-[18px] w-[18px]" :stroke-width="1.9" aria-hidden="true" />
          </span>
          <button
            v-if="kpis.unscheduledCount > 0"
            type="button"
            class="shrink-0 cursor-pointer whitespace-nowrap rounded-full border-0 bg-[var(--adm-accent-soft)] px-2.5 py-0.5 text-[10px] font-extrabold text-[var(--adm-accent-text)] hover:bg-[#c81e2b] hover:text-white"
            @click="statusFilter = 'NEEDS_CONFIRMATION'; viewMode = 'TIMELINE'"
          >
            Filter
          </button>
        </div>
        <div class="mt-3.5 text-[24px] font-black tracking-[-0.03em] tabular-nums" :class="kpis.unscheduledCount > 0 ? 'text-[var(--adm-accent-text)]' : 'text-[var(--adm-text)]'">
          {{ kpis.unscheduledCount }}
        </div>
        <div class="mt-0.5 text-[12px] font-medium text-[var(--adm-text-muted)]">Perlu Kunci Jadwal</div>
      </article>

      <article class="admin-card admin-bento-enter rounded-2xl p-5 xl:p-4" style="animation-delay: 135ms">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-success-text)]">
            <CheckCircle2 class="h-[18px] w-[18px]" :stroke-width="1.9" aria-hidden="true" />
          </span>
          <span class="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[var(--adm-text-muted)]">Bukti IG</span>
        </div>
        <div class="mt-3.5 text-[24px] font-black tracking-[-0.03em] text-[var(--adm-text)] tabular-nums">{{ kpis.publishedCount }}</div>
        <div class="mt-0.5 text-[12px] font-medium text-[var(--adm-text-muted)]">Sudah Tayang</div>
      </article>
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
      v-if="kpis.conflictCount > 0"
      role="alert"
      class="adm-badge-amber flex flex-wrap items-center gap-2 rounded-xl border border-l-4 border-l-amber-600 px-4 py-3 text-[13px] font-semibold"
    >
      <AlertTriangle class="h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
      <span>Terdeteksi <strong>{{ kpis.conflictCount }} jadwal bertabrakan</strong> pada jam WITA yang sama. Gunakan tombol Ubah Jadwal untuk menggeser slot.</span>
    </div>

    <section class="admin-card rounded-2xl p-4 sm:p-5">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_180px_185px_190px_auto]">
        <div class="relative sm:col-span-2 lg:col-span-1">
          <label for="admin-schedule-search" class="sr-only">Cari brand, kode nota, lokasi, atau @akun</label>
          <Search class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--adm-text-muted)]" :stroke-width="1.9" aria-hidden="true" />
          <input
            id="admin-schedule-search"
            v-model="searchQuery"
            type="search"
            placeholder="Cari brand, kode HLP-..., lokasi Visit, atau @akun..."
            class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] pr-3.5 pl-10 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>

        <div>
          <label for="admin-schedule-service" class="sr-only">Filter jenis layanan</label>
          <select id="admin-schedule-service" v-model="serviceFilter" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
            <option value="ALL">Semua Layanan</option>
            <option value="VISIT_PRODUCTION">Kunjungan Visit</option>
            <option value="DIRECT_POST">Publikasi Langsung</option>
          </select>
        </div>

        <div>
          <label for="admin-schedule-status" class="sr-only">Filter status jadwal</label>
          <select id="admin-schedule-status" v-model="statusFilter" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
            <option value="ALL">Semua Status</option>
            <option value="NEEDS_CONFIRMATION">Perlu Kunci Jadwal</option>
            <option value="CONFIRMED">Terkonfirmasi WITA</option>
            <option value="PUBLISHED">Sudah Tayang</option>
          </select>
        </div>

        <div>
          <label for="admin-schedule-account" class="sr-only">Filter akun media</label>
          <select id="admin-schedule-account" v-model="accountFilter" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
            <option value="ALL">Semua Akun Media</option>
            <option v-for="handle in filterAccountHandles" :key="handle" :value="handle">{{ handle }}</option>
          </select>
        </div>

        <button
          v-if="hasActiveFilters"
          type="button"
          class="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[11px] font-bold text-[var(--adm-accent-text)] transition-colors hover:border-[#c81e2b] hover:bg-[#c81e2b] hover:text-white"
          @click="resetFilters"
        >
          <RotateCcw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>
    </section>

    <div
      v-if="viewMode === 'CALENDAR'"
      id="schedule-panel-CALENDAR"
      role="tabpanel"
      aria-labelledby="schedule-tab-CALENDAR"
    >
      <AdminScheduleCalendar
        :entries="filteredEntries"
        @open-schedule-modal="openModal($event, 'SCHEDULE')"
        @open-publish-modal="openModal($event, 'PUBLISH')"
      />
    </div>

    <div
      v-else
      id="schedule-panel-TIMELINE"
      role="tabpanel"
      aria-labelledby="schedule-tab-TIMELINE"
    >
      <AdminScheduleTimeline
        :dated-groups="timelineGroups.datedGroups"
        :undated-entries="timelineGroups.undatedEntries"
        :has-active-filters="hasActiveFilters"
        @open-schedule-modal="openModal($event, 'SCHEDULE')"
        @open-publish-modal="openModal($event, 'PUBLISH')"
        @reset-filters="resetFilters"
      />
    </div>

    <AdminScheduleActionModal
      :entry="modalState.entry"
      :mode="modalState.mode"
      @close="modalState = { entry: null, mode: 'SCHEDULE' }"
      @completed="handleModalCompleted"
    />
  </div>
</template>
