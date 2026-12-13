<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import type { GoogleDriveLinkAttachment } from '~/data/order-chat-preview'

const props = defineProps<{
  attachment: GoogleDriveLinkAttachment | null
}>()

const emit = defineEmits<{
  close: []
}>()

const titleId = `drive-preview-title-${useId()}`
const panelRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const isOpen = computed(() => Boolean(props.attachment))

useModalAccessibility({
  isOpen,
  panelRef,
  initialFocusRef: closeBtnRef,
  onClose: () => emit('close'),
})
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
        v-if="attachment"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        class="no-print fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
        @click.self="emit('close')"
      >
        <section
          ref="panelRef"
          class="w-full max-w-[820px] border border-[#292929] bg-[#0b0b0b] text-white shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
        >
          <header class="flex items-center justify-between gap-3 border-b border-[#292929] px-5 py-3.5">
            <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.6px] text-[#a3a3a3] uppercase">
              <span class="h-[7px] w-[7px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
              <h3 :id="titleId" class="m-0 text-[10px] font-bold tracking-[1.6px] text-white uppercase">
                PRATINJAU HASIL PRODUKSI · GOOGLE DRIVE
              </h3>
            </div>
            <button
              ref="closeBtnRef"
              type="button"
              aria-label="Tutup pratinjau Google Drive"
              class="min-h-[36px] cursor-pointer border border-[#292929] bg-[#141414] px-3 py-1 text-[10px] font-bold tracking-[1.2px] text-[#ccc] uppercase transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
              @click="emit('close')"
            >
              TUTUP ✕
            </button>
          </header>

          <div class="aspect-video w-full bg-[#141414]">
            <iframe
              v-if="attachment.previewUrl"
              :src="attachment.previewUrl"
              title="Pratinjau video hasil produksi Google Drive"
              sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
              allow="autoplay; fullscreen"
              referrerpolicy="no-referrer"
              class="h-full w-full border-0"
            />
          </div>

          <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-[#292929] bg-[#141414] px-5 py-3.5">
            <p class="m-0 max-w-[480px] text-[11px] leading-[1.5] text-[#ccc]">
              Bila pemutar tidak muncul atau meminta izin akun Google, gunakan tombol di kanan untuk meninjau langsung di tab Google Drive.
            </p>
            <a
              :href="attachment.url"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-[40px] items-center bg-[#ed3541] px-4 py-2 text-[10px] font-extrabold tracking-[1.3px] text-white uppercase no-underline transition-colors hover:bg-[#ff4754] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-lg:min-h-[44px]"
            >
              BUKA DI GOOGLE DRIVE ↗
            </a>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

