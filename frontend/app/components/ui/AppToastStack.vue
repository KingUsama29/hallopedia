<script setup lang="ts">
import { AlertCircle, CheckCircle2, Info, X } from '@lucide/vue'
import { useAppToast } from '~/composables/useAppToast'

const { toasts, dismissToast } = useAppToast()
</script>

<template>
  <Teleport to="body">
    <div
      aria-label="Notifikasi sistem Hallopedia"
      class="no-print pointer-events-none fixed top-4 right-4 left-4 z-[90] flex flex-col gap-2.5 sm:top-5 sm:right-5 sm:left-auto sm:w-[390px]"
    >
      <TransitionGroup
        enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
        enter-from-class="-translate-y-2 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
        leave-from-class="translate-y-0 opacity-100"
        leave-to-class="-translate-y-2 opacity-0"
      >
        <div
          v-for="item in toasts"
          :key="item.id"
          :role="item.tone === 'error' ? 'alert' : 'status'"
          :aria-live="item.tone === 'error' ? 'assertive' : 'polite'"
          class="pointer-events-auto flex items-start gap-3 rounded-2xl border p-4 shadow-[0_14px_36px_rgba(0,0,0,0.22)]"
          :class="
            item.tone === 'error'
              ? 'border-[#c81e2b]/35 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] text-[#8f141e]'
              : item.tone === 'success'
                ? 'border-emerald-700/30 border-l-4 border-l-[#047857] bg-[#ecfdf5] text-[#064e3b]'
                : 'border-white/15 border-l-4 border-l-[#ed3541] bg-[#0b0b0b] text-white'
          "
        >
          <AlertCircle
            v-if="item.tone === 'error'"
            class="mt-0.5 h-5 w-5 shrink-0 text-[#c81e2b]"
            :stroke-width="2.1"
            aria-hidden="true"
          />
          <CheckCircle2
            v-else-if="item.tone === 'success'"
            class="mt-0.5 h-5 w-5 shrink-0 text-[#047857]"
            :stroke-width="2.1"
            aria-hidden="true"
          />
          <Info
            v-else
            class="mt-0.5 h-5 w-5 shrink-0 text-[#ff6b74]"
            :stroke-width="2.1"
            aria-hidden="true"
          />

          <div class="min-w-0 flex-1">
            <div class="text-[12px] font-extrabold tracking-[0.02em]">
              {{ item.title }}
            </div>
            <p
              class="mt-0.5 mb-0 text-[13px] leading-[1.5]"
              :class="item.tone === 'info' ? 'text-[#e5e5ea]' : ''"
            >
              {{ item.message }}
            </p>
          </div>

          <button
            type="button"
            aria-label="Tutup notifikasi"
            class="inline-flex min-h-[34px] min-w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent transition-colors max-lg:min-h-[44px] max-lg:min-w-[44px]"
            :class="
              item.tone === 'info'
                ? 'text-[#b8b8c0] hover:bg-white/10 hover:text-white'
                : 'opacity-75 hover:bg-black/10 hover:opacity-100'
            "
            @click="dismissToast(item.id)"
          >
            <X class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
