<script setup lang="ts">
import { computed } from 'vue'
import { CalendarClock, CheckCircle2, ExternalLink, MapPin } from '@lucide/vue'
import { CONTENT_FORMAT_LABELS, sanitizeInstagramPermalink } from '~/data/catalog'
import {
  formatIndonesianFullDateTime,
  sanitizeGoogleDriveOrHttpsUrl,
  type OrderRecord,
  type PublicationScheduleItem,
} from '~/data/orders'

const props = defineProps<{
  order: OrderRecord
}>()

const visitMeetingSummary = computed(() => {
  if (props.order.serviceType !== 'VISIT_PRODUCTION') return null
  const brief = props.order.brief?.serviceType === 'VISIT_PRODUCTION' ? props.order.brief : null
  const pref = props.order.schedulePreference?.serviceType === 'VISIT_PRODUCTION'
    ? props.order.schedulePreference
    : null
  const confirmedRow =
    (props.order.status === 'SCHEDULED' || props.order.status === 'PUBLISHED') && props.order.schedules[0]
      ? props.order.schedules[0]
      : null

  const date = confirmedRow?.scheduledDate || brief?.preferredVisitDate || pref?.preferredDate || props.order.targetPublishDate
  const time = confirmedRow?.scheduledTimeWita ?? brief?.preferredVisitTimeWita ?? pref?.preferredTimeWita ?? null
  const formatted = formatIndonesianFullDateTime(date, time)
  const location = confirmedRow?.meetingLocation || brief?.locationAddress || pref?.meetingLocation || ''
  const rawMaps = brief?.meetingMapsUrl ?? pref?.meetingMapsUrl ?? null
  const safeMaps = rawMaps ? sanitizeGoogleDriveOrHttpsUrl(rawMaps) : null

  return {
    formatted,
    location,
    safeMaps,
    picName: brief?.picName || props.order.customerName,
    picPhone: brief?.picPhone || props.order.customerWhatsapp,
  }
})

const scheduleRows = computed<PublicationScheduleItem[]>(() => {
  if (props.order.schedules.length > 0) return props.order.schedules
  const fallbackLabel =
    formatIndonesianFullDateTime(
      props.order.schedulePreference?.preferredDate ?? props.order.targetPublishDate,
      props.order.schedulePreference?.preferredTimeWita ?? null,
    ) ?? 'Menunggu pengiriman brief & penjadwalan Admin'

  if (props.order.itemsSnapshot?.length) {
    return props.order.itemsSnapshot.flatMap((item, itemIdx) =>
      item.accounts.map((acc) => ({
        id: `fallback-${itemIdx}-${acc.id}`,
        accountId: acc.id,
        accountHandle: acc.handle,
        contentFormat: item.contentFormat,
        scheduledAtLabel: fallbackLabel,
        status: 'PLANNED' as const,
        publishedPermalink: null,
      })),
    )
  }

  return props.order.accountsSnapshot.map((acc, idx) => ({
    id: `fallback-${idx}-${acc.id}`,
    accountId: acc.id,
    accountHandle: acc.handle,
    contentFormat: acc.contentFormat,
    scheduledAtLabel: fallbackLabel,
    status: 'PLANNED',
    publishedPermalink: null,
  }))
})

function statusBadgeLabel(status: PublicationScheduleItem['status']): string {
  if (status === 'PUBLISHED') return 'Sudah Tayang'
  if (status === 'CONFIRMED') return 'Terjadwal'
  return 'Direncanakan'
}

function safePermalink(url: string | null): string | null {
  return url ? sanitizeInstagramPermalink(url) : null
}
</script>

<template>
  <section class="portal-card p-5 sm:p-6">
    <header class="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] pb-3.5">
      <div>
        <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[#525252] uppercase">
          <CalendarClock class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>{{ scheduleRows.length }} Slot Tayang WITA</span>
        </div>
        <h2 class="mt-1 mb-0 text-[18px] font-extrabold text-[#0b0b0b]">
          Jadwal Eksekusi &amp; Publikasi
        </h2>
      </div>
      <span class="rounded-full border border-black/10 bg-[#f4f3ef] px-3 py-1 text-[11px] font-bold text-[#404040]">
        {{
          order.status === 'CANCELLED'
            ? 'Pesanan Dibatalkan'
            : order.status === 'EXPIRED'
              ? 'Pesanan Kedaluwarsa'
              : order.status === 'PUBLISHED'
                ? 'Kampanye Tayang'
                : order.status === 'SCHEDULED'
                  ? 'Jadwal Terkunci'
                  : 'Antrean Jadwal WITA'
        }}
      </span>
    </header>

    <div
      v-if="visitMeetingSummary"
      class="mb-4 rounded-xl border border-white/15 bg-[#0b0b0b] p-5 text-white print:border-[#0b0b0b] print:bg-white print:text-[#0b0b0b]"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.6px] text-[#ff6b74] uppercase print:text-[#0b0b0b]">
          <MapPin class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Pertemuan Tim Produksi &amp; Klien</span>
        </span>
        <span class="rounded-full border border-white/20 bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-bold text-white print:border-[#0b0b0b] print:text-[#0b0b0b]">
          {{
            order.status === 'CANCELLED'
              ? 'Dibatalkan'
              : order.status === 'EXPIRED'
                ? 'Kedaluwarsa'
                : order.status === 'SCHEDULED' || order.status === 'PUBLISHED'
                  ? 'Terkonfirmasi'
                  : order.brief
                    ? 'Menunggu Konfirmasi'
                    : 'Menunggu Brief'
          }}
        </span>
      </div>

      <div class="mt-2.5 text-[16px] font-extrabold text-white print:text-[#0b0b0b]">
        {{ visitMeetingSummary.formatted ?? 'Jadwal pertemuan Visit belum ditentukan' }}
      </div>
      <div class="mt-1 text-[13px] text-[#d4d4dc] print:text-[#525252]">
        {{ visitMeetingSummary.location || 'Alamat lokasi pertemuan belum dilengkapi' }}
      </div>
      <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#b8b8c0] print:text-[#525252]">
        <span>PIC: <strong class="text-white print:text-[#0b0b0b]">{{ visitMeetingSummary.picName }}</strong> ({{ visitMeetingSummary.picPhone }})</span>
        <a
          v-if="visitMeetingSummary.safeMaps"
          :href="visitMeetingSummary.safeMaps"
          target="_blank"
          rel="noopener noreferrer"
          class="no-print inline-flex items-center gap-1 font-bold text-[#ff6b74] no-underline hover:underline"
        >
          <span>Buka Google Maps</span>
          <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </a>
      </div>
    </div>

    <div class="divide-y divide-black/[0.07]">
      <div
        v-for="item in scheduleRows"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 py-3.5 text-[13px]"
      >
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-extrabold text-[#0b0b0b]">{{ item.accountHandle }}</span>
            <span
              v-if="item.contentFormat"
              class="rounded-full border border-black/10 bg-[#f4f3ef] px-2.5 py-0.5 text-[11px] font-bold text-[#525252]"
            >
              {{ CONTENT_FORMAT_LABELS[item.contentFormat] }}
            </span>
          </div>
          <div class="mt-1 text-[12px] text-[#525252]">
            {{ order.status === 'CANCELLED' ? 'Slot dibatalkan' : order.status === 'EXPIRED' ? 'Slot kedaluwarsa (batas bayar terlewati)' : item.scheduledAtLabel }}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold"
            :class="
              order.status === 'CANCELLED' || order.status === 'EXPIRED'
                ? 'border-black/15 bg-[#eceae4] text-[#525252]'
                : item.status === 'PUBLISHED'
                  ? 'border-emerald-700/30 bg-[#ecfdf5] text-[#064e3b]'
                  : item.status === 'CONFIRMED'
                    ? 'border-[#0b0b0b] bg-[#0b0b0b] text-white print:border-black/30 print:bg-white print:text-[#0b0b0b]'
                    : 'border-amber-600/30 bg-[#fef3c7] text-[#78350f]'
            "
          >
            <CheckCircle2 v-if="item.status === 'PUBLISHED'" class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>{{ order.status === 'CANCELLED' ? 'Dibatalkan' : order.status === 'EXPIRED' ? 'Kedaluwarsa' : statusBadgeLabel(item.status) }}</span>
          </span>
          <a
            v-if="safePermalink(item.publishedPermalink)"
            :href="safePermalink(item.publishedPermalink)!"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#c81e2b]/30 bg-[#fef2f2] px-3 py-1 text-[12px] font-bold text-[#8f141e] no-underline transition-colors hover:bg-[#c81e2b] hover:text-white max-lg:min-h-[44px]"
          >
            <span>Lihat Tayangan</span>
            <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  </section>
</template>
