<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Bell, BellRing, CheckCircle2, Download, HelpCircle, Smartphone } from '@lucide/vue'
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
    class="no-print mt-6 rounded-2xl border border-white/12 border-t-2 border-t-[#ed3541] bg-[#0b0b0b] px-5 py-4.5 text-white shadow-[0_8px_24px_rgba(11,11,11,0.14)] sm:px-6"
  >
    <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span class="inline-flex items-center gap-1.5 text-[#ff6b74]">
            <Smartphone class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Aplikasi Web (PWA) &amp; Notifikasi</span>
          </span>
          <span
            v-if="isStandalone"
            class="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300"
          >
            <CheckCircle2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Terpasang di Perangkat</span>
          </span>
          <span v-else class="rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-[#e5e5ea]">
            Bisa Dipasang di HP &amp; Laptop
          </span>
          <span
            v-if="notificationPermission === 'granted'"
            class="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300"
          >
            <Bell class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
            <span>Notifikasi Aktif</span>
          </span>
        </div>

        <p class="mt-2 mb-0 text-[13px] leading-[1.6] text-[#d4d4dc]">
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

        <p v-if="feedbackText" role="status" class="mt-2 mb-0 text-[12px] font-semibold text-[#ff8a92]">
          {{ feedbackText }}
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2.5">
        <button
          v-if="!isStandalone"
          data-pwa-spotlight="install-cta"
          type="button"
          :disabled="isWorking"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[12px] font-extrabold text-[#0b0b0b] transition-colors hover:bg-[#ed3541] hover:text-white disabled:opacity-60 max-lg:min-h-[44px]"
          @click="handleInstallApp"
        >
          <Download class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
          <span>PASANG APLIKASI</span>
        </button>

        <button
          v-if="notificationPermission === 'default'"
          type="button"
          :disabled="isWorking"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full bg-[#c81e2b] px-4 py-2 text-[12px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:opacity-60 max-lg:min-h-[44px]"
          @click="handleEnableNotifications"
        >
          <BellRing class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Aktifkan Notifikasi</span>
        </button>

        <button
          v-else-if="notificationPermission === 'granted'"
          type="button"
          :disabled="isWorking"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-4 py-2 text-[12px] font-bold text-white transition-colors hover:border-[#ed3541] hover:bg-white/15 disabled:opacity-60 max-lg:min-h-[44px]"
          @click="handleSendPreviewNotification"
        >
          <Bell class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Uji Notifikasi</span>
        </button>

        <button
          type="button"
          class="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-[12px] font-semibold text-[#d4d4dc] transition-colors hover:border-white/40 hover:text-white max-lg:min-h-[44px]"
          @click="openInstallGuide('SUMMARY')"
        >
          <HelpCircle class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Info &amp; Cara Pasang</span>
        </button>
      </div>
    </div>
  </section>
</template>
