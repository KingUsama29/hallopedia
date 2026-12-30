<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { ClipboardList, LayoutGrid, LogIn, LogOut, UserCircle2, UserPlus } from '@lucide/vue'
import NotificationBell from '~/components/portal/NotificationBell.vue'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { useChatTyping } from '~/composables/useChatTyping'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { useRealtimeEvents } from '~/composables/useRealtimeEvents'
import { useWebPush } from '~/composables/useWebPush'

const route = useRoute()
const { currentCustomer, isAuthHydrated, hydrateAuth, logoutCustomer } = useCustomerAuth()
const { applyIncomingChatMessage, applyIncomingChatRead } = useOrderPortal()
const {
  applyRealtimeInquiryMessage,
  applyRealtimeInquiryRead,
  applyRealtimeInquiryResolved,
} = useAssistantWidget()
const { recordRemoteTyping } = useChatTyping()
const { subscribeRealtimeEvents } = useRealtimeEvents()
const { syncWebPushSubscription } = useWebPush()

let stopRealtime: (() => void) | null = null

function attachRealtimeIfAuthenticated() {
  if (!currentCustomer.value) {
    stopRealtime?.()
    stopRealtime = null
    return
  }
  if (!stopRealtime) {
    stopRealtime = subscribeRealtimeEvents({
      onChatMessage: applyIncomingChatMessage,
      onChatRead: applyIncomingChatRead,
      onChatTyping: recordRemoteTyping,
      onInquiryMessage: applyRealtimeInquiryMessage,
      onInquiryRead: applyRealtimeInquiryRead,
      onInquiryResolved: (payload) => applyRealtimeInquiryResolved(payload.inquiry),
    })
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    void syncWebPushSubscription()
  }
}

watch(
  () => currentCustomer.value?.id ?? null,
  () => {
    attachRealtimeIfAuthenticated()
  },
)

onMounted(async () => {
  await hydrateAuth()
  attachRealtimeIfAuthenticated()
})

onBeforeUnmount(() => {
  stopRealtime?.()
  stopRealtime = null
})

async function handleLogout() {
  await logoutCustomer()
  if (route.path.startsWith('/checkout') || route.path.startsWith('/dashboard')) {
    await navigateTo('/login')
  }
}
</script>

<template>
  <header class="no-print sticky top-0 z-30 w-full border-b border-white/10 bg-[#0b0b0b]/95 text-white backdrop-blur-md">
    <div class="mx-auto flex min-h-[72px] max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-[5%] py-2.5 sm:px-[6%]">
      <div class="flex items-center gap-4">
        <NuxtLink
          to="/"
          class="text-[20px] font-black tracking-[-1.2px] text-white no-underline sm:text-[22px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ed3541]"
          aria-label="Hallopedia, kembali ke beranda"
        >
          HALLOPEDIA<span class="text-[#ed3541]">.</span>
        </NuxtLink>

        <span class="hidden items-center gap-2 border-l border-white/15 pl-4 text-[12px] font-medium text-[#b8b8c0] lg:inline-flex">
          <span class="h-1.5 w-1.5 rounded-full bg-[#ed3541]" aria-hidden="true"></span>
          <span>Portal Pemesanan Pelanggan</span>
        </span>
      </div>

      <nav data-pwa-spotlight="nav-actions" class="flex flex-wrap items-center gap-1.5 sm:gap-3" aria-label="Navigasi portal pelanggan">
        <NuxtLink
          to="/#katalog"
          class="hidden min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold text-[#d4d4dc] no-underline transition-colors hover:bg-white/10 hover:text-white sm:inline-flex focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        >
          <LayoutGrid class="h-4 w-4 text-[#a6a6b0]" :stroke-width="2" aria-hidden="true" />
          <span>Katalog</span>
        </NuxtLink>

        <template v-if="isAuthHydrated && currentCustomer">
          <NuxtLink
            to="/dashboard/orders"
            class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-2.5 text-[12px] font-bold whitespace-nowrap no-underline transition-colors sm:px-3.5 max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            :class="
              route.path.startsWith('/dashboard/orders')
                ? 'bg-white/15 text-white ring-1 ring-white/20'
                : 'text-[#e5e5ea] hover:bg-white/10 hover:text-white'
            "
          >
            <ClipboardList
              class="h-4 w-4"
              :class="route.path.startsWith('/dashboard/orders') ? 'text-[#ff6b74]' : 'text-[#a6a6b0]'"
              :stroke-width="2"
              aria-hidden="true"
            />
            <span class="hidden sm:inline">Pesanan Saya</span>
            <span class="sm:hidden">Pesanan</span>
          </NuxtLink>

          <NotificationBell />

          <NuxtLink
            to="/dashboard/profile"
            aria-label="Buka profil dan keamanan akun"
            class="inline-flex min-h-[40px] max-w-[190px] items-center gap-1.5 truncate rounded-full border px-2.5 py-1.5 text-[12px] font-semibold no-underline transition-colors sm:px-3 max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            :class="
              route.path === '/dashboard/profile'
                ? 'border-[#ed3541]/60 bg-white/15 text-white'
                : 'border-white/15 bg-white/[0.06] text-[#d4d4dc] hover:border-white/35 hover:bg-white/10 hover:text-white'
            "
          >
            <UserCircle2
              class="h-4 w-4 shrink-0"
              :class="route.path === '/dashboard/profile' ? 'text-[#ff6b74]' : 'text-[#a6a6b0]'"
              :stroke-width="2"
              aria-hidden="true"
            />
            <span class="hidden truncate md:inline">{{ currentCustomer.brandName }}</span>
            <span class="md:hidden">Profil</span>
          </NuxtLink>

          <button
            type="button"
            class="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[12px] font-bold text-[#e5e5ea] transition-colors hover:border-[#ed3541] hover:bg-[#c81e2b] hover:text-white sm:px-3.5 max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            @click="handleLogout"
          >
            <LogOut class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </template>

        <template v-else-if="isAuthHydrated">
          <NuxtLink
            to="/login"
            class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-bold whitespace-nowrap no-underline transition-colors max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            :class="route.path === '/login' ? 'bg-white/15 text-white' : 'text-[#e5e5ea] hover:bg-white/10 hover:text-white'"
          >
            <LogIn class="h-4 w-4 text-[#a6a6b0]" :stroke-width="2" aria-hidden="true" />
            <span>Masuk</span>
          </NuxtLink>
          <NuxtLink
            to="/register"
            class="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[#c81e2b] px-4 py-1.5 text-[12px] font-bold whitespace-nowrap text-white no-underline transition-colors hover:bg-[#ed3541] max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <UserPlus class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Daftar Akun</span>
          </NuxtLink>
        </template>
      </nav>
    </div>
  </header>
</template>
