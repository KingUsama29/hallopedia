<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowRight, CalendarClock, CheckCircle2, ExternalLink, FileText, Lock, MapPin, PencilLine, Phone } from '@lucide/vue'
import OrderBriefReadSummary from '~/components/portal/OrderBriefReadSummary.vue'
import OrderMaterialsEditor from '~/components/portal/OrderMaterialsEditor.vue'
import WitaDateTimePicker from '~/components/portal/WitaDateTimePicker.vue'
import { useAppToast } from '~/composables/useAppToast'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { formatIndonesianFullDateTime, getLocalTodayIsoDate, sanitizeGoogleDriveOrHttpsUrl, type OrderBriefSpec, type OrderRecord } from '~/data/orders'
import { buildInitialBriefDraft, canSubmitOrderBrief } from '~/data/order-workspace'

const props = defineProps<{
  order: OrderRecord
}>()

const { saveOrderBrief } = useOrderPortal()
const { toastSuccess, toastError } = useAppToast()

const todayIsoDate = computed(() => getLocalTodayIsoDate())
const canSubmit = computed(() => canSubmitOrderBrief(props.order) && props.order.status !== 'WAITING_INVOICE_APPROVAL')
const canDeleteMaterials = computed(() => canSubmit.value && props.order.status !== 'SCHEDULED')
const hasMixedDirectAndVisit = computed(
  () => props.order.serviceType === 'VISIT_PRODUCTION' && Boolean(props.order.itemsSnapshot?.some((i) => i.itemKind !== 'VISIT_PACKAGE')),
)

const isEditing = ref(false)
const isSubmitting = ref(false)
const draftBrief = ref<OrderBriefSpec>(buildInitialBriefDraft(props.order))
const briefError = ref('')
const briefSuccessNotice = ref('')
const briefErrorRef = ref<HTMLElement | null>(null)
const materialsEditorRef = ref<InstanceType<typeof OrderMaterialsEditor> | null>(null)

function syncDraftFromOrder(editing: boolean = !props.order.brief && canSubmit.value) {
  draftBrief.value = buildInitialBriefDraft(props.order)
  isEditing.value = editing
}

function toggleEditMode(editing: boolean) {
  briefError.value = ''
  briefSuccessNotice.value = ''
  syncDraftFromOrder(editing)
}

watch(
  [() => props.order.id, () => props.order.status, () => Boolean(props.order.brief)],
  ([nextId, , hasBrief], [prevId]) => {
    if (nextId !== prevId || !isEditing.value || !canSubmit.value) {
      syncDraftFromOrder(!hasBrief && canSubmit.value)
    }
  },
  { immediate: true },
)
watch(() => props.order.id, () => {
  briefError.value = ''
  briefSuccessNotice.value = ''
})

const formattedInitialSchedule = computed(() => {
  const pref = props.order.schedulePreference
  return formatIndonesianFullDateTime(pref?.preferredDate ?? props.order.targetPublishDate, pref?.preferredTimeWita ?? null)
})
const initialVisitLocation = computed(() =>
  props.order.schedulePreference?.serviceType === 'VISIT_PRODUCTION' ? props.order.schedulePreference.meetingLocation.trim() : '',
)
const safeInitialVisitMaps = computed(() =>
  props.order.schedulePreference?.serviceType === 'VISIT_PRODUCTION' && props.order.schedulePreference.meetingMapsUrl
    ? sanitizeGoogleDriveOrHttpsUrl(props.order.schedulePreference.meetingMapsUrl)
    : null,
)

async function showValidationError(message: string) {
  briefError.value = message
  toastError(message)
  await nextTick()
  briefErrorRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  briefErrorRef.value?.focus({ preventScroll: true })
}

async function handleSubmitBrief() {
  if (isSubmitting.value) return
  briefError.value = ''
  briefSuccessNotice.value = ''
  isSubmitting.value = true
  try {
    const flushed = await materialsEditorRef.value?.flushPendingDriveInput()
    if (flushed && !flushed.ok) return showValidationError(flushed.error)
    const result = await saveOrderBrief(props.order.id, draftBrief.value)
    if (!result.ok) return showValidationError(result.error)
    isEditing.value = false
    briefSuccessNotice.value = 'Brief & materi kampanye berhasil disimpan ke pesanan Anda.'
    toastSuccess(briefSuccessNotice.value)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Ringkasan Kontak & Preferensi Awal dari Checkout -->
    <section class="portal-card p-5 sm:p-6">
      <header class="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] pb-3.5">
        <div>
          <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[#525252] uppercase">
            <CalendarClock class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
            <span>Zona Waktu WITA</span>
          </div>
          <h2 class="mt-1 mb-0 text-[18px] font-extrabold text-[#0b0b0b]">
            Jadwal, Lokasi &amp; Kontak Koordinasi
          </h2>
        </div>
      </header>

      <dl class="portal-card-muted m-0 space-y-3 p-4 text-[13px]">
        <div class="grid gap-1 sm:grid-cols-[190px_1fr] sm:items-baseline">
          <dt class="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#525252]">
            <Phone class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
            <span>WhatsApp Koordinasi</span>
          </dt>
          <dd class="m-0 font-bold text-[#0b0b0b] tabular-nums">{{ order.customerWhatsapp }}</dd>
        </div>
        <div class="grid gap-1 sm:grid-cols-[190px_1fr] sm:items-baseline">
          <dt class="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#525252]">
            <CalendarClock class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
            <span>{{ order.serviceType === 'VISIT_PRODUCTION' ? 'Jadwal Pertemuan Visit' : 'Target Jadwal Posting' }}</span>
          </dt>
          <dd class="m-0 font-bold text-[#0b0b0b]">
            <span v-if="formattedInitialSchedule">{{ formattedInitialSchedule }}</span>
            <span v-else class="font-normal text-[#525252]">Fleksibel (disepakati via brief atau Admin)</span>
          </dd>
        </div>
        <div v-if="order.serviceType === 'VISIT_PRODUCTION'" class="grid gap-1 sm:grid-cols-[190px_1fr] sm:items-baseline">
          <dt class="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#525252]">
            <MapPin class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
            <span>Lokasi Pertemuan Visit</span>
          </dt>
          <dd class="m-0 text-[#0b0b0b]">
            <span v-if="initialVisitLocation" class="font-semibold">{{ initialVisitLocation }}</span>
            <span v-else class="text-[#525252]">Dilengkapi pada formulir brief di bawah.</span>
            <a
              v-if="safeInitialVisitMaps"
              :href="safeInitialVisitMaps"
              target="_blank"
              rel="noopener noreferrer"
              class="ml-2 inline-flex items-center gap-1 text-[12px] font-bold text-[#b81d28] no-underline hover:underline"
            >
              <span>Buka Maps</span>
              <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            </a>
          </dd>
        </div>
        <div v-if="order.initialNotes" class="grid gap-1 border-t border-black/[0.08] pt-3 sm:grid-cols-[190px_1fr] sm:items-baseline">
          <dt class="text-[12px] font-bold text-[#525252]">Catatan Awal</dt>
          <dd class="m-0 text-[#0b0b0b]">{{ order.initialNotes }}</dd>
        </div>
      </dl>
    </section>

    <!-- Workspace Brief & Materi Promosi -->
    <section class="portal-card p-5 sm:p-6">
      <header class="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-black/[0.08] pb-3.5">
        <div>
          <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[#b81d28] uppercase">
            <FileText class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Brief Kampanye &amp; Lampiran Materi</span>
          </div>
          <h2 class="mt-1 mb-0 text-[18px] font-extrabold text-[#0b0b0b]">
            {{ order.serviceType === 'VISIT_PRODUCTION' ? 'Detail Kunjungan Produksi & Lokasi' : 'Materi Caption, Google Drive & Jadwal Tayang' }}
          </h2>
        </div>

        <button
          v-if="order.brief && canSubmit && !isEditing"
          type="button"
          class="no-print inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-black/20 bg-white px-4 py-2 text-[12px] font-bold text-[#0b0b0b] transition-colors hover:bg-[#0b0b0b] hover:text-white max-lg:min-h-[44px]"
          @click="toggleEditMode(true)"
        >
          <PencilLine class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Ubah Brief</span>
        </button>
      </header>

      <p
        v-if="briefSuccessNotice"
        role="status"
        aria-live="polite"
        class="mt-0 mb-4 flex items-center gap-2 rounded-xl border border-emerald-700/25 border-l-4 border-l-[#047857] bg-[#ecfdf5] px-4 py-3 text-[13px] font-semibold text-[#064e3b]"
      >
        <CheckCircle2 class="h-4 w-4 shrink-0" :stroke-width="2.2" aria-hidden="true" />
        <span>{{ briefSuccessNotice }}</span>
      </p>

      <OrderBriefReadSummary v-if="order.brief && !isEditing" :order-id="order.id" :brief="order.brief" :materials="order.materials" />

      <div v-else-if="!canSubmit" class="no-print rounded-xl border border-white/15 border-l-4 border-l-[#ed3541] bg-[#0b0b0b] p-5 text-[13px] text-white">
        <div class="inline-flex items-center gap-2 text-[12px] font-extrabold text-[#ff6b74]">
          <Lock class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>{{ order.status === 'PENDING_PAYMENT' ? 'Menunggu Konfirmasi Pembayaran Awal' : order.status === 'WAITING_INVOICE_APPROVAL' ? 'Menunggu Persetujuan Invoice Admin' : 'Pengiriman Brief Ditutup' }}</span>
        </div>
        <p class="mt-2 mb-0 leading-[1.6] text-[#d4d4dc]">
          <template v-if="order.status === 'PENDING_PAYMENT'">
            Formulir pengiriman brief, unggah materi/Google Drive, dan penguncian jadwal terbuka otomatis setelah pembayaran DP 50% atau Penuh diselesaikan lewat tombol <strong class="text-white">Bayar Sekarang</strong> di atas.
          </template>
          <template v-else-if="order.status === 'WAITING_INVOICE_APPROVAL'">
            Formulir brief &amp; unggah materi terbuka otomatis segera setelah Admin Keuangan menyetujui pengajuan Invoice instansi Anda.
          </template>
          <template v-else-if="order.status === 'PUBLISHED'">
            Kampanye telah berstatus <strong class="text-white">Sudah Tayang</strong> sehingga formulir brief tidak lagi menerima perubahan baru.
          </template>
          <template v-else-if="order.status === 'EXPIRED'">
            Pesanan telah kedaluwarsa karena melewati batas bayar. Gunakan tombol <strong class="text-white">Buat Ulang Nota</strong> di atas untuk membuat pesanan baru.
          </template>
          <template v-else>
            Pesanan tidak aktif sehingga pengiriman brief ditutup. Hubungi Admin melalui Live Chat bila memerlukan bantuan.
          </template>
        </p>
      </div>

      <form v-else class="no-print space-y-5" @submit.prevent="handleSubmitBrief">
        <p
          v-if="briefError"
          ref="briefErrorRef"
          tabindex="-1"
          role="alert"
          aria-live="polite"
          class="m-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-3 text-[13px] font-semibold text-[#8f141e]"
        >
          {{ briefError }}
        </p>

        <template v-if="draftBrief.serviceType === 'DIRECT_POST'">
          <div>
            <label for="brief-caption" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Caption Utama Publikasi *</label>
            <textarea
              id="brief-caption"
              v-model="draftBrief.caption"
              rows="4"
              required
              placeholder="Tulis teks caption, promo, harga, atau ajakan transaksi yang ingin ditayangkan..."
              class="portal-input !h-auto py-3"
            ></textarea>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label for="brief-mentions" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Tag Akun Collab / Hashtag (Opsional)</label>
              <input id="brief-mentions" v-model="draftBrief.mentionHandles" type="text" placeholder="Contoh: @borneorasa.id #KulinerSamarinda" class="portal-input" />
            </div>
            <div>
              <label for="brief-cta" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Tautan CTA / WhatsApp Tujuan (Opsional)</label>
              <input id="brief-cta" v-model="draftBrief.ctaLink" type="url" placeholder="https://wa.me/62812..." class="portal-input" />
            </div>
          </div>

          <WitaDateTimePicker date-id="brief-direct-date" time-id="brief-direct-time" v-model:date="draftBrief.preferredPublishDate" :time-wita="draftBrief.preferredPublishTimeWita ?? ''" :min-date="todayIsoDate" date-label="Tanggal Tayang Postingan" time-label="Jam Tayang (WITA)" preview-label="Target Jadwal Tayang Konten" @update:time-wita="draftBrief.preferredPublishTimeWita = $event" />

          <div>
            <label for="brief-direct-notes" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Catatan Tambahan Penayangan</label>
            <input id="brief-direct-notes" v-model="draftBrief.notes" type="text" placeholder="Contoh: Utamakan slide pertama foto menu terbaik" class="portal-input" />
          </div>
        </template>

        <template v-else-if="draftBrief.serviceType === 'VISIT_PRODUCTION'">
          <div v-if="hasMixedDirectAndVisit" class="portal-card-muted border-l-4 border-l-[#c81e2b] px-4 py-3 text-[13px] leading-[1.6] text-[#262626]">
            <strong class="font-bold text-[#0b0b0b]">Nota Gabungan Visit + Publikasi Langsung:</strong> Tuliskan caption &amp; jadwal tayang item Feed/Instastory pada kolom Arahan Video di bawah, lalu lampirkan folder Google Drive materi.
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label for="brief-visit-location" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Alamat / Lokasi Pertemuan Visit *</label>
              <input id="brief-visit-location" v-model="draftBrief.locationAddress" type="text" required placeholder="Contoh: Outlet Borneo Rasa, Jl. Antasari No. 12, Samarinda" class="portal-input" />
            </div>
            <div>
              <label for="brief-visit-maps" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Tautan Google Maps Lokasi (Opsional)</label>
              <input id="brief-visit-maps" :value="draftBrief.meetingMapsUrl ?? ''" type="url" placeholder="https://maps.google.com/..." class="portal-input" @input="draftBrief.meetingMapsUrl = ($event.target as HTMLInputElement).value" />
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label for="brief-pic-name" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Nama PIC Lokasi *</label>
              <input id="brief-pic-name" v-model="draftBrief.picName" type="text" required placeholder="Nama perwakilan yang ditemui di lokasi" class="portal-input" />
            </div>
            <div>
              <label for="brief-pic-phone" class="mb-1.5 block text-[12px] font-bold text-[#262626]">WhatsApp PIC Lokasi *</label>
              <input id="brief-pic-phone" v-model="draftBrief.picPhone" type="tel" required placeholder="0812xxxxxxxx" class="portal-input" />
            </div>
          </div>

          <WitaDateTimePicker date-id="brief-visit-date" time-id="brief-visit-time" required v-model:date="draftBrief.preferredVisitDate" :time-wita="draftBrief.preferredVisitTimeWita ?? ''" :min-date="todayIsoDate" date-label="Tanggal Pertemuan Visit" time-label="Jam Ketemuan (WITA)" preview-label="Jadwal Pertemuan Tim Produksi & Klien" @update:time-wita="draftBrief.preferredVisitTimeWita = $event" />

          <div>
            <label for="brief-visit-highlights" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Arahan Video &amp; Poin Produk yang Disorot</label>
            <textarea id="brief-visit-highlights" v-model="draftBrief.keyHighlights" rows="3" placeholder="Contoh: Fokus proses penyajian menu kopi, suasana interior, & promo diskon grand opening" class="portal-input !h-auto py-3"></textarea>
          </div>
        </template>

        <OrderMaterialsEditor ref="materialsEditorRef" :order-id="order.id" :materials="order.materials" :disabled="!canSubmit" :can-delete="canDeleteMaterials" />

        <div class="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            :disabled="!canSubmit || isSubmitting"
            class="flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-6 py-3 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>{{ isSubmitting ? 'Menyimpan Brief...' : order.brief ? 'Simpan Perubahan Brief & Jadwal' : 'Kirim Brief & Jadwal Sekarang' }}</span>
            <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
          </button>

          <button
            v-if="order.brief && isEditing"
            type="button"
            class="min-h-[48px] cursor-pointer rounded-full border border-black/15 bg-white px-5 py-3 text-[13px] font-bold text-[#0b0b0b] hover:border-[#0b0b0b]"
            @click="toggleEditMode(false)"
          >
            Batal
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
