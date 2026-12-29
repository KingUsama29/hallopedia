<script setup lang="ts">
import { ref } from 'vue'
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
  <div class="space-y-4 border border-black/15 bg-[#f6f5f2] p-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="text-[10px] font-bold tracking-[1.4px] text-[#0b0b0b] uppercase">
        MATERI PROMOSI &amp; TAUTAN GOOGLE DRIVE ({{ materials.length }})
      </div>
      <span class="text-[10px] text-[#525252]">Google Drive · JPG / PNG / WEBP / PDF (Maks 10 MB)</span>
    </div>

    <p
      v-if="materialError"
      role="alert"
      aria-live="polite"
      class="m-0 border-l-2 border-[#ed3541] bg-[#0b0b0b] px-3 py-2 text-[11px] text-white"
    >
      {{ materialError }}
    </p>

    <div class="grid gap-2.5 sm:grid-cols-[0.8fr_1.2fr_auto] sm:items-end">
      <div>
        <label for="material-drive-label" class="mb-1 block text-[10px] font-bold tracking-[1.1px] text-[#525252] uppercase">
          LABEL ASET
        </label>
        <input
          id="material-drive-label"
          v-model="driveLabel"
          :disabled="disabled || isBusy"
          type="text"
          placeholder="Contoh: Folder Video HD"
          class="min-h-[44px] w-full border border-black/20 bg-white px-3 text-[13px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none disabled:opacity-50 max-[700px]:text-[16px]"
          @keydown.enter.prevent="handleLabelEnter"
        />
      </div>

      <div>
        <label for="material-drive-url" class="mb-1 block text-[10px] font-bold tracking-[1.1px] text-[#525252] uppercase">
          TAUTAN GOOGLE DRIVE RESMI (HTTPS)
        </label>
        <input
          id="material-drive-url"
          ref="driveUrlInputRef"
          v-model="driveUrl"
          :disabled="disabled || isBusy"
          type="url"
          placeholder="https://drive.google.com/drive/folders/..."
          class="min-h-[44px] w-full border border-black/20 bg-white px-3 text-[13px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none disabled:opacity-50 max-[700px]:text-[16px]"
          @keydown.enter.prevent="handleAddDriveLink"
        />
      </div>

      <button
        type="button"
        :disabled="disabled || isBusy || !driveUrl.trim()"
        class="min-h-[44px] cursor-pointer px-4 py-2 text-[10px] font-bold tracking-[1.2px] text-white uppercase transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        :class="driveUrl.trim() ? 'bg-[#ed3541] hover:bg-[#ff4754]' : 'bg-[#0b0b0b] hover:bg-[#ed3541]'"
        @click="handleAddDriveLink"
      >
        {{ isBusy ? 'MENYIMPAN...' : 'TAMBAH LINK +' }}
      </button>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-3">
      <div>
        <label
          for="material-local-files"
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-black/25 bg-white px-3.5 py-2 text-[10px] font-bold tracking-[1.2px] text-[#0b0b0b] uppercase transition-colors hover:border-[#ed3541] hover:text-[#ed3541]"
          :class="disabled || isBusy ? 'pointer-events-none opacity-45' : ''"
        >
          <span>{{ isBusy ? 'MENGUNGGAH...' : 'UNGGAH FILE (JPG/PNG/WEBP/PDF)' }}</span>
          <span aria-hidden="true">+</span>
        </label>
        <input
          id="material-local-files"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,application/pdf"
          :disabled="disabled || isBusy"
          class="sr-only"
          @change="handleFileSelect"
        />
      </div>
      <span class="text-[11px] leading-[1.5] text-[#525252]">
        Unggah langsung hingga 5 file (maks 10 MB/file, tervalidasi server). Untuk video mentah berukuran besar, gunakan Tautan Google Drive di atas.
      </span>
    </div>

    <div v-if="materials.length > 0" class="divide-y divide-black/10 border border-black/15 bg-white">
      <div
        v-for="item in materials"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]"
      >
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="px-1.5 py-0.5 text-[9px] font-bold tracking-[1px] uppercase"
              :class="item.kind === 'GOOGLE_DRIVE' ? 'bg-[#0b0b0b] text-white' : 'border border-black/25 text-[#0b0b0b]'"
            >
              {{ item.kind === 'GOOGLE_DRIVE' ? 'GOOGLE DRIVE' : getMaterialTypeBadge(item) }}
            </span>
            <span class="font-bold text-[#0b0b0b]">{{ item.label }}</span>
            <span v-if="formatMaterialFileSize(item.fileSize)" class="text-[10px] text-[#525252] tabular-nums">
              · {{ formatMaterialFileSize(item.fileSize) }}
            </span>
          </div>
          <a
            v-if="item.kind === 'GOOGLE_DRIVE' && resolveSafeHref(item.urlOrFileName)"
            :href="resolveSafeHref(item.urlOrFileName)!"
            target="_blank"
            rel="noopener noreferrer"
            class="mt-1 block truncate text-[11px] font-semibold text-[#ed3541] no-underline hover:underline"
          >
            {{ item.urlOrFileName }} ↗
          </a>
          <div v-else class="mt-1 truncate text-[11px] text-[#525252]">
            {{ item.urlOrFileName }}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="item.kind === 'UPLOADED_FILE' && item.hasDownload"
            type="button"
            class="min-h-[36px] cursor-pointer border border-[#0b0b0b] bg-[#0b0b0b] px-3 py-1 text-[10px] font-bold tracking-[1.1px] text-white uppercase transition-colors hover:border-[#ed3541] hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
            @click="handleOpenPreview(item)"
          >
            {{ isPreviewableImageMaterial(item) ? 'LIHAT GAMBAR' : 'LIHAT PDF' }}
          </button>

          <button
            v-if="!disabled && canDelete"
            type="button"
            :disabled="isBusy"
            class="min-h-[36px] cursor-pointer border border-black/20 bg-transparent px-2.5 py-1 text-[10px] font-bold tracking-[1px] text-[#525252] uppercase transition-colors hover:border-[#ed3541] hover:text-[#ed3541] disabled:opacity-40 max-lg:min-h-[44px]"
            :aria-label="`Hapus materi ${item.label}`"
            @click="removeMaterial(item.id)"
          >
            HAPUS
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
