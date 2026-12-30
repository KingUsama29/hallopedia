<script setup lang="ts">
import { ExternalLink, Play, X } from '@lucide/vue'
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
          class="w-full max-w-[840px] overflow-hidden rounded-2xl border border-white/15 border-t-2 border-t-[#ed3541] bg-[#0b0b0b] text-white shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
        >
          <header class="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div class="flex items-center gap-2.5">
              <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#ed3541]/15 text-[#ed3541]">
                <Play class="h-4 w-4" aria-hidden="true" />
              </span>
              <h3 :id="titleId" class="m-0 text-[14px] font-bold tracking-[-0.01em] text-white">
                Pratinjau Hasil Produksi · Google Drive
              </h3>
            </div>
            <button
              ref="closeBtnRef"
              type="button"
              aria-label="Tutup pratinjau Google Drive"
              class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[12px] font-semibold text-[#e5e5e5] transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
              @click="emit('close')"
            >
              <span>Tutup</span>
              <X class="h-3.5 w-3.5" aria-hidden="true" />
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

          <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#141414] px-5 py-4">
            <p class="m-0 max-w-[490px] text-[12px] leading-[1.55] text-[#cccccc]">
              Bila pemutar tidak muncul atau meminta izin akun Google, gunakan tombol di kanan untuk meninjau langsung di tab Google Drive.
            </p>
            <a
              :href="attachment.url"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#c81e2b] px-5 py-2 text-[12px] font-bold tracking-[0.03em] text-white no-underline transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-lg:min-h-[44px]"
            >
              <span>BUKA DI GOOGLE DRIVE</span>
              <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

