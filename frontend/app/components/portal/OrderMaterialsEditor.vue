<script setup lang="ts">
import { ref } from 'vue'
import { ExternalLink, Eye, FileText, Link2, Paperclip, Plus, Trash2, Upload } from '@lucide/vue'
import OrderMaterialPreviewModal from '~/components/portal/OrderMaterialPreviewModal.vue'
import {
  formatMaterialFileSize,
  getMaterialTypeBadge,
  isPreviewableImageMaterial,
  useOrderMaterials,
} from '~/composables/useOrderMaterials'
import { sanitizeGoogleDriveOrHttpsUrl, type OrderMaterialItem } from '~/data/orders'

const props = withDefaults(
  defineProps<{
    orderId: string
    materials: readonly OrderMaterialItem[]
    disabled?: boolean
    canDelete?: boolean
  }>(),
  {
    disabled: false,
    canDelete: true,
  },
)

const { addDriveMaterial, uploadFileMaterials, deleteOrderMaterial } = useOrderMaterials()

const driveLabel = ref('')
const driveUrl = ref('')
const materialError = ref('')
const isBusy = ref(false)
const driveUrlInputRef = ref<HTMLInputElement | null>(null)
const previewMaterial = ref<OrderMaterialItem | null>(null)

function handleLabelEnter() {
  if (props.disabled || isBusy.value) return
  if (driveUrl.value.trim()) {
    void handleAddDriveLink()
    return
  }
  driveUrlInputRef.value?.focus()
}

async function handleAddDriveLink(): Promise<{ ok: true } | { ok: false; error: string }> {
  materialError.value = ''
  if (props.disabled || isBusy.value) return { ok: true }
  isBusy.value = true
  try {
    const res = await addDriveMaterial(props.orderId, driveLabel.value, driveUrl.value)
    if (!res.ok) {
      materialError.value = res.error
      return res
    }
    driveLabel.value = ''
    driveUrl.value = ''
    return { ok: true }
  } finally {
    isBusy.value = false
  }
}

async function flushPendingDriveInput(): Promise<{ ok: true } | { ok: false; error: string }> {
  materialError.value = ''
  const rawUrl = driveUrl.value.trim()
  const rawLabel = driveLabel.value.trim()
  if (!rawUrl && !rawLabel) return { ok: true }
  if (!rawUrl && rawLabel) {
    const error =
      'Masukkan tautan Google Drive HTTPS untuk label aset yang Anda tulis, atau hapus teks label.'
    materialError.value = error
    return { ok: false, error }
  }
  return handleAddDriveLink()
}

defineExpose({
  flushPendingDriveInput,
})

async function handleFileSelect(event: Event) {
  materialError.value = ''
  if (props.disabled || isBusy.value) return
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  if (files.length === 0) return

  if (files.length > 5) {
    materialError.value = 'Maksimal 5 berkas dapat diunggah sekaligus.'
    input.value = ''
    return
  }

  isBusy.value = true
  try {
    const res = await uploadFileMaterials(props.orderId, files)
    if (!res.ok) materialError.value = res.error
  } finally {
    isBusy.value = false
    input.value = ''
  }
}

async function removeMaterial(id: string) {
  if (props.disabled || !props.canDelete || isBusy.value) return
  materialError.value = ''
  isBusy.value = true
  try {
    const res = await deleteOrderMaterial(props.orderId, id)
    if (!res.ok) materialError.value = res.error
  } finally {
    isBusy.value = false
  }
}

function handleOpenPreview(item: OrderMaterialItem) {
  materialError.value = ''
  previewMaterial.value = item
}

function resolveSafeHref(raw: string): string | null {
  return sanitizeGoogleDriveOrHttpsUrl(raw)
}
</script>

<template>
  <div class="portal-card-muted space-y-4 p-4 sm:p-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="inline-flex items-center gap-1.5 text-[13px] font-extrabold text-[#0b0b0b]">
        <Paperclip class="h-4 w-4 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
        <span>Materi Promosi &amp; Tautan Google Drive ({{ materials.length }})</span>
      </div>
      <span class="rounded-full border border-black/10 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#525252]">
        Drive · JPG / PNG / WEBP / PDF (Maks 10 MB)
      </span>
    </div>

    <p
      v-if="materialError"
      role="alert"
      aria-live="polite"
      class="m-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-3.5 py-2.5 text-[12px] font-semibold text-[#8f141e]"
    >
      {{ materialError }}
    </p>

    <div class="grid gap-3 sm:grid-cols-[0.8fr_1.2fr_auto] sm:items-end">
      <div>
        <label for="material-drive-label" class="mb-1.5 block text-[12px] font-bold text-[#262626]">
          Label Aset
        </label>
        <input
          id="material-drive-label"
          v-model="driveLabel"
          :disabled="disabled || isBusy"
          type="text"
          placeholder="Contoh: Folder Video HD"
          class="portal-input"
          @keydown.enter.prevent="handleLabelEnter"
        />
      </div>

      <div>
        <label for="material-drive-url" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
          <Link2 class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
          <span>Tautan Google Drive Resmi (HTTPS)</span>
        </label>
        <input
          id="material-drive-url"
          ref="driveUrlInputRef"
          v-model="driveUrl"
          :disabled="disabled || isBusy"
          type="url"
          placeholder="https://drive.google.com/drive/folders/..."
          class="portal-input"
          @keydown.enter.prevent="handleAddDriveLink"
        />
      </div>

      <button
        type="button"
        :disabled="disabled || isBusy || !driveUrl.trim()"
        class="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40"
        :class="driveUrl.trim() ? 'bg-[#c81e2b] hover:bg-[#ed3541]' : 'bg-[#0b0b0b] hover:bg-[#c81e2b]'"
        @click="handleAddDriveLink"
      >
        <Plus class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
        <span>{{ isBusy ? 'Menyimpan...' : 'Tambah Link' }}</span>
      </button>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.08] pt-3.5">
      <div>
        <label
          for="material-local-files"
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-black/20 bg-white px-4 py-2 text-[12px] font-bold text-[#0b0b0b] shadow-sm transition-colors hover:border-[#c81e2b] hover:text-[#b81d28] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#ed3541]"
          :class="disabled || isBusy ? 'pointer-events-none opacity-45' : ''"
        >
          <Upload class="h-4 w-4 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>{{ isBusy ? 'Mengunggah...' : 'Unggah File (JPG/PNG/WEBP/PDF)' }}</span>
          <input
            id="material-local-files"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,application/pdf"
            :disabled="disabled || isBusy"
            class="sr-only"
            @change="handleFileSelect"
          />
        </label>
      </div>
      <span class="text-[12px] leading-[1.55] text-[#525252]">
        Unggah langsung hingga 5 file (maks 10 MB/file, tervalidasi server). Untuk video mentah besar, gunakan tautan Google Drive.
      </span>
    </div>

    <div v-if="materials.length > 0" class="divide-y divide-black/[0.07] overflow-hidden rounded-xl border border-black/10 bg-white">
      <div
        v-for="item in materials"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
      >
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
              :class="item.kind === 'GOOGLE_DRIVE' ? 'bg-[#0b0b0b] text-white' : 'border border-black/15 bg-[#f4f3ef] text-[#0b0b0b]'"
            >
              {{ item.kind === 'GOOGLE_DRIVE' ? 'Google Drive' : getMaterialTypeBadge(item) }}
            </span>
            <span class="font-bold text-[#0b0b0b]">{{ item.label }}</span>
            <span v-if="formatMaterialFileSize(item.fileSize)" class="text-[11px] font-medium text-[#737373] tabular-nums">
              · {{ formatMaterialFileSize(item.fileSize) }}
            </span>
          </div>
          <a
            v-if="item.kind === 'GOOGLE_DRIVE' && resolveSafeHref(item.urlOrFileName)"
            :href="resolveSafeHref(item.urlOrFileName)!"
            target="_blank"
            rel="noopener noreferrer"
            class="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[12px] font-semibold text-[#b81d28] no-underline hover:underline"
          >
            <span class="truncate">{{ item.urlOrFileName }}</span>
            <ExternalLink class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
          </a>
          <div v-else class="mt-0.5 truncate text-[12px] text-[#525252]">
            {{ item.urlOrFileName }}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="item.kind === 'UPLOADED_FILE' && item.hasDownload"
            type="button"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-[#0b0b0b] px-3.5 py-1.5 text-[12px] font-bold text-white transition-colors hover:bg-[#c81e2b] max-lg:min-h-[44px]"
            @click="handleOpenPreview(item)"
          >
            <Eye v-if="isPreviewableImageMaterial(item)" class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <FileText v-else class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>{{ isPreviewableImageMaterial(item) ? 'Lihat Gambar' : 'Lihat PDF' }}</span>
          </button>

          <button
            v-if="!disabled && canDelete"
            type="button"
            :disabled="isBusy"
            class="inline-flex min-h-[38px] cursor-pointer items-center gap-1 rounded-full border border-black/15 bg-white px-3 py-1.5 text-[12px] font-bold text-[#525252] transition-colors hover:border-[#c81e2b] hover:text-[#b81d28] disabled:opacity-40 max-lg:min-h-[44px]"
            :aria-label="`Hapus materi ${item.label}`"
            @click="removeMaterial(item.id)"
          >
            <Trash2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Hapus</span>
          </button>
        </div>
      </div>
    </div>

    <OrderMaterialPreviewModal
      :order-id="orderId"
      :material="previewMaterial"
      :allow-download="false"
      @close="previewMaterial = null"
    />
  </div>
</template>
