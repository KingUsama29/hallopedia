<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarClock, ExternalLink, Eye, FileText, MapPin, Paperclip, Phone } from '@lucide/vue'
import OrderMaterialPreviewModal from '~/components/portal/OrderMaterialPreviewModal.vue'
import {
  formatMaterialFileSize,
  getMaterialTypeBadge,
  isPreviewableImageMaterial,
} from '~/composables/useOrderMaterials'
import {
  formatIndonesianFullDateTime,
  sanitizeGoogleDriveOrHttpsUrl,
  type OrderBriefSpec,
  type OrderMaterialItem,
} from '~/data/orders'

const props = withDefaults(
  defineProps<{
    orderId?: string
    brief: OrderBriefSpec | null
    materials: readonly OrderMaterialItem[]
    allowDownload?: boolean
  }>(),
  {
    orderId: undefined,
    allowDownload: false,
  },
)

const previewMaterial = ref<OrderMaterialItem | null>(null)

const formattedBriefSchedule = computed(() => {
  if (!props.brief) return null
  if (props.brief.serviceType === 'DIRECT_POST') {
    return formatIndonesianFullDateTime(
      props.brief.preferredPublishDate,
      props.brief.preferredPublishTimeWita ?? null,
    )
  }
  return formatIndonesianFullDateTime(
    props.brief.preferredVisitDate,
    props.brief.preferredVisitTimeWita ?? null,
  )
})

function safeHttps(raw: string | null | undefined): string | null {
  return raw ? sanitizeGoogleDriveOrHttpsUrl(raw) : null
}
</script>

<template>
  <div class="space-y-4 text-[13px]">
    <template v-if="brief?.serviceType === 'DIRECT_POST'">
      <div>
        <div class="text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">Caption Utama</div>
        <p class="mt-1.5 mb-0 whitespace-pre-line rounded-xl border border-[var(--adm-border,rgba(11,11,11,0.09))] bg-[var(--adm-surface-muted,#f4f3ef)] p-4 leading-[1.6] text-[var(--adm-text,#0b0b0b)]">
          {{ brief.caption }}
        </p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <div class="text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">Tag / Mention</div>
          <div class="mt-1 font-semibold text-[var(--adm-text,#0b0b0b)]">{{ brief.mentionHandles || '—' }}</div>
        </div>
        <div>
          <div class="inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">
            <CalendarClock class="h-3.5 w-3.5 text-[var(--adm-accent-text,#c81e2b)]" :stroke-width="2" aria-hidden="true" />
            <span>Target Jadwal Tayang</span>
          </div>
          <div class="mt-1 font-bold text-[var(--adm-text,#0b0b0b)]">{{ formattedBriefSchedule || 'Fleksibel bersama Admin' }}</div>
        </div>
      </div>
      <div v-if="safeHttps(brief.ctaLink)">
        <div class="text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">Tautan CTA</div>
        <a
          :href="safeHttps(brief.ctaLink)!"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-1 inline-flex items-center gap-1 font-semibold text-[var(--adm-accent-text,#b81d28)] no-underline hover:underline"
        >
          <span>{{ brief.ctaLink }}</span>
          <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </a>
      </div>
      <div v-if="brief.notes">
        <div class="text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">Catatan Penayangan</div>
        <div class="mt-1 text-[var(--adm-text,#0b0b0b)]">{{ brief.notes }}</div>
      </div>
    </template>

    <template v-else-if="brief?.serviceType === 'VISIT_PRODUCTION'">
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <div class="inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">
            <CalendarClock class="h-3.5 w-3.5 text-[var(--adm-accent-text,#c81e2b)]" :stroke-width="2" aria-hidden="true" />
            <span>Jadwal Pertemuan Visit</span>
          </div>
          <div class="mt-1 font-bold text-[var(--adm-text,#0b0b0b)]">{{ formattedBriefSchedule || brief.preferredVisitSlot }}</div>
        </div>
        <div>
          <div class="inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">
            <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>PIC Lokasi</span>
          </div>
          <div class="mt-1 font-bold text-[var(--adm-text,#0b0b0b)]">{{ brief.picName }} · {{ brief.picPhone }}</div>
        </div>
      </div>
      <div>
        <div class="inline-flex items-center gap-1 text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">
          <MapPin class="h-3.5 w-3.5 text-[var(--adm-accent-text,#c81e2b)]" :stroke-width="2" aria-hidden="true" />
          <span>Lokasi Ketemuan</span>
        </div>
        <div class="mt-1 font-semibold text-[var(--adm-text,#0b0b0b)]">{{ brief.locationAddress }}</div>
        <a
          v-if="safeHttps(brief.meetingMapsUrl)"
          :href="safeHttps(brief.meetingMapsUrl)!"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-1.5 inline-flex items-center gap-1 text-[12px] font-bold text-[var(--adm-accent-text,#b81d28)] no-underline hover:underline"
        >
          <span>Buka Titik Google Maps</span>
          <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </a>
      </div>
      <div v-if="brief.keyHighlights">
        <div class="text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">Poin Produksi &amp; Arahan</div>
        <p class="mt-1.5 mb-0 whitespace-pre-line rounded-xl border border-[var(--adm-border,rgba(11,11,11,0.09))] bg-[var(--adm-surface-muted,#f4f3ef)] p-4 leading-[1.6] text-[var(--adm-text,#0b0b0b)]">
          {{ brief.keyHighlights }}
        </p>
      </div>
    </template>

    <p v-else class="m-0 text-[13px] text-[var(--adm-text-muted,#525252)]">
      Formulir teks brief belum dikirim; lampiran materi di bawah sudah diunggah pelanggan.
    </p>

    <div class="border-t border-[var(--adm-border,rgba(11,11,11,0.09))] pt-3.5">
      <div class="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.6px] text-[var(--adm-text-muted,#525252)] uppercase">
        <Paperclip class="h-3.5 w-3.5 text-[var(--adm-accent-text,#c81e2b)]" :stroke-width="2" aria-hidden="true" />
        <span>Lampiran Materi ({{ materials.length }})</span>
      </div>
      <p v-if="!materials.length" class="mt-1.5 mb-0 text-[13px] text-[var(--adm-text-muted,#525252)]">
        Belum ada tautan Google Drive atau file terlampir.
      </p>
      <ul v-else class="mt-2.5 mb-0 list-none space-y-2 p-0 text-[13px]">
        <li
          v-for="mat in materials"
          :key="mat.id"
          class="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--adm-border,rgba(11,11,11,0.09))] bg-[var(--adm-surface-muted,#f4f3ef)] px-3.5 py-3"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
                :class="
                  mat.kind === 'GOOGLE_DRIVE'
                    ? 'border border-[var(--adm-code-border,transparent)] bg-[var(--adm-code-bg,#0b0b0b)] text-[var(--adm-code-text,#ffffff)] print:border-black/30 print:bg-white print:text-[#0b0b0b]'
                    : 'border border-[var(--adm-border-strong,rgba(11,11,11,0.2))] bg-[var(--adm-surface,#ffffff)] text-[var(--adm-text,#0b0b0b)]'
                "
              >
                {{ mat.kind === 'GOOGLE_DRIVE' ? 'Google Drive' : getMaterialTypeBadge(mat) }}
              </span>
              <span class="truncate font-bold text-[var(--adm-text,#0b0b0b)]">{{ mat.label }}</span>
              <span v-if="formatMaterialFileSize(mat.fileSize)" class="text-[11px] text-[var(--adm-text-muted,#525252)] tabular-nums">
                · {{ formatMaterialFileSize(mat.fileSize) }}
              </span>
            </div>
            <div v-if="mat.kind === 'UPLOADED_FILE'" class="mt-0.5 truncate text-[12px] text-[var(--adm-text-muted,#525252)]">
              {{ mat.urlOrFileName }}
            </div>
          </div>

          <a
            v-if="mat.kind === 'GOOGLE_DRIVE' && safeHttps(mat.urlOrFileName)"
            :href="safeHttps(mat.urlOrFileName)!"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong,rgba(11,11,11,0.2))] bg-[var(--adm-surface,#ffffff)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--adm-accent-text,#b81d28)] no-underline transition-colors hover:border-[#c81e2b] hover:bg-[#c81e2b] hover:text-white max-lg:min-h-[44px]"
          >
            <span>Buka Drive</span>
            <ExternalLink class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </a>
          <button
            v-else-if="mat.hasDownload && orderId"
            type="button"
            class="no-print inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-[var(--adm-pill-active-bg,#0b0b0b)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--adm-pill-active-text,#ffffff)] transition-colors hover:bg-[#c81e2b] hover:text-white max-lg:min-h-[44px]"
            @click="previewMaterial = mat"
          >
            <Eye v-if="isPreviewableImageMaterial(mat)" class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <FileText v-else class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>{{ isPreviewableImageMaterial(mat) ? 'Lihat Gambar' : 'Lihat PDF' }}</span>
          </button>
          <span v-else class="text-[12px] text-[var(--adm-text-muted,#525252)]">{{ mat.urlOrFileName }}</span>
        </li>
      </ul>
    </div>

    <OrderMaterialPreviewModal
      v-if="orderId"
      :order-id="orderId"
      :material="previewMaterial"
      :allow-download="allowDownload"
      @close="previewMaterial = null"
    />
  </div>
</template>
