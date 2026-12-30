<script setup lang="ts">
import { CalendarClock, FileText, MapPin } from '@lucide/vue'
import WitaDateTimePicker from '~/components/portal/WitaDateTimePicker.vue'
import type { ServiceType } from '~/data/catalog'

defineProps<{
  serviceType: ServiceType
  minDate: string
  targetDate: string
  targetTimeWita: string
  visitLocation: string
  visitMapsUrl: string
  initialNotes: string
}>()

const emit = defineEmits<{
  'update:targetDate': [value: string]
  'update:targetTimeWita': [value: string]
  'update:visitLocation': [value: string]
  'update:visitMapsUrl': [value: string]
  'update:initialNotes': [value: string]
}>()
</script>

<template>
  <div class="space-y-4">
    <div class="border-b border-black/[0.08] pb-3">
      <div class="inline-flex items-center gap-2 text-[13px] font-extrabold text-[#0b0b0b]">
        <CalendarClock class="h-4 w-4 text-[#c81e2b]" :stroke-width="2.1" aria-hidden="true" />
        <span>02 · {{ serviceType === 'VISIT_PRODUCTION' ? 'Jadwal & Lokasi Pertemuan Visit (Opsional)' : 'Preferensi Jadwal Tayang & Catatan (Opsional)' }}</span>
      </div>
      <p class="mt-1 mb-0 text-[13px] leading-[1.55] text-[#525252]">
        <template v-if="serviceType === 'VISIT_PRODUCTION'">
          Tentukan hari, tanggal, jam (WITA), serta alamat tempat ketemuan tim produksi — atau kosongkan bila ingin disepakati bersama Admin setelah checkout.
        </template>
        <template v-else>
          Tentukan hari, tanggal, dan jam tayang konten dalam zona waktu WITA — atau kosongkan apabila jadwal tayang masih fleksibel.
        </template>
      </p>
    </div>

    <WitaDateTimePicker
      date-id="checkout-date"
      time-id="checkout-time-wita"
      :date="targetDate"
      :time-wita="targetTimeWita"
      :min-date="minDate"
      :date-label="`Tanggal Target ${serviceType === 'VISIT_PRODUCTION' ? 'Pertemuan Visit' : 'Posting'}`"
      :time-label="`Jam ${serviceType === 'VISIT_PRODUCTION' ? 'Ketemuan' : 'Tayang'} (WITA)`"
      :preview-label="serviceType === 'VISIT_PRODUCTION' ? 'Jadwal Pertemuan Tim Produksi & Klien' : 'Ringkasan Jadwal Tayang'"
      @update:date="emit('update:targetDate', $event)"
      @update:time-wita="emit('update:targetTimeWita', $event)"
    />

    <div
      v-if="serviceType === 'VISIT_PRODUCTION'"
      class="grid gap-4 rounded-xl border border-black/[0.09] border-l-4 border-l-[#0b0b0b] bg-[#f4f3ef] p-4 sm:grid-cols-2"
    >
      <div>
        <label for="checkout-visit-location" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
          <MapPin class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>Lokasi / Alamat Pertemuan Visit</span>
        </label>
        <input
          id="checkout-visit-location"
          :value="visitLocation"
          type="text"
          placeholder="Contoh: Outlet Borneo Rasa, Jl. Antasari No. 12, Samarinda"
          class="portal-input"
          @input="emit('update:visitLocation', ($event.target as HTMLInputElement).value)"
        />
      </div>

      <div>
        <label for="checkout-visit-maps" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
          <MapPin class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
          <span>Tautan Google Maps Lokasi (Opsional)</span>
        </label>
        <input
          id="checkout-visit-maps"
          :value="visitMapsUrl"
          type="url"
          placeholder="https://maps.google.com/..."
          class="portal-input"
          @input="emit('update:visitMapsUrl', ($event.target as HTMLInputElement).value)"
        />
      </div>
    </div>

    <div>
      <label for="checkout-notes" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
        <FileText class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
        <span>Catatan Singkat Awal</span>
      </label>
      <input
        id="checkout-notes"
        :value="initialNotes"
        type="text"
        placeholder="Contoh: Fokus promo pembukaan cabang & jam ramai pengunjung"
        class="portal-input"
        @input="emit('update:initialNotes', ($event.target as HTMLInputElement).value)"
      />
    </div>
  </div>
</template>
