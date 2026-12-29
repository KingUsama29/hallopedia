<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import {
  formatMaterialFileSize,
  getMaterialTypeBadge,
  isPreviewableImageMaterial,
  useOrderMaterials,
} from '~/composables/useOrderMaterials'
import type { OrderMaterialItem } from '~/data/orders'

type MaterialPreviewState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'image'; previewUrl: string; filename: string; imageLoaded: boolean }
  | { status: 'pdf'; downloadUrl: string; filename: string }
  | { status: 'error'; message: string }

const props = withDefaults(
  defineProps<{
    orderId: string
    material: OrderMaterialItem | null
    allowDownload?: boolean
  }>(),
  {
    allowDownload: false,
  },
)

const emit = defineEmits<{
  close: []
}>()

const { fetchMaterialAccessUrl } = useOrderMaterials()
const titleId = `material-preview-title-${useId()}`
const panelRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const state = ref<MaterialPreviewState>({ status: 'idle' })
const isDownloading = ref(false)
const downloadError = ref('')
let requestSeq = 0

const isOpen = computed(() => Boolean(props.material))
const fileSizeLabel = computed(() => (props.material ? formatMaterialFileSize(props.material.fileSize) : null))
const fileTypeBadge = computed(() => (props.material ? getMaterialTypeBadge(props.material) : 'FILE'))

useModalAccessibility({
  isOpen,
  panelRef,
  initialFocusRef: closeBtnRef,
  onClose: () => emit('close'),
})

async function loadPreview(material: OrderMaterialItem) {
  const token = ++requestSeq
  downloadError.value = ''
  state.value = { status: 'loading' }

  const isImage = isPreviewableImageMaterial(material)
  const res = await fetchMaterialAccessUrl(
    props.orderId,
    material.id,
    isImage ? 'inline' : 'attachment',
  )
  if (token !== requestSeq) return

  if (!res.ok) {
    state.value = { status: 'error', message: res.error }
    return
  }

  if (isImage && res.disposition === 'inline') {
    state.value = {
      status: 'image',
      previewUrl: res.url,
      filename: res.filename || material.urlOrFileName,
      imageLoaded: false,
    }
    return
  }

  state.value = {
    status: 'pdf',
    downloadUrl: res.url,
    filename: res.filename || material.urlOrFileName,
  }
}

watch(
  () => props.material,
  (next) => {
    if (!next) {
      requestSeq += 1
      state.value = { status: 'idle' }
      downloadError.value = ''
      isDownloading.value = false
      return
    }
    void loadPreview(next)
  },
  { immediate: true },
)

function handleImageLoaded() {
  if (state.value.status === 'image') {
    state.value = { ...state.value, imageLoaded: true }
  }
}

function handleImageError() {
  state.value = {
    status: 'error',
    message: 'Gambar gagal dimuat atau tautan pratinjau telah kedaluwarsa. Klik Muat Ulang.',
  }
}

function openExternalUrl(url: string) {
  if (import.meta.client) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

async function handleExplicitDownload() {
  if (!props.material || isDownloading.value) return
  downloadError.value = ''
  isDownloading.value = true
  try {
    const res = await fetchMaterialAccessUrl(props.orderId, props.material.id, 'attachment')
    if (!res.ok) {
      downloadError.value = res.error
      return
    }
    openExternalUrl(res.url)
  } finally {
    isDownloading.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <div
        v-if="material"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        class="no-print fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm sm:p-6"
        @click.self="emit('close')"
      >
        <section
          ref="panelRef"
          class="w-full max-w-[880px] border border-[#292929] bg-[#0b0b0b] text-white shadow-[0_24px_64px_rgba(0,0,0,0.85)]"
        >
          <header class="flex items-center justify-between gap-3 border-b border-[#292929] px-5 py-3.5">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.6px] text-[#a3a3a3] uppercase">
                <span class="h-[7px] w-[7px] shrink-0 rounded-full bg-[#ed3541]" aria-hidden="true"></span>
                <span>PRATINJAU MATERI · {{ fileTypeBadge }}</span>
                <span v-if="fileSizeLabel" class="text-[#888]">· {{ fileSizeLabel }}</span>
              </div>
              <h3 :id="titleId" class="mt-1 mb-0 truncate text-[13px] font-extrabold text-white">
                {{ material.urlOrFileName }}
              </h3>
            </div>
            <button
              ref="closeBtnRef"
              type="button"
              aria-label="Tutup pratinjau materi"
              class="min-h-[38px] shrink-0 cursor-pointer border border-[#292929] bg-[#141414] px-3.5 py-1 text-[10px] font-bold tracking-[1.2px] text-[#ccc] uppercase transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
              @click="emit('close')"
            >
              TUTUP ✕
            </button>
          </header>

          <div class="relative flex min-h-[280px] max-h-[72vh] items-center justify-center overflow-auto bg-[#141414] p-4 sm:p-6">
            <div
              v-if="state.status === 'loading'"
              role="status"
              aria-live="polite"
              class="flex flex-col items-center gap-3 py-10 text-center"
            >
              <span class="h-6 w-6 animate-spin rounded-full border-2 border-white/20 border-t-[#ed3541]" aria-hidden="true"></span>
              <span class="text-[11px] font-bold tracking-[1.4px] text-[#aaaaaa] uppercase">
                MENYIAPKAN PRATINJAU AMAN...
              </span>
            </div>

            <template v-else-if="state.status === 'image'">
              <div
                v-if="!state.imageLoaded"
                class="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#141414]"
              >
                <span class="text-[11px] font-bold tracking-[1.4px] text-[#aaaaaa] uppercase">
                  MEMUAT GAMBAR...
                </span>
              </div>
              <img
                :src="state.previewUrl"
                :alt="`Pratinjau materi ${state.filename}`"
                class="max-h-[66vh] max-w-full border border-[#292929] bg-[#0b0b0b] object-contain"
                @load="handleImageLoaded"
                @error="handleImageError"
              />
            </template>

            <div v-else-if="state.status === 'pdf'" class="max-w-[460px] space-y-4 py-6 text-center">
              <div class="mx-auto inline-flex border border-[#ed3541]/50 bg-[#0b0b0b] px-3 py-1 text-[10px] font-extrabold tracking-[1.6px] text-[#ed3541] uppercase">
                DOKUMEN PDF TERVALIDASI
              </div>
              <p class="m-0 text-[13px] leading-[1.6] text-[#d4d4d4]">
                Demi keamanan browser, dokumen <strong class="text-white">{{ state.filename }}</strong> dibuka melalui tautan unduhan aman sementara (berlaku 5 menit).
              </p>
              <button
                type="button"
                class="inline-flex min-h-[44px] cursor-pointer items-center bg-[#ed3541] px-5 py-2.5 text-[11px] font-extrabold tracking-[1.3px] text-white uppercase transition-colors hover:bg-[#ff4754] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                @click="openExternalUrl(state.downloadUrl)"
              >
                UNDUH DOKUMEN PDF ↗
              </button>
            </div>

            <div v-else-if="state.status === 'error'" role="alert" class="max-w-[460px] space-y-4 py-6 text-center">
              <p class="m-0 border-l-2 border-[#ed3541] bg-[#0b0b0b] px-4 py-3 text-left text-[12px] leading-[1.6] text-white">
                {{ state.message }}
              </p>
              <button
                type="button"
                class="inline-flex min-h-[44px] cursor-pointer items-center border border-[#ed3541] bg-transparent px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-white uppercase transition-colors hover:bg-[#ed3541]"
                @click="loadPreview(material)"
              >
                MUAT ULANG PRATINJAU
              </button>
            </div>
          </div>

          <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-[#292929] bg-[#0b0b0b] px-5 py-3.5">
            <div class="min-w-0 flex-1 text-[11px] leading-[1.5] text-[#aaaaaa]">
              <p v-if="downloadError" role="alert" class="m-0 font-semibold text-[#ff6b74]">
                {{ downloadError }}
              </p>
              <p v-else class="m-0">
                {{
                  allowDownload
                    ? 'Pratinjau gambar privat (tautan 5 menit). Gunakan tombol di kanan bila perlu mengunduh berkas asli untuk publikasi.'
                    : 'Pratinjau berkas materi privat yang telah tervalidasi server (tautan sementara 5 menit).'
                }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="allowDownload && state.status === 'image'"
                type="button"
                :disabled="isDownloading"
                class="inline-flex min-h-[40px] cursor-pointer items-center bg-[#ed3541] px-4 py-2 text-[10px] font-extrabold tracking-[1.3px] text-white uppercase transition-colors hover:bg-[#ff4754] disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-lg:min-h-[44px]"
                @click="handleExplicitDownload"
              >
                {{ isDownloading ? 'MENYIAPKAN...' : 'UNDUH FILE ASLI ↗' }}
              </button>
              <button
                v-else
                type="button"
                class="inline-flex min-h-[40px] cursor-pointer items-center border border-[#292929] bg-[#141414] px-4 py-2 text-[10px] font-bold tracking-[1.2px] text-white uppercase transition-colors hover:border-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
                @click="emit('close')"
              >
                SELESAI TINJAU
              </button>
            </div>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

