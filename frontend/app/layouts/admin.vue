<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareMore,
  Moon,
  ShieldCheck,
  Sun,
} from '@lucide/vue'
import AdminMobileNavDrawer from '~/components/admin/AdminMobileNavDrawer.vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { useAdminPortal } from '~/composables/useAdminPortal'
import { useAdminPreferences } from '~/composables/useAdminPreferences'
import { useCatalogData } from '~/composables/useCatalogData'
import { useChatTyping } from '~/composables/useChatTyping'
import { useRealtimeEvents } from '~/composables/useRealtimeEvents'
import { useWebPush } from '~/composables/useWebPush'

const route = useRoute()
const { currentAdmin, isAuthenticatedAdmin, isAdminAuthHydrated, hydrateAdminAuth, logoutAdmin } = useAdminAuth()
const {
  totalInboxAttentionCount,
  globalAnalytics,
  hydrateAdminOrders,
  fetchAdminAnalytics,
  syncExpiredOrders,
  applyAdminRealtimeChatMessage,
  applyAdminRealtimeChatRead,
  applyAdminRealtimeInquiry,
  applyAdminRealtimeInquiryMessage,
  applyAdminRealtimeInquiryRead,
} = useAdminPortal()
const { recordRemoteTyping } = useChatTyping()
const { subscribeRealtimeEvents } = useRealtimeEvents()
const { syncWebPushSubscription } = useWebPush()
const {
  adminTheme,
  isDark,
  isSidebarCollapsed,
  hydrateAdminPreferences,
  toggleAdminTheme,
  toggleSidebarCollapsed,
} = useAdminPreferences()
const { loadAdminCatalog } = useCatalogData()

const isMobileNavOpen = ref(false)
let syncTimer: ReturnType<typeof setInterval> | null = null
let stopAdminRealtime: (() => void) | null = null

const ordersQueueAttentionCount = computed(
  () => globalAnalytics.value.pendingInvoiceCount + globalAnalytics.value.needsScheduleCount,
)

const adminNavItems = computed(() => [
  { number: '01', label: 'Ringkasan', fullLabel: 'Ringkasan & Analitik', to: '/admin', icon: LayoutDashboard, badge: 0, isActive: route.path === '/admin' },
  { number: '02', label: 'Pesanan', fullLabel: 'Manajemen Pesanan', to: '/admin/orders', icon: ClipboardList, badge: ordersQueueAttentionCount.value, isActive: route.path.startsWith('/admin/orders') },
  { number: '03', label: 'Inbox Chat', fullLabel: 'Inbox Live Chat', to: '/admin/conversations', icon: MessageSquareMore, badge: totalInboxAttentionCount.value, isActive: route.path.startsWith('/admin/conversations') },
  { number: '04', label: 'Jadwal', fullLabel: 'Agenda Jadwal WITA', to: '/admin/schedules', icon: CalendarDays, badge: globalAnalytics.value.needsScheduleCount, isActive: route.path.startsWith('/admin/schedules') },
  { number: '05', label: 'Katalog', fullLabel: 'Kelola Katalog', to: '/admin/catalog', icon: Layers, badge: 0, isActive: route.path.startsWith('/admin/catalog') },
])

const activeSectionTitle = computed(() => {
  if (route.path.startsWith('/admin/orders/')) return 'Detail & Eksekusi Pesanan'
  if (route.path.startsWith('/admin/orders')) return 'Manajemen Pesanan'
  if (route.path.startsWith('/admin/conversations')) return 'Inbox Live Chat & Katalog'
  if (route.path.startsWith('/admin/schedules')) return 'Agenda Jadwal WITA'
  if (route.path.startsWith('/admin/catalog')) return 'Kelola Katalog & Tarif'
  if (route.path.startsWith('/admin/profile')) return 'Profil & Keamanan Admin'
  return 'Ringkasan Operasional'
})

const adminInitials = computed(() => {
  const name = currentAdmin.value?.fullName ?? 'Admin'
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'AD'
})

onMounted(async () => {
  hydrateAdminPreferences()
  await hydrateAdminAuth()
  if (!isAuthenticatedAdmin.value) {
    await navigateTo({ path: '/admin/login', query: { redirect: route.fullPath } })
    return
  }

  await loadAdminCatalog()
  await Promise.all([hydrateAdminOrders(true), fetchAdminAnalytics('ALL')])
  syncExpiredOrders()
  stopAdminRealtime = subscribeRealtimeEvents({
    onChatMessage: applyAdminRealtimeChatMessage,
    onChatRead: applyAdminRealtimeChatRead,
    onChatTyping: recordRemoteTyping,
    onInquiryCreated: applyAdminRealtimeInquiry,
    onInquiryMessage: applyAdminRealtimeInquiryMessage,
    onInquiryRead: applyAdminRealtimeInquiryRead,
    onInquiryResolved: applyAdminRealtimeInquiry,
  })
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    void syncWebPushSubscription()
  }
  syncTimer = setInterval(() => {
    syncExpiredOrders()
  }, 60_000)
})

onBeforeUnmount(() => {
  if (syncTimer) clearInterval(syncTimer)
  stopAdminRealtime?.()
  stopAdminRealtime = null
})

async function handleLogout() {
  isMobileNavOpen.value = false
  await logoutAdmin()
  await navigateTo('/admin/login')
}
</script>

<template>
  <div
    v-if="!isAdminAuthHydrated || !isAuthenticatedAdmin"
    :data-admin-theme="adminTheme"
    class="admin-theme-root flex min-h-screen items-center justify-center bg-[#0d0d0f] px-6 text-white"
  >
    <main id="main-content" class="rounded-2xl border border-white/10 bg-[#161619] px-8 py-7 text-center shadow-sm">
      <div class="text-[18px] font-black tracking-[-1px] text-white">
        HALLOPEDIA<span class="text-[#ed3541]">.</span>
      </div>
      <p class="mt-2 mb-0 text-[12px] font-semibold text-[#a6a6b0]">
        Memverifikasi sesi Admin operasional...
      </p>
    </main>
  </div>

  <div
    v-else
    :data-admin-theme="adminTheme"
    class="admin-theme-root min-h-screen bg-[var(--adm-canvas)] text-[var(--adm-text)] transition-colors duration-200 lg:flex"
  >
    <!-- Collapsible Obsidian Sidebar Rail (Desktop) -->
    <aside
      class="no-print relative hidden shrink-0 flex-col justify-between border-r border-[var(--adm-rail-border)] bg-[var(--adm-rail-bg)] text-white transition-[width] duration-300 ease-out lg:sticky lg:top-0 lg:z-40 lg:flex lg:h-screen"
      :class="isSidebarCollapsed ? 'w-[80px]' : 'w-[254px]'"
      aria-label="Navigasi operasional Admin"
    >
      <!-- Floating Circular Collapse Toggle -->
      <button
        type="button"
        :aria-label="isSidebarCollapsed ? 'Perlebar sidebar Admin' : 'Ciutkan sidebar Admin'"
        :aria-expanded="!isSidebarCollapsed"
        class="absolute top-[54px] -right-3.5 z-40 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)] shadow-sm transition-colors hover:border-[#ed3541] hover:text-[#c81e2b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        @click="toggleSidebarCollapsed"
      >
        <ChevronRight v-if="isSidebarCollapsed" class="h-3.5 w-3.5" :stroke-width="2.4" aria-hidden="true" />
        <ChevronLeft v-else class="h-3.5 w-3.5" :stroke-width="2.4" aria-hidden="true" />
      </button>

      <div class="p-4" :class="isSidebarCollapsed ? 'px-3 pt-5' : 'p-5'">
        <NuxtLink
          to="/admin"
          class="flex items-center gap-2 text-white no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ed3541]"
          :class="isSidebarCollapsed ? 'justify-center' : ''"
          aria-label="Hallopedia Admin Beranda"
        >
          <span v-if="isSidebarCollapsed" class="text-[22px] font-black tracking-[-1.5px]">
            H<span class="text-[#ed3541]">.</span>
          </span>
          <span v-else class="text-[21px] font-black tracking-[-1.4px]">
            HALLOPEDIA<span class="text-[#ed3541]">.</span>
          </span>
        </NuxtLink>

        <div
          v-if="!isSidebarCollapsed"
          class="mt-2 inline-flex items-center gap-1.5 text-[9px] font-bold tracking-[1.7px] text-[#a6a6b0] uppercase"
        >
          <ShieldCheck class="h-3.5 w-3.5 text-[#ff6b74]" :stroke-width="2" aria-hidden="true" />
          <span>ADMIN OPERASIONAL</span>
        </div>

        <nav class="mt-7 space-y-1.5" aria-label="Menu utama Admin">
          <NuxtLink
            v-for="item in adminNavItems"
            :key="item.to"
            :to="item.to"
            :title="isSidebarCollapsed ? item.fullLabel : undefined"
            class="group relative flex min-h-[46px] items-center rounded-xl text-[12px] font-semibold no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            :class="[
              isSidebarCollapsed ? 'justify-center px-0' : 'justify-between gap-2.5 px-3.5',
              item.isActive
                ? 'bg-[var(--adm-rail-surface)] text-white'
                : 'text-[#b8b8c2] hover:bg-white/[0.06] hover:text-white',
            ]"
          >
            <span
              v-if="item.isActive"
              class="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full bg-[#ed3541]"
              aria-hidden="true"
            />
            <span class="flex items-center gap-3">
              <component
                :is="item.icon"
                class="h-[18px] w-[18px] shrink-0 transition-colors"
                :class="item.isActive ? 'text-[#ff6b74]' : 'text-[#9a9aa4] group-hover:text-white'"
                :stroke-width="1.9"
                aria-hidden="true"
              />
              <span v-if="!isSidebarCollapsed" class="truncate">{{ item.fullLabel }}</span>
            </span>

            <span
              v-if="item.badge > 0 && !isSidebarCollapsed"
              class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums"
            >
              {{ item.badge }}
            </span>
            <span
              v-else-if="item.badge > 0 && isSidebarCollapsed"
              class="absolute top-2 right-2.5 h-2 w-2 rounded-full bg-[#ed3541]"
              aria-hidden="true"
            />
          </NuxtLink>
        </nav>
      </div>

      <div class="border-t border-[var(--adm-rail-border)] p-4">
        <NuxtLink
          v-if="currentAdmin && !isSidebarCollapsed"
          to="/admin/profile"
          class="mb-3.5 block rounded-xl border border-transparent bg-white/[0.04] px-3 py-2.5 no-underline transition-colors hover:border-[#ed3541]/60 hover:bg-white/[0.08]"
          :class="route.path.startsWith('/admin/profile') ? 'border-[#ed3541]/60 bg-white/[0.08]' : ''"
        >
          <div class="truncate text-[12px] font-bold text-white">{{ currentAdmin.fullName }}</div>
          <div class="truncate text-[11px] text-[#a6a6b0]">{{ currentAdmin.email }}</div>
        </NuxtLink>

        <div class="flex flex-col gap-1.5">
          <NuxtLink
            to="/"
            :title="isSidebarCollapsed ? 'Lihat Storefront' : undefined"
            class="group inline-flex min-h-[40px] items-center rounded-xl border border-white/10 px-3 text-[11px] font-semibold text-[#ccc] no-underline transition-colors hover:border-white/30 hover:bg-white/[0.05] hover:text-white"
            :class="isSidebarCollapsed ? 'justify-center px-0' : 'justify-between'"
          >
            <span v-if="!isSidebarCollapsed">Storefront</span>
            <ExternalLink class="h-4 w-4 shrink-0" :stroke-width="1.85" aria-hidden="true" />
          </NuxtLink>

          <button
            type="button"
            :title="isSidebarCollapsed ? 'Keluar Admin' : undefined"
            class="group inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[11px] font-semibold text-[#ccc] transition-colors hover:border-[#ed3541] hover:text-white"
            :class="isSidebarCollapsed ? 'justify-center px-0' : 'justify-between'"
            @click="handleLogout"
          >
            <span v-if="!isSidebarCollapsed">Keluar Admin</span>
            <LogOut class="h-4 w-4 shrink-0" :stroke-width="1.85" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>

    <!-- Main Content Column -->
    <div class="flex min-w-0 flex-1 flex-col">
      <header class="no-print sticky top-0 z-30 flex min-h-[68px] items-center justify-between gap-3 border-b border-[var(--adm-border)] bg-[var(--adm-header-bg)] px-4 py-3 backdrop-blur-md sm:px-6 lg:px-8">
        <div class="flex min-w-0 items-center gap-3">
          <button
            type="button"
            class="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3 text-[11px] font-bold text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] lg:hidden"
            aria-label="Buka menu navigasi Admin"
            :aria-expanded="isMobileNavOpen"
            @click="isMobileNavOpen = true"
          >
            <Menu class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>Menu</span>
          </button>
          <div class="flex min-w-0 items-center gap-2 text-[11px] font-semibold">
            <span class="hidden text-[var(--adm-text-muted)] sm:inline">Hallopedia Admin</span>
            <span class="hidden text-[var(--adm-text-muted)] opacity-50 sm:inline" aria-hidden="true">/</span>
            <span class="truncate font-bold text-[var(--adm-text)]">{{ activeSectionTitle }}</span>
          </div>
        </div>

        <!-- Top-Right Modern Utility Icon Bar (Foundra-inspired) -->
        <div class="flex items-center gap-2">
          <NuxtLink
            to="/admin/orders"
            aria-label="Buka antrean manajemen pesanan"
            class="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text)] no-underline transition-colors hover:border-[var(--adm-border-strong)] hover:bg-[var(--adm-surface-muted)]"
          >
            <ClipboardList class="h-[18px] w-[18px]" :stroke-width="1.85" aria-hidden="true" />
            <span
              v-if="ordersQueueAttentionCount > 0"
              class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#ed3541]"
              aria-hidden="true"
            />
          </NuxtLink>

          <NuxtLink
            to="/admin/conversations"
            :aria-label="totalInboxAttentionCount > 0 ? `Buka Inbox Live Chat, ${totalInboxAttentionCount} perlu balasan` : 'Buka Inbox Live Chat'"
            class="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text)] no-underline transition-colors hover:border-[var(--adm-border-strong)] hover:bg-[var(--adm-surface-muted)]"
          >
            <Bell class="h-[18px] w-[18px]" :stroke-width="1.85" aria-hidden="true" />
            <span
              v-if="totalInboxAttentionCount > 0"
              class="absolute -top-0.5 -right-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#c81e2b] px-1 py-0.5 text-[9px] leading-none font-black text-white tabular-nums"
            >
              {{ totalInboxAttentionCount > 9 ? '9+' : totalInboxAttentionCount }}
            </span>
          </NuxtLink>

          <button
            type="button"
            :aria-label="isDark ? 'Ubah ke Mode Terang' : 'Ubah ke Mode Gelap'"
            :aria-pressed="isDark"
            class="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text)] transition-colors hover:border-[var(--adm-border-strong)] hover:bg-[var(--adm-surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            @click="toggleAdminTheme($event)"
          >
            <Sun v-if="isDark" class="h-[18px] w-[18px] text-amber-300" :stroke-width="2" aria-hidden="true" />
            <Moon v-else class="h-[18px] w-[18px]" :stroke-width="1.9" aria-hidden="true" />
          </button>

          <NuxtLink
            v-if="currentAdmin"
            to="/admin/profile"
            aria-label="Buka profil dan keamanan Admin"
            class="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-2 rounded-full border px-1.5 py-1 no-underline transition-colors max-lg:min-h-[44px] max-lg:min-w-[44px] sm:pr-3.5"
            :class="route.path.startsWith('/admin/profile') ? 'border-[#ed3541] bg-[var(--adm-accent-soft)]' : 'border-[var(--adm-border)] bg-[var(--adm-surface)] hover:border-[var(--adm-border-strong)] hover:bg-[var(--adm-surface-muted)]'"
          >
            <span class="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] text-[10px] font-black text-[var(--adm-code-text)]">{{ adminInitials }}</span>
            <span class="hidden text-[11px] font-bold text-[var(--adm-text)] sm:inline">{{ currentAdmin.fullName }}</span>
          </NuxtLink>
        </div>
      </header>

      <main id="main-content" class="min-w-0 flex-1 overflow-x-clip px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
        <div class="mx-auto max-w-[1380px]">
          <slot />
        </div>
      </main>
    </div>

    <AdminMobileNavDrawer
      :is-open="isMobileNavOpen"
      :nav-items="adminNavItems"
      @close="isMobileNavOpen = false"
      @logout="handleLogout"
    />
  </div>
</template>
