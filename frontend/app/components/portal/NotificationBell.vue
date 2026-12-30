<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowRight, Bell, BellRing, MessageSquareMore, Smartphone, X } from '@lucide/vue'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { usePwaStatus } from '~/composables/usePwaStatus'
import { countOrderUnreadAdmin } from '~/data/order-dashboard'
import { formatShortDateTime } from '~/data/orders'

interface UnreadOrderNotification {
  orderId: string
  orderCode: string
  sourceName: string
  unreadCount: number
  latestText: string
  latestSentAt: string
}

const route = useRoute()
const panelId = `notif-popover-${useId()}`
const { currentCustomer, hydrateAuth } = useCustomerAuth()
const { customerOrders, totalUnreadMessages, hydrateOrders } = useOrderPortal()
const {
  notificationPermission,
  refreshNotificationPermission,
  requestNotificationPermission,
  openInstallGuide,
} = usePwaStatus()

const isOpen = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const closeButtonRef = ref<HTMLButtonElement | null>(null)
const popoverTopPx = ref(78)
const popoverRightPx = ref(16)

const { suppressNextFocusRestore } = useModalAccessibility({
  isOpen,
  panelRef,
  initialFocusRef: closeButtonRef,
  onClose: () => closePopover(true),
})

const unreadNotifications = computed<UnreadOrderNotification[]>(() => {
  const items: UnreadOrderNotification[] = []
  for (const order of customerOrders.value) {
    const unreadCount = countOrderUnreadAdmin(order)
    if (unreadCount === 0) continue
    const unreadMsgs = order.messages.filter((m) => m.senderRole === 'ADMIN' && !m.readByCustomer)
    const latest = unreadMsgs[unreadMsgs.length - 1]!
    items.push({
      orderId: order.id,
      orderCode: order.orderCode,
      sourceName: order.sourceName,
      unreadCount,
      latestText: latest.text,
      latestSentAt: latest.sentAt,
    })
  }
  return items.sort((a, b) => Date.parse(b.latestSentAt) - Date.parse(a.latestSentAt))
})

function updatePopoverAnchor() {
  if (!import.meta.client || !triggerRef.value) return
  const rect = triggerRef.value.getBoundingClientRect()
  const vw = window.innerWidth
  const margin = 16
  const panelWidth = Math.min(370, Math.max(250, vw - margin * 2))
  const rawRight = Math.round(vw - rect.right)
  const maxRight = Math.max(margin, vw - panelWidth - margin)
  popoverTopPx.value = Math.max(12, Math.round(rect.bottom + 8))
  popoverRightPx.value = Math.min(Math.max(margin, rawRight), maxRight)
}

function closePopover(restoreFocus: boolean = false) {
  if (!isOpen.value) return
  if (!restoreFocus) {
    suppressNextFocusRestore()
  }
  isOpen.value = false
}

function openPopover() {
  if (currentCustomer.value) {
    void hydrateOrders()
  }
  updatePopoverAnchor()
  isOpen.value = true
}

function togglePopover() {
  if (isOpen.value) {
    closePopover(true)
  } else {
    openPopover()
  }
}

async function openNotificationOrder(orderId: string) {
  closePopover(false)
  await navigateTo(`/dashboard/orders/${orderId}`)
}

async function openAllOrders() {
  closePopover(false)
  await navigateTo('/dashboard/orders')
}

async function handleOpenPwaGuide() {
  closePopover(false)
  await nextTick()
  openInstallGuide('SUMMARY')
}

function handleWindowResize() {
  if (isOpen.value) updatePopoverAnchor()
}

watch(
  () => route.fullPath,
  () => closePopover(false),
)

onMounted(async () => {
  await hydrateAuth()
  if (currentCustomer.value) {
    void hydrateOrders()
  }
  refreshNotificationPermission()
  window.addEventListener('resize', handleWindowResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleWindowResize)
})
</script>

<template>
  <div data-pwa-spotlight="notif-bell" class="inline-flex shrink-0 items-center">
    <button
      ref="triggerRef"
      type="button"
      :aria-expanded="isOpen"
      :aria-controls="panelId"
      :aria-label="
        totalUnreadMessages > 0
          ? `Notifikasi pesan Admin, ${totalUnreadMessages} belum dibaca`
          : 'Notifikasi pesan Admin'
      "
      class="relative inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-[#e5e5ea] transition-colors hover:border-[#ed3541] hover:bg-white/15 hover:text-white max-lg:min-h-[44px] max-lg:min-w-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
      :class="isOpen ? 'border-[#ed3541] bg-white/15 text-white' : ''"
      @click="togglePopover"
    >
      <Bell class="h-[18px] w-[18px]" :stroke-width="2" aria-hidden="true" />
      <span
        v-if="totalUnreadMessages > 0"
        class="absolute -top-1 -right-1 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#ed3541] px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-white shadow-sm tabular-nums"
      >
        {{ totalUnreadMessages > 99 ? '99+' : totalUnreadMessages }}
      </span>
    </button>

    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
        enter-from-class="-translate-y-1 opacity-0"
        leave-active-class="transition duration-100 ease-in motion-reduce:transition-none"
        leave-to-class="-translate-y-1 opacity-0"
      >
        <div
          v-if="isOpen"
          class="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]"
          @click.self="closePopover(true)"
        >
          <section
            :id="panelId"
            ref="panelRef"
            role="dialog"
            aria-modal="true"
            aria-label="Notifikasi pesan Admin"
            data-lenis-prevent
            :style="{ top: `${popoverTopPx}px`, right: `${popoverRightPx}px` }"
            class="fixed z-50 w-[min(370px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-black/10 bg-white text-[#0b0b0b] shadow-[0_20px_50px_rgba(0,0,0,0.28)]"
          >
            <header class="flex items-center justify-between gap-3 border-b border-black/[0.08] bg-[#0b0b0b] px-4 py-3.5 text-white">
              <div class="flex items-center gap-2 text-[12px] font-bold">
                <Bell class="h-4 w-4 text-[#ff6b74]" :stroke-width="2" aria-hidden="true" />
                <span>Notifikasi Admin</span>
                <span
                  v-if="totalUnreadMessages > 0"
                  class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums"
                >
                  {{ totalUnreadMessages }} baru
                </span>
              </div>
              <button
                ref="closeButtonRef"
                type="button"
                aria-label="Tutup panel notifikasi"
                class="inline-flex min-h-[34px] min-w-[34px] cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-[#d4d4dc] transition-colors hover:border-[#ed3541] hover:text-white max-lg:min-h-[44px] max-lg:min-w-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                @click="closePopover(true)"
              >
                <X class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              </button>
            </header>

            <div
              data-lenis-prevent
              class="editorial-scrollbar max-h-[320px] divide-y divide-black/[0.07] overflow-y-auto overscroll-contain"
            >
              <div v-if="unreadNotifications.length === 0" class="flex flex-col items-center gap-2 px-5 py-8 text-center">
                <MessageSquareMore class="h-7 w-7 text-black/25" :stroke-width="1.75" aria-hidden="true" />
                <p class="m-0 text-[13px] font-medium text-[#525252]">
                  Belum ada pesan baru dari Admin saat ini.
                </p>
              </div>

              <button
                v-for="item in unreadNotifications"
                :key="item.orderId"
                type="button"
                class="block w-full cursor-pointer border-0 bg-white px-4 py-3.5 text-left transition-colors hover:bg-[#f4f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541]"
                @click="openNotificationOrder(item.orderId)"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[12px] font-extrabold text-[#0b0b0b] tabular-nums">{{ item.orderCode }}</span>
                  <span class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                    {{ item.unreadCount }} pesan baru
                  </span>
                </div>
                <div class="mt-0.5 truncate text-[12px] font-semibold text-[#525252]">
                  {{ item.sourceName }}
                </div>
                <p class="mt-1 mb-0 line-clamp-2 text-[13px] leading-[1.5] text-[#262626]">
                  {{ item.latestText }}
                </p>
                <div class="mt-1.5 text-[11px] font-medium text-[#737373]">
                  {{ formatShortDateTime(item.latestSentAt) }}
                </div>
              </button>
            </div>

            <footer class="divide-y divide-black/[0.07] border-t border-black/[0.08] bg-[#f4f3ef]">
              <button
                v-if="notificationPermission === 'default'"
                type="button"
                class="flex min-h-[44px] w-full cursor-pointer items-center justify-between border-0 bg-transparent px-4 py-2.5 text-[12px] font-bold text-[#b81d28] transition-colors hover:bg-[#eceae4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541]"
                @click="requestNotificationPermission"
              >
                <span class="inline-flex items-center gap-2">
                  <BellRing class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                  <span>Aktifkan Notifikasi Browser</span>
                </span>
                <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="flex min-h-[44px] w-full cursor-pointer items-center justify-between border-0 bg-transparent px-4 py-2.5 text-[12px] font-semibold text-[#262626] transition-colors hover:bg-[#eceae4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541]"
                @click="handleOpenPwaGuide"
              >
                <span class="inline-flex items-center gap-2">
                  <Smartphone class="h-4 w-4 text-[#525252]" :stroke-width="2" aria-hidden="true" />
                  <span>Pasang Aplikasi &amp; Info Notifikasi</span>
                </span>
                <ArrowRight class="h-4 w-4 text-[#525252]" :stroke-width="2" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="flex min-h-[44px] w-full cursor-pointer items-center justify-between border-0 bg-transparent px-4 py-2.5 text-[12px] font-bold text-[#0b0b0b] transition-colors hover:bg-[#eceae4] hover:text-[#b81d28] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541]"
                @click="openAllOrders"
              >
                <span>Lihat Semua Pesanan</span>
                <ArrowRight class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              </button>
            </footer>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
