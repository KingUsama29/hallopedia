<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { usePwaStatus } from '~/composables/usePwaStatus'
import { useWebPush } from '~/composables/useWebPush'

const { totalUnreadMessages } = useOrderPortal()
const { syncWebPushSubscription } = useWebPush()
const {
  isStandalone,
  detectedPlatform,
  notificationPermission,
  refreshNotificationPermission,
  openInstallGuide,
  triggerSmartInstall,
  requestNotificationPermission,
  sendPreviewBrowserNotification,
} = usePwaStatus()

const feedbackText = ref('')
const isWorking = ref(false)

onMounted(() => {
  refreshNotificationPermission()
  if (notificationPermission.value === 'granted') {
    void syncWebPushSubscription()
  }
})

async function handleEnableNotifications() {
  isWorking.value = true
  feedbackText.value = ''
  const result = await requestNotificationPermission()
  if (result === 'granted') {
    const syncRes = await syncWebPushSubscription()
    feedbackText.value = syncRes.ok
      ? syncRes.message
      : 'Notifikasi browser diaktifkan untuk pembaruan pesanan.'
  } else if (result === 'denied') {
    feedbackText.value = 'Izin notifikasi ditolak browser. Anda tetap menerima pembaruan lewat ikon lonceng.'
  }
  isWorking.value = false
}

async function handleSendPreviewNotification() {
  isWorking.value = true
  feedbackText.value = ''
  const sent = await sendPreviewBrowserNotification({
    title: 'Hallopedia — Pembaruan Pesanan',
    body:
      totalUnreadMessages.value > 0
        ? `Anda memiliki ${totalUnreadMessages.value} pesan Admin yang belum dibaca.`
        : 'Notifikasi perangkat dan lencana pesanan siap menerima balasan Admin.',
    unreadCount: totalUnreadMessages.value,
  })
  isWorking.value = false
  feedbackText.value = sent
    ? 'Pratinjau notifikasi dikirim ke perangkat ini.'
    : 'Izin notifikasi belum aktif di browser ini.'
}

async function handleInstallApp() {
  isWorking.value = true
  feedbackText.value = ''
  const outcome = await triggerSmartInstall()
  isWorking.value = false
  if (outcome === 'accepted') {
    feedbackText.value = 'Aplikasi Hallopedia sedang dipasang di perangkat Anda.'
  }
}
</script>

<template>
  <section
    aria-label="Status Aplikasi PWA dan Notifikasi Browser"
    class="no-print mt-6 border border-black/15 bg-[#0b0b0b] px-5 py-4 text-white"
  >
    <div class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2 text-[9px] font-bold tracking-[1.6px] text-[#a3a3a3] uppercase">
          <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
          <span>APLIKASI WEB (PWA) &amp; NOTIFIKASI</span>
          <span v-if="isStandalone" class="bg-[#ed3541] px-2 py-0.5 text-white">
            TERPASANG DI PERANGKAT
          </span>
          <span v-else class="border border-[#292929] bg-[#141414] px-2 py-0.5 text-white">
            BISA DIPASANG DI HP &amp; LAPTOP
          </span>
          <span
            v-if="notificationPermission === 'granted'"
            class="border border-[#292929] bg-[#141414] px-2 py-0.5 text-[#ccc]"
          >
            NOTIFIKASI AKTIF
          </span>
          <span v-else class="border border-[#292929] bg-[#141414] px-2 py-0.5 text-[#ccc]">
            NOTIFIKASI BALASAN ADMIN
          </span>
        </div>

        <p class="mt-2 mb-0 text-[12px] leading-[1.55] text-[#ccc]">
          <template v-if="notificationPermission === 'granted'">
            Notifikasi browser aktif. Balasan Admin dan konfirmasi jadwal dapat muncul langsung di perangkat Anda.
          </template>
          <template v-else-if="detectedPlatform === 'IOS' && !isStandalone">
            Menggunakan iPhone atau iPad? Pasang Hallopedia ke Layar Utama Safari terlebih dahulu agar notifikasi balasan Admin &amp; jadwal tayang dapat aktif.
          </template>
          <template v-else-if="notificationPermission === 'denied'">
            Izin notifikasi saat ini diblokir di pengaturan browser. Anda tetap dapat memantau pesan Admin melalui ikon lonceng di atas.
          </template>
          <template v-else>
            Pasang Hallopedia ke Layar Utama HP atau laptop dan aktifkan notifikasi agar balasan Admin serta status pelunasan DP segera terlihat.
          </template>
        </p>

        <p v-if="feedbackText" role="status" class="mt-1.5 mb-0 text-[11px] font-semibold text-[#ed3541]">
          {{ feedbackText }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <button
          v-if="!isStandalone"
          data-pwa-spotlight="install-cta"
          type="button"
          :disabled="isWorking"
          class="min-h-[44px] cursor-pointer border border-white/30 bg-white px-4 py-2 text-[10px] font-extrabold tracking-[1.3px] text-[#0b0b0b] uppercase transition-colors hover:bg-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
          @click="handleInstallApp"
        >
          PASANG APLIKASI →
        </button>

        <button
          v-if="notificationPermission === 'default'"
          type="button"
          :disabled="isWorking"
          class="min-h-[44px] cursor-pointer bg-[#c81e2b] px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-white uppercase transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
          @click="handleEnableNotifications"
        >
          AKTIFKAN NOTIFIKASI BROWSER
        </button>

        <button
          v-else-if="notificationPermission === 'granted'"
          type="button"
          :disabled="isWorking"
          class="min-h-[44px] cursor-pointer border border-[#292929] bg-[#141414] px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-white uppercase transition-colors hover:border-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] disabled:opacity-60"
          @click="handleSendPreviewNotification"
        >
          KIRIM PRATINJAU NOTIFIKASI
        </button>

        <button
          type="button"
          class="min-h-[44px] cursor-pointer border border-[#292929] bg-[#141414] px-3.5 py-2 text-[10px] font-bold tracking-[1.2px] text-[#ccc] uppercase transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
          @click="openInstallGuide('SUMMARY')"
        >
          INFO &amp; CARA PASANG ?
        </button>
      </div>
    </div>
  </section>
</template>
