<script setup lang="ts">
import { ref, toRef } from 'vue'
import { ExternalLink, LogOut, UserCog, X } from '@lucide/vue'
import { useModalAccessibility } from '~/composables/useModalAccessibility'

interface AdminNavItem {
  label: string
  fullLabel: string
  to: string
  icon: unknown
  badge: number
  isActive: boolean
}

const props = defineProps<{
  isOpen: boolean
  navItems: readonly AdminNavItem[]
}>()

const emit = defineEmits<{
  close: []
  logout: []
}>()

const mobilePanelRef = ref<HTMLElement | null>(null)
const mobileCloseRef = ref<HTMLButtonElement | null>(null)

useModalAccessibility({
  isOpen: toRef(props, 'isOpen'),
  panelRef: mobilePanelRef,
  initialFocusRef: mobileCloseRef,
  onClose: () => emit('close'),
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="no-print fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-mobile-nav-title"
      @click.self="emit('close')"
    >
      <div
        ref="mobilePanelRef"
        class="flex h-full w-full max-w-[296px] flex-col justify-between border-r border-white/10 bg-[#0b0b0b] p-5 text-white"
      >
        <div>
          <div class="flex items-center justify-between border-b border-white/10 pb-4">
            <h2 id="admin-mobile-nav-title" class="m-0 text-[18px] font-black tracking-[-1px]">
              HALLOPEDIA<span class="text-[#ed3541]">.</span>
            </h2>
            <button
              ref="mobileCloseRef"
              type="button"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 px-3 text-[11px] font-bold text-[#ccc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              @click="emit('close')"
            >
              <span>Tutup</span>
              <X class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>

          <nav class="mt-5 space-y-1.5" aria-label="Menu mobile Admin">
            <NuxtLink
              v-for="item in navItems"
              :key="item.to"
              :to="item.to"
              class="flex min-h-[46px] items-center justify-between rounded-xl px-3.5 py-2.5 text-[12px] font-semibold no-underline"
              :class="item.isActive ? 'bg-[#1a1a1d] text-white' : 'text-[#ccc]'"
              @click="emit('close')"
            >
              <span class="flex items-center gap-2.5">
                <component
                  :is="item.icon"
                  class="h-4 w-4 shrink-0"
                  :class="item.isActive ? 'text-[#ff6b74]' : 'text-[#a3a3a3]'"
                  :stroke-width="1.9"
                  aria-hidden="true"
                />
                <span>{{ item.fullLabel }}</span>
              </span>
              <span v-if="item.badge > 0" class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                {{ item.badge }}
              </span>
            </NuxtLink>
          </nav>
        </div>

        <div class="space-y-2 border-t border-white/10 pt-4">
          <NuxtLink
            to="/admin/profile"
            class="flex min-h-[44px] items-center justify-between rounded-xl border border-white/15 px-3.5 text-[11px] font-semibold text-white no-underline hover:border-[#ed3541]"
            @click="emit('close')"
          >
            <span>Profil &amp; Keamanan Admin</span>
            <UserCog class="h-4 w-4 text-[#ff6b74]" :stroke-width="1.9" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/"
            class="flex min-h-[44px] items-center justify-between rounded-xl border border-white/15 px-3.5 text-[11px] font-semibold text-[#ccc] no-underline"
            @click="emit('close')"
          >
            <span>Lihat Storefront</span>
            <ExternalLink class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
          </NuxtLink>
          <button
            type="button"
            class="flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-xl border border-white/15 bg-white/[0.06] px-3.5 text-[11px] font-semibold text-white"
            @click="emit('logout')"
          >
            <span>Keluar Admin</span>
            <LogOut class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

