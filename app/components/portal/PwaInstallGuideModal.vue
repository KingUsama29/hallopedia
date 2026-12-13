<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { useOrderPortal } from '~/composables/useOrderPortal'
import {
  PWA_PLATFORM_GUIDES,
  measurePwaSpotlightBox,
  usePwaStatus,
  type PwaDevicePlatform,
  type PwaSpotlightBox,
} from '~/composables/usePwaStatus'

const titleId = `pwa-coachmark-title-${useId()}`
const { totalUnreadMessages } = useOrderPortal()
const {
  isStandalone,
  canInstallPrompt,
  detectedPlatform,
  isInstallGuideOpen,
  guideViewMode,
  previewImageUrl,
  notificationPermission,
  closeInstallGuide,
  promptInstall,
  requestNotificationPermission,
  sendPreviewBrowserNotification,
} = usePwaStatus()

const activeStep = ref<1 | 2>(1)
const activePlatformTab = ref<PwaDevicePlatform>('DESKTOP')
const statusNotice = ref('')
const isBusy = ref(false)
const dialogRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const spotlight = ref<PwaSpotlightBox>(measurePwaSpotlightBox(1))

const currentGuide = computed(
  () => PWA_PLATFORM_GUIDES.find((item) => item.id === activePlatformTab.value) ?? PWA_PLATFORM_GUIDES[2]!,
)

function syncTabWithDevice() {
  activePlatformTab.value = detectedPlatform.value
}

function updateSpotlightCoordinates() {
  if (!import.meta.client || !isInstallGuideOpen.value) return
  spotlight.value = measurePwaSpotlightBox(activeStep.value)
}

function goToStep(step: 1 | 2) {
  activeStep.value = step
  statusNotice.value = ''
  void nextTick(() => updateSpotlightCoordinates())
}

function toggleStepsFlip() {
  statusNotice.value = ''
  guideViewMode.value = guideViewMode.value === 'STEPS' ? 'SUMMARY' : 'STEPS'
  if (guideViewMode.value === 'STEPS') syncTabWithDevice()
}

async function handlePrimaryInstallClick() {
  statusNotice.value = ''
  if (canInstallPrompt.value) {
    isBusy.value = true
    const outcome = await promptInstall()
    isBusy.value = false
    if (outcome === 'accepted') {
      statusNotice.value = 'Aplikasi Hallopedia sedang dipasang ke perangkat Anda.'
      return
    }
  }
  guideViewMode.value = 'STEPS'
  syncTabWithDevice()
  statusNotice.value =
    detectedPlatform.value === 'IOS'
      ? 'Ikuti 3 langkah singkat Safari iPhone di atas untuk memasang ke Layar Utama.'
      : 'Gunakan 3 langkah cepat sesuai perangkat Anda pada kartu di atas.'
}

async function handleNotificationAction() {
  statusNotice.value = ''
  isBusy.value = true
  if (notificationPermission.value === 'default') {
    const res = await requestNotificationPermission()
    isBusy.value = false
    statusNotice.value =
      res === 'granted'
        ? 'Notifikasi browser aktif! Anda siap menerima kabar dari Admin.'
        : 'Izin notifikasi belum aktif. Anda tetap dapat memantau lewat ikon lonceng.'
    return
  }

  if (notificationPermission.value === 'granted') {
    const ok = await sendPreviewBrowserNotification({
      title: 'Hallopedia — Pembaruan Pesanan',
      body:
        totalUnreadMessages.value > 0
          ? `Anda memiliki ${totalUnreadMessages.value} pesan Admin yang belum dibaca.`
          : 'Notifikasi perangkat aktif dan siap menerima kabar jadwal tayang dari Admin.',
      unreadCount: totalUnreadMessages.value,
    })
    isBusy.value = false
    statusNotice.value = ok
      ? 'Pratinjau notifikasi berhasil dikirim ke layar perangkat Anda.'
      : 'Gagal mengirim pratinjau notifikasi.'
    return
  }

  isBusy.value = false
  activeStep.value = 1
  guideViewMode.value = 'STEPS'
  syncTabWithDevice()
  statusNotice.value =
    detectedPlatform.value === 'IOS'
      ? 'Di iPhone/iPad, pasang Hallopedia ke Layar Utama Safari lebih dulu agar notifikasi dapat diaktifkan.'
      : 'Izinkan notifikasi melalui ikon gembok/pengaturan situs di address bar browser.'
}

useModalAccessibility({
  isOpen: isInstallGuideOpen,
  panelRef: dialogRef,
  initialFocusRef: closeBtnRef,
  onClose: closeInstallGuide,
  onBeforeOpen: () => {
    statusNotice.value = ''
    activeStep.value = 1
    syncTabWithDevice()
    void nextTick(() => updateSpotlightCoordinates())
  },
})

watch([isInstallGuideOpen, guideViewMode, activeStep], () => {
  if (isInstallGuideOpen.value) void nextTick(() => updateSpotlightCoordinates())
})

onMounted(() => {
  syncTabWithDevice()
  window.addEventListener('resize', updateSpotlightCoordinates)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateSpotlightCoordinates)
})
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="opacity-0"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <div v-if="isInstallGuideOpen" class="no-print fixed inset-0 z-[70]">
        <!-- Frosted Blur Backdrop -->
        <div class="fixed inset-0 bg-black/45 backdrop-blur-md transition-opacity" @click="closeInstallGuide" />

        <!-- Dynamic Spotlight Highlight Ring pada Elemen Target (`data-pwa-spotlight`) -->
        <div
          v-if="spotlight.visible"
          aria-hidden="true"
          class="pointer-events-none fixed z-[71] border-2 border-[#ed3541] bg-white/10 shadow-[0_0_0_4px_rgba(255,255,255,0.92),0_0_32px_rgba(237,53,65,0.65)] transition-all duration-200"
          :style="{
            top: `${spotlight.top}px`,
            left: `${spotlight.left}px`,
            width: `${spotlight.width}px`,
            height: `${spotlight.height}px`,
          }"
        >
          <span class="absolute -top-6 right-0 whitespace-nowrap bg-[#ed3541] px-2 py-0.5 text-[8px] font-black tracking-[1.3px] text-white uppercase shadow-sm">
            {{ spotlight.label }}
          </span>
        </div>

        <!-- Kartu Coachmark Terang & Bersih (bg-white text-[#0b0b0b], Tanpa Scrollbar) -->
        <section
          ref="dialogRef"
          data-pwa-spotlight="coachmark-dialog"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :style="{ top: `${spotlight.cardTop}px`, right: `${spotlight.cardRight}px` }"
          class="fixed z-[72] w-[min(416px,calc(100vw-2rem))] border border-black/15 bg-white text-[#0b0b0b] shadow-[0_28px_72px_rgba(0,0,0,0.45)] transition-all duration-200"
        >
          <!-- Panah SVG Penunjuk Arah ke Elemen Spotlight di Atas -->
          <div
            v-if="spotlight.visible"
            aria-hidden="true"
            class="pointer-events-none absolute -top-[18px] z-[73] flex flex-col items-center"
            :style="{ left: `${spotlight.arrowLeftOffset - 12}px` }"
          >
            <svg width="24" height="19" viewBox="0 0 24 19" fill="none">
              <path d="M12 1L23 18H1L12 1Z" fill="#ffffff" stroke="#0b0b0b" stroke-width="1.5" />
              <circle cx="12" cy="5" r="2.5" fill="#ed3541" />
            </svg>
          </div>

          <!-- Top Bar Coachmark -->
          <header class="flex items-center justify-between gap-2 border-b border-black/10 bg-[#f6f5f2] px-4 py-2.5">
            <div class="flex items-center gap-2">
              <span class="bg-[#0b0b0b] px-2 py-0.5 text-[9px] font-black tracking-[1.3px] text-white uppercase tabular-nums">
                LANGKAH 0{{ activeStep }} / 02
              </span>
              <span class="text-[9px] font-bold tracking-[1.3px] text-[#525252] uppercase">
                {{ activeStep === 1 ? 'APLIKASI LAYAR UTAMA' : 'NOTIFIKASI ADMIN' }}
              </span>
            </div>

            <div class="flex items-center gap-2">
              <div class="flex items-center gap-1" role="group" aria-label="Navigasi langkah panduan">
                <button type="button" aria-label="Langkah 1: Pasang Aplikasi" class="h-2.5 w-2.5 cursor-pointer rounded-full border-0 p-0 transition-colors" :class="activeStep === 1 ? 'bg-[#ed3541]' : 'bg-black/20 hover:bg-black/40'" @click="goToStep(1)" />
                <button type="button" aria-label="Langkah 2: Notifikasi Admin" class="h-2.5 w-2.5 cursor-pointer rounded-full border-0 p-0 transition-colors" :class="activeStep === 2 ? 'bg-[#ed3541]' : 'bg-black/20 hover:bg-black/40'" @click="goToStep(2)" />
              </div>

              <button
                ref="closeBtnRef"
                type="button"
                aria-label="Tutup panduan singkat"
                class="inline-flex min-h-[28px] cursor-pointer items-center border border-black/15 bg-white px-2 py-0.5 text-[9px] font-bold tracking-[1px] text-[#0b0b0b] uppercase transition-colors hover:border-[#ed3541] hover:text-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                @click="closeInstallGuide"
              >
                TUTUP ✕
              </button>
            </div>
          </header>

          <!-- Isi Slide 1: Pasang Aplikasi ke Layar Utama -->
          <div v-if="activeStep === 1" class="p-4 sm:p-5">
            <div v-if="guideViewMode === 'SUMMARY'" class="border border-black/10 bg-[#f6f5f2] p-3">
              <div v-if="previewImageUrl" class="overflow-hidden border border-black/10 bg-[#0b0b0b]">
                <img :src="previewImageUrl" alt="Pratinjau aplikasi Hallopedia terpasang di perangkat" class="block h-[136px] w-full object-cover" />
              </div>

              <div v-else class="flex items-center gap-3.5 bg-[#0b0b0b] p-3.5 text-white">
                <div class="relative flex h-12 w-12 shrink-0 items-center justify-center border border-white/25 bg-[#141414] text-[20px] font-black text-white">
                  <span>H</span>
                  <span class="absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full bg-[#ed3541]" />
                  <span class="absolute -top-1.5 -right-1.5 bg-[#ed3541] px-1.5 py-0.5 text-[8px] leading-none font-black text-white">1</span>
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2 text-[9px] font-bold tracking-[1.2px] text-[#ed3541] uppercase">
                    <span>IKON LAYAR UTAMA</span>
                    <span class="bg-white/10 px-1.5 py-0.5 text-[8px] text-white">100% AMAN &amp; RINGAN</span>
                  </div>
                  <div class="mt-0.5 truncate text-[14px] font-black tracking-[-0.02em] text-white">Hallopedia Web App</div>
                  <div class="mt-0.5 text-[11px] text-[#ccc]">1-ketuk dari HP/Desktop · Hemat memori (&lt; 1 MB)</div>
                </div>
              </div>
            </div>

            <!-- In-Place Flip: 3 Langkah Cepat Sesuai Perangkat (Tanpa Akordeon Bawah) -->
            <div v-else class="border border-black/15 bg-[#f6f5f2] p-3">
              <div role="tablist" aria-label="Pilih perangkat" class="grid grid-cols-3 gap-1">
                <button
                  v-for="spec in PWA_PLATFORM_GUIDES"
                  :key="spec.id"
                  type="button"
                  role="tab"
                  :aria-selected="activePlatformTab === spec.id"
                  class="min-h-[30px] cursor-pointer border px-2 py-1 text-center text-[8.5px] font-extrabold tracking-[1px] uppercase transition-colors"
                  :class="activePlatformTab === spec.id ? 'border-[#0b0b0b] bg-[#0b0b0b] text-white' : 'border-black/15 bg-white text-[#525252] hover:text-[#0b0b0b]'"
                  @click="activePlatformTab = spec.id"
                >
                  {{ spec.id === 'IOS' ? 'IPHONE / IOS' : spec.id === 'ANDROID' ? 'ANDROID' : 'LAPTOP' }}
                </button>
              </div>

              <ol class="mt-2.5 mb-0 list-none space-y-1.5 p-0">
                <li
                  v-for="(stepText, idx) in currentGuide.steps"
                  :key="idx"
                  class="flex items-start gap-2 bg-white px-2.5 py-1.5 text-[11px] leading-[1.4] text-[#0b0b0b] shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                >
                  <span class="shrink-0 font-black text-[#ed3541] tabular-nums">0{{ idx + 1 }}</span>
                  <span>{{ stepText }}</span>
                </li>
              </ol>
            </div>

            <div class="mt-3.5">
              <h2 :id="titleId" class="m-0 text-[18px] leading-[1.2] font-black tracking-[-0.03em] text-[#0b0b0b]">
                Pasang Hallopedia di Perangkat Anda
              </h2>
              <p class="mt-1.5 mb-0 text-[12.5px] leading-[1.55] text-[#525252]">
                Buka katalog &amp; pantau pesanan iklan 1-ketuk langsung dari layar utama HP atau laptop Anda — resmi dari browser dan terenkripsi aman.
              </p>
            </div>

            <p v-if="statusNotice" role="status" class="mt-2.5 mb-0 border-l-2 border-[#ed3541] bg-[#f6f5f2] px-3 py-1.5 text-[11px] font-semibold text-[#0b0b0b]">
              {{ statusNotice }}
            </p>
          </div>

          <!-- Isi Slide 2: Notifikasi Balasan Admin -->
          <div v-else class="p-4 sm:p-5">
            <div class="border border-black/10 bg-[#0b0b0b] p-3.5 text-white">
              <div class="flex items-center justify-between gap-2 text-[9px] font-bold tracking-[1.2px] uppercase">
                <span class="flex items-center gap-1.5 text-[#ed3541]">
                  <span class="h-1.5 w-1.5 rounded-full bg-[#ed3541]" />
                  <span>CONTOH NOTIFIKASI ADMIN</span>
                </span>
                <span class="text-[#a3a3a3]">REAL-TIME</span>
              </div>
              <div class="mt-1 text-[13px] font-extrabold text-white">Jadwal Tayang &amp; Brief Dikonfirmasi</div>
              <p class="mt-0.5 mb-0 text-[11px] leading-[1.45] text-[#ccc]">
                &ldquo;Halo Kak, jadwal tayang kampanye Anda sudah dikunci. Klik ikon lonceng di atas untuk melihat rincian.&rdquo;
              </p>
            </div>

            <div class="mt-3.5">
              <h2 :id="titleId" class="m-0 text-[18px] leading-[1.2] font-black tracking-[-0.03em] text-[#0b0b0b]">
                Terima Kabar Admin Seketika
              </h2>
              <p class="mt-1.5 mb-0 text-[12.5px] leading-[1.55] text-[#525252]">
                Aktifkan notifikasi agar balasan chat Admin, konfirmasi jadwal tayang, dan pengingat pelunasan DP langsung muncul di layar perangkat Anda.
              </p>
            </div>

            <p v-if="statusNotice" role="status" class="mt-2.5 mb-0 border-l-2 border-[#ed3541] bg-[#f6f5f2] px-3 py-1.5 text-[11px] font-semibold text-[#0b0b0b]">
              {{ statusNotice }}
            </p>
          </div>

          <!-- Footer Navigasi Coachmark -->
          <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-black/10 bg-[#f6f5f2] px-4 py-3">
            <template v-if="activeStep === 1">
              <div class="flex items-center gap-1.5">
                <button v-if="!isStandalone" type="button" :disabled="isBusy" class="min-h-[38px] cursor-pointer bg-[#ed3541] px-3.5 py-2 text-[10px] font-extrabold tracking-[1.2px] text-white uppercase transition-colors hover:bg-[#0b0b0b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] disabled:opacity-60" @click="handlePrimaryInstallClick">
                  PASANG SEKARANG →
                </button>
                <button type="button" class="min-h-[38px] cursor-pointer border border-black/15 bg-white px-3 py-2 text-[10px] font-bold tracking-[1.1px] text-[#0b0b0b] uppercase transition-colors hover:border-[#0b0b0b]" @click="toggleStepsFlip">
                  {{ guideViewMode === 'STEPS' ? 'PRATINJAU' : 'CARA PASANG ?' }}
                </button>
              </div>
              <button type="button" class="min-h-[38px] cursor-pointer border-0 bg-transparent px-2 py-1.5 text-[10px] font-extrabold tracking-[1.2px] text-[#0b0b0b] uppercase transition-colors hover:text-[#ed3541]" @click="goToStep(2)">
                LANJUT (2/2) →
              </button>
            </template>

            <template v-else>
              <button type="button" class="min-h-[38px] cursor-pointer border border-black/15 bg-white px-3 py-2 text-[10px] font-bold tracking-[1.1px] text-[#0b0b0b] uppercase transition-colors hover:border-[#0b0b0b]" @click="goToStep(1)">
                ← KEMBALI
              </button>
              <div class="flex items-center gap-1.5">
                <button type="button" :disabled="isBusy" class="min-h-[38px] cursor-pointer bg-[#ed3541] px-3.5 py-2 text-[10px] font-extrabold tracking-[1.2px] text-white uppercase transition-colors hover:bg-[#0b0b0b] disabled:opacity-60" @click="handleNotificationAction">
                  {{ notificationPermission === 'granted' ? 'TES NOTIFIKASI' : 'AKTIFKAN NOTIFIKASI' }}
                </button>
                <button type="button" class="min-h-[38px] cursor-pointer bg-[#0b0b0b] px-3.5 py-2 text-[10px] font-extrabold tracking-[1.2px] text-white uppercase transition-colors hover:bg-[#ed3541]" @click="closeInstallGuide">
                  SELESAI ✓
                </button>
              </div>
            </template>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
