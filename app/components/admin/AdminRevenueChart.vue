<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import {
  ADMIN_CHART_WINDOWS,
  buildAdminRevenueSeries,
  buildSmoothAreaPath,
  buildSmoothSplinePath,
  type AdminChartSeriesMode,
  type AdminChartWindow,
} from '~/data/admin-timeseries'
import { formatIdr } from '~/data/catalog'
import type { OrderRecord } from '~/data/orders'

const props = defineProps<{
  orders: readonly OrderRecord[]
  selectedWindow: AdminChartWindow
}>()

const emit = defineEmits<{
  'update:selectedWindow': [value: AdminChartWindow]
}>()

const gradientId = `adm-spline-grad-${useId()}`
const seriesMode = ref<AdminChartSeriesMode>('COMPARE')
const hoveredIndex = ref<number | null>(null)

const SVG_W = 560
const SVG_H = 198
const PAD_L = 54
const PAD_R = 24
const PAD_T = 18
const PAD_B = 30
const PLOT_W = SVG_W - PAD_L - PAD_R
const PLOT_H = SVG_H - PAD_T - PAD_B
const BASE_Y = PAD_T + PLOT_H

const series = computed(() => buildAdminRevenueSeries(props.orders, props.selectedWindow))

/**
 * Compute a clean multiple of 4 nice-step intervals so Y ticks land on crisp round IDR labels
 * (e.g. Rp0, Rp1jt, Rp2jt, Rp3jt, Rp4jt or Rp0, Rp100rb, Rp200rb, Rp300rb, Rp400rb).
 */
const maxAxisValue = computed(() => {
  const highest = Math.max(
    ...series.value.map((p) =>
      seriesMode.value === 'COMPARE' ? Math.max(p.grossIdr, p.confirmedIdr) : p.confirmedIdr,
    ),
    0,
  )
  if (highest <= 0) return 1_000_000
  const rawStep = (highest * 1.12) / 4
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const norm = rawStep / magnitude
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return niceNorm * magnitude * 4
})

const yTicks = computed(() => {
  const max = maxAxisValue.value
  return [1, 0.75, 0.5, 0.25, 0].map((ratio) => {
    const val = Math.round(max * ratio)
    return {
      y: PAD_T + PLOT_H * (1 - ratio),
      label: formatCompactIdr(val),
    }
  })
})

function formatCompactIdr(val: number): string {
  if (val <= 0) return 'Rp0'
  if (val >= 1_000_000) {
    const jt = val / 1_000_000
    return `Rp${Number.isInteger(jt) ? jt : Number(jt.toFixed(1))}jt`
  }
  return `Rp${Math.round(val / 1000)}rb`
}

const confirmedCoords = computed(() => {
  const pts = series.value
  const denom = Math.max(1, pts.length - 1)
  return pts.map((p, idx) => ({
    x: PAD_L + (idx / denom) * PLOT_W,
    y: BASE_Y - (p.confirmedIdr / maxAxisValue.value) * PLOT_H,
  }))
})

const grossCoords = computed(() => {
  const pts = series.value
  const denom = Math.max(1, pts.length - 1)
  return pts.map((p, idx) => ({
    x: PAD_L + (idx / denom) * PLOT_W,
    y: BASE_Y - (p.grossIdr / maxAxisValue.value) * PLOT_H,
  }))
})

const confirmedPath = computed(() => buildSmoothSplinePath(confirmedCoords.value, PAD_T, BASE_Y))
const confirmedArea = computed(() => buildSmoothAreaPath(confirmedCoords.value, PAD_T, BASE_Y))
const grossPath = computed(() => buildSmoothSplinePath(grossCoords.value, PAD_T, BASE_Y))

const windowConfirmedTotal = computed(() =>
  series.value.reduce((sum, pt) => sum + pt.confirmedIdr, 0),
)
const windowGrossTotal = computed(() =>
  series.value.reduce((sum, pt) => sum + pt.grossIdr, 0),
)

const activePoint = computed(() => {
  if (hoveredIndex.value === null) return null
  const pt = series.value[hoveredIndex.value]
  const coord = confirmedCoords.value[hoveredIndex.value]
  const grossCoord = grossCoords.value[hoveredIndex.value]
  if (!pt || !coord || !grossCoord) return null
  return { pt, coord, grossCoord }
})

const tooltipPositionClass = computed(() =>
  hoveredIndex.value !== null && hoveredIndex.value >= Math.floor(series.value.length / 2)
    ? 'left-16'
    : 'right-2',
)

const chartAnimKey = computed(() => `${props.selectedWindow}-${seriesMode.value}-${windowGrossTotal.value}`)

const chartAriaLabel = computed(
  () =>
    `Grafik tren pendapatan periode ${props.selectedWindow}: omzet terkonfirmasi ${formatIdr(windowConfirmedTotal.value)} dari total nilai kotor ${formatIdr(windowGrossTotal.value)}.`,
)

function getHitRectBounds(idx: number) {
  const colW = PLOT_W / Math.max(1, series.value.length)
  const cx = confirmedCoords.value[idx]?.x ?? PAD_L
  const x = Math.max(PAD_L, cx - colW / 2)
  const right = Math.min(SVG_W - PAD_R, cx + colW / 2)
  return { x, width: Math.max(12, right - x) }
}
</script>

<template>
  <section class="admin-card admin-bento-enter flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl p-5" style="animation-delay: 210ms">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="m-0 text-[16px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
          Tren Pendapatan
        </h2>
        <p class="mt-0.5 mb-0 text-[12px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
          <strong class="text-[var(--adm-accent-text)]">{{ formatIdr(windowConfirmedTotal) }}</strong>
          masuk · {{ formatIdr(windowGrossTotal) }} nilai kotor
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[var(--adm-text-muted)]">
        <span class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full bg-[#c81e2b]" aria-hidden="true" />
          <span>Terkonfirmasi</span>
        </span>
        <span v-if="seriesMode === 'COMPARE'" class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full bg-[var(--adm-chart-secondary)]" aria-hidden="true" />
          <span>Nilai Nota</span>
        </span>
      </div>
    </header>

    <!-- Sleek Pill Switchers (High Contrast in BOTH Light & Dark Mode) -->
    <div class="mt-3.5 flex flex-wrap items-center justify-between gap-2">
      <div class="inline-flex rounded-full bg-[var(--adm-surface-muted)] p-0.5" role="group" aria-label="Mode seri grafik">
        <button
          type="button"
          class="min-h-[32px] cursor-pointer rounded-full border-0 px-3 text-[11px] font-bold transition-colors max-lg:min-h-[40px]"
          :class="seriesMode === 'COMPARE' ? 'bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
          :aria-pressed="seriesMode === 'COMPARE'"
          @click="seriesMode = 'COMPARE'"
        >
          Perbandingan
        </button>
        <button
          type="button"
          class="min-h-[32px] cursor-pointer rounded-full border-0 px-3 text-[11px] font-bold transition-colors max-lg:min-h-[40px]"
          :class="seriesMode === 'CONFIRMED' ? 'bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
          :aria-pressed="seriesMode === 'CONFIRMED'"
          @click="seriesMode = 'CONFIRMED'"
        >
          Omzet Masuk
        </button>
      </div>

      <div class="inline-flex rounded-full bg-[var(--adm-surface-muted)] p-0.5" role="group" aria-label="Rentang waktu grafik WITA">
        <button
          v-for="win in ADMIN_CHART_WINDOWS"
          :key="win.value"
          type="button"
          class="min-h-[32px] cursor-pointer rounded-full border-0 px-2.5 text-[11px] font-bold transition-colors max-lg:min-h-[40px]"
          :class="selectedWindow === win.value ? 'bg-[#c81e2b] text-white' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
          :aria-pressed="selectedWindow === win.value"
          @click="emit('update:selectedWindow', win.value)"
        >
          {{ win.label }}
        </button>
      </div>
    </div>

    <!-- Interactive Monotonic Spline Chart (Bounded & Keyboard/Touch Accessible) -->
    <div class="relative mt-4 w-full max-w-full overflow-hidden" @mouseleave="hoveredIndex = null">
      <div
        v-if="activePoint"
        role="status"
        class="pointer-events-none absolute top-1 z-10 rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-hero-bg)] px-3 py-2 text-[11px] text-white shadow-md tabular-nums transition-[left,right] duration-150"
        :class="tooltipPositionClass"
      >
        <div class="font-bold text-[#ff6b74]">{{ activePoint.pt.label }} ({{ activePoint.pt.ordersCount }} pesanan)</div>
        <div class="mt-0.5">Masuk: <strong>{{ formatIdr(activePoint.pt.confirmedIdr) }}</strong></div>
        <div v-if="seriesMode === 'COMPARE'" class="text-[#ccc]">Kotor: {{ formatIdr(activePoint.pt.grossIdr) }}</div>
      </div>

      <svg
        :key="chartAnimKey"
        role="group"
        :aria-label="chartAriaLabel"
        :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
        class="block h-auto w-full max-w-full"
      >
        <defs>
          <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ed3541" stop-opacity="0.22" />
            <stop offset="100%" stop-color="#ed3541" stop-opacity="0.01" />
          </linearGradient>
        </defs>

        <g v-for="tick in yTicks" :key="tick.label">
          <line
            :x1="PAD_L"
            :x2="SVG_W - PAD_R"
            :y1="tick.y"
            :y2="tick.y"
            stroke="var(--adm-chart-grid)"
            stroke-width="1"
          />
          <text
            :x="PAD_L - 8"
            :y="tick.y + 3.5"
            text-anchor="end"
            fill="var(--adm-text-muted)"
            font-size="10"
            font-weight="600"
          >
            {{ tick.label }}
          </text>
        </g>

        <path :d="confirmedArea" :fill="`url(#${gradientId})`" />

        <path
          v-if="seriesMode === 'COMPARE'"
          :d="grossPath"
          fill="none"
          stroke="var(--adm-chart-secondary)"
          stroke-width="1.8"
          stroke-dasharray="4 4"
          stroke-linecap="round"
        />

        <path
          :d="confirmedPath"
          fill="none"
          stroke="#c81e2b"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          pathLength="1"
          class="admin-spline-path"
        />

        <g v-if="activePoint">
          <line
            :x1="activePoint.coord.x"
            :x2="activePoint.coord.x"
            :y1="PAD_T"
            :y2="BASE_Y"
            stroke="#c81e2b"
            stroke-opacity="0.45"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
          <circle
            v-if="seriesMode === 'COMPARE'"
            :cx="activePoint.grossCoord.x"
            :cy="activePoint.grossCoord.y"
            r="4"
            fill="var(--adm-surface)"
            stroke="var(--adm-chart-secondary)"
            stroke-width="2"
          />
          <circle
            :cx="activePoint.coord.x"
            :cy="activePoint.coord.y"
            r="9"
            fill="#ed3541"
            fill-opacity="0.18"
          />
          <circle
            :cx="activePoint.coord.x"
            :cy="activePoint.coord.y"
            r="5"
            fill="#c81e2b"
            stroke="var(--adm-surface)"
            stroke-width="2.2"
          />
        </g>

        <g v-for="(pt, idx) in series" :key="pt.dateIso">
          <text
            v-if="series.length <= 8 || idx % 2 === 0 || idx === series.length - 1"
            :x="confirmedCoords[idx]?.x"
            :y="SVG_H - 8"
            text-anchor="middle"
            fill="var(--adm-text-muted)"
            font-size="10"
            font-weight="600"
          >
            {{ pt.label }}
          </text>
          <rect
            :x="getHitRectBounds(idx).x"
            :y="PAD_T"
            :width="getHitRectBounds(idx).width"
            :height="PLOT_H"
            fill="transparent"
            tabindex="0"
            role="button"
            :aria-label="`${pt.label}: masuk ${formatIdr(pt.confirmedIdr)}, kotor ${formatIdr(pt.grossIdr)}, ${pt.ordersCount} pesanan`"
            class="cursor-pointer focus:outline-none"
            @mouseenter="hoveredIndex = idx"
            @focus="hoveredIndex = idx"
            @blur="hoveredIndex = null"
            @click="hoveredIndex = idx"
            @keydown.escape="hoveredIndex = null"
          />
        </g>
      </svg>
    </div>
  </section>
</template>
