<script setup lang="ts">
import { computed, ref } from 'vue'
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
        <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">CAPTION UTAMA</div>
        <p class="mt-1 mb-0 whitespace-pre-line border border-[var(--adm-border,rgba(11,11,11,0.1))] bg-[var(--adm-surface-muted,#f6f5f2)] p-3.5 text-[var(--adm-text,#0b0b0b)]">
          {{ brief.caption }}
        </p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">TAG / MENTION</div>
          <div class="mt-1 font-semibold text-[var(--adm-text,#0b0b0b)]">{{ brief.mentionHandles || '—' }}</div>
        </div>
        <div>
          <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">TARGET JADWAL TAYANG</div>
          <div class="mt-1 font-bold text-[var(--adm-text,#0b0b0b)]">{{ formattedBriefSchedule || 'Fleksibel bersama Admin' }}</div>
        </div>
      </div>
      <div v-if="safeHttps(brief.ctaLink)">
        <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">TAUTAN CTA</div>
        <a
          :href="safeHttps(brief.ctaLink)!"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-1 inline-block font-semibold text-[var(--adm-accent-text,#b81d28)] no-underline hover:underline"
        >
          {{ brief.ctaLink }} ↗
        </a>
      </div>
      <div v-if="brief.notes">
        <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">CATATAN PENAYANGAN</div>
        <div class="mt-1 text-[var(--adm-text,#0b0b0b)]">{{ brief.notes }}</div>
      </div>
    </template>

    <template v-else-if="brief?.serviceType === 'VISIT_PRODUCTION'">
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">JADWAL PERTEMUAN VISIT</div>
          <div class="mt-1 font-bold text-[var(--adm-text,#0b0b0b)]">{{ formattedBriefSchedule || brief.preferredVisitSlot }}</div>
        </div>
        <div>
          <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">PIC LOKASI</div>
          <div class="mt-1 font-bold text-[var(--adm-text,#0b0b0b)]">{{ brief.picName }} · {{ brief.picPhone }}</div>
        </div>
      </div>
      <div>
        <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">LOKASI KETEMUAN</div>
        <div class="mt-1 font-semibold text-[var(--adm-text,#0b0b0b)]">{{ brief.locationAddress }}</div>
        <a
          v-if="safeHttps(brief.meetingMapsUrl)"
          :href="safeHttps(brief.meetingMapsUrl)!"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-1 inline-block text-[11px] font-bold text-[var(--adm-accent-text,#b81d28)] no-underline hover:underline"
        >
          BUKA TITIK GOOGLE MAPS ↗
        </a>
      </div>
      <div v-if="brief.keyHighlights">
        <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">POIN PRODUKSI &amp; ARAHAN</div>
        <p class="mt-1 mb-0 whitespace-pre-line border border-[var(--adm-border,rgba(11,11,11,0.1))] bg-[var(--adm-surface-muted,#f6f5f2)] p-3.5 text-[var(--adm-text,#0b0b0b)]">
          {{ brief.keyHighlights }}
        </p>
      </div>
    </template>

    <p v-else class="m-0 text-[12px] text-[var(--adm-text-muted,#525252)]">
      Formulir teks brief belum dikirim; lampiran materi di bawah sudah diunggah pelanggan.
    </p>

    <div class="border-t border-[var(--adm-border,rgba(11,11,11,0.1))] pt-3">
      <div class="text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted,#525252)] uppercase">
        LAMPIRAN MATERI ({{ materials.length }})
      </div>
      <p v-if="!materials.length" class="mt-1 mb-0 text-[12px] text-[var(--adm-text-muted,#525252)]">
        Belum ada tautan Google Drive atau file terlampir.
      </p>
      <ul v-else class="mt-2 mb-0 list-none space-y-2 p-0 text-[12px]">
        <li
          v-for="mat in materials"
          :key="mat.id"
          class="flex flex-wrap items-center justify-between gap-2.5 border border-[var(--adm-border,rgba(11,11,11,0.1))] bg-[var(--adm-surface-muted,#f6f5f2)] px-3 py-2.5"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="px-1.5 py-0.5 text-[9px] font-bold tracking-[0.9px] uppercase"
                :class="
                  mat.kind === 'GOOGLE_DRIVE'
                    ? 'bg-[#0b0b0b] text-white'
                    : 'border border-[var(--adm-border-strong,rgba(11,11,11,0.25))] text-[var(--adm-text,#0b0b0b)]'
                "
              >
                {{ mat.kind === 'GOOGLE_DRIVE' ? 'GOOGLE DRIVE' : getMaterialTypeBadge(mat) }}
              </span>
              <span class="truncate font-semibold text-[var(--adm-text,#0b0b0b)]">{{ mat.label }}</span>
              <span v-if="formatMaterialFileSize(mat.fileSize)" class="text-[10px] text-[var(--adm-text-muted,#525252)] tabular-nums">
                · {{ formatMaterialFileSize(mat.fileSize) }}
              </span>
            </div>
            <div v-if="mat.kind === 'UPLOADED_FILE'" class="mt-0.5 truncate text-[11px] text-[var(--adm-text-muted,#525252)]">
              {{ mat.urlOrFileName }}
            </div>
          </div>

          <a
            v-if="mat.kind === 'GOOGLE_DRIVE' && safeHttps(mat.urlOrFileName)"
            :href="safeHttps(mat.urlOrFileName)!"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-[36px] items-center border border-[var(--adm-border-strong,rgba(11,11,11,0.25))] px-3 py-1 text-[10px] font-bold tracking-[1px] text-[var(--adm-accent-text,#b81d28)] uppercase no-underline transition-colors hover:border-[#ed3541] hover:bg-[#ed3541] hover:text-white max-lg:min-h-[44px]"
          >
            BUKA DRIVE ↗
          </a>
          <button
            v-else-if="mat.hasDownload && orderId"
            type="button"
            class="inline-flex min-h-[36px] cursor-pointer items-center border border-[#0b0b0b] bg-[#0b0b0b] px-3 py-1 text-[10px] font-bold tracking-[1.1px] text-white uppercase transition-colors hover:border-[#ed3541] hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
            @click="previewMaterial = mat"
          >
            {{ isPreviewableImageMaterial(mat) ? 'LIHAT GAMBAR' : 'LIHAT PDF' }}
          </button>
          <span v-else class="text-[11px] text-[var(--adm-text-muted,#525252)]">{{ mat.urlOrFileName }}</span>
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
