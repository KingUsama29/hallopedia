<script setup lang="ts">
import { ArrowRight, Headset, MessageSquareMore, Send, Sparkles, X } from '@lucide/vue'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AssistantAdminTab from '~/components/ui/AssistantAdminTab.vue'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { useCatalogData } from '~/composables/useCatalogData'
import { useChatTyping } from '~/composables/useChatTyping'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'
import { useRealtimeEvents } from '~/composables/useRealtimeEvents'
import type { AssistantTab, AssistantTemplateChip } from '~/data/assistant-widget'

const {
  isOpen,
  activeTab,
  aiInput,
  isAiReplying,
  adminMessageInput,
  aiMessages,
  hasWaitingInquiries,
  starterPrompts,
  unreadBadgeCount,
  focusRequestCounter,
  focusRequestTarget,
  requestFocus,
  hydrateAdminInquiries,
  fetchMyInquiries,
  markActiveInquiryRead,
  applyRealtimeInquiryMessage,
  applyRealtimeInquiryRead,
  applyRealtimeInquiryResolved,
  openWidget,
  closeWidget,
  toggleWidget,
  askAiAssistant,
} = useAssistantWidget()

const route = useRoute()
const { currentCustomer, hydrateAuth } = useCustomerAuth()
const { recordRemoteTyping } = useChatTyping()
const { subscribeRealtimeEvents } = useRealtimeEvents()
let inquiryPollTimer: ReturnType<typeof setInterval> | null = null
let stopRealtime: (() => void) | null = null

const aiInputRef = ref<HTMLInputElement | null>(null)
const triggerButtonRef = ref<HTMLButtonElement | null>(null)
const aiTabButtonRef = ref<HTMLButtonElement | null>(null)
const adminTabButtonRef = ref<HTMLButtonElement | null>(null)
const messageListRef = ref<HTMLElement | null>(null)

const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { hydrateOrderDraft } = useOrderDraft()

function scrollMessagesToBottom() {
  nextTick(() => {
    const el = messageListRef.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(focusRequestCounter, () => {
  const target = focusRequestTarget.value
  if (!target || target === 'ADMIN_TEXTAREA') return
  nextTick(() => {
    if (target === 'TRIGGER') {
      triggerButtonRef.value?.focus()
      return
    }
    const input = aiInputRef.value
    if (input) {
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    }
    scrollMessagesToBottom()
  })
})

function selectTab(tab: AssistantTab) {
  activeTab.value = tab
  if (tab === 'ADMIN_CHAT') {
    void fetchMyInquiries({ force: true }).then(() => void markActiveInquiryRead())
  }
  requestFocus(tab === 'AI_CHAT' ? 'AI_INPUT' : 'ADMIN_TEXTAREA')
}

function handleTabKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const nextTab: AssistantTab = activeTab.value === 'AI_CHAT' ? 'ADMIN_CHAT' : 'AI_CHAT'
  activeTab.value = nextTab
  if (nextTab === 'ADMIN_CHAT') {
    void fetchMyInquiries({ force: true }).then(() => void markActiveInquiryRead())
  }
  nextTick(() => {
    const tabBtn = nextTab === 'AI_CHAT' ? aiTabButtonRef.value : adminTabButtonRef.value
    tabBtn?.focus()
  })
}

function applyTemplateToInput(chip: AssistantTemplateChip) {
  aiInput.value = chip.promptText
  requestFocus('AI_INPUT')
}

async function submitAiMessage() {
  const question = aiInput.value.trim()
  if (!question || isAiReplying.value) return
  aiInput.value = ''
  scrollMessagesToBottom()
  await askAiAssistant(question, accounts.value, packages.value)
  scrollMessagesToBottom()
}

function handoffLastQuestionToAdmin() {
  const lastUserMsg = [...aiMessages.value].reverse().find((m) => m.sender === 'USER')
  if (lastUserMsg && !adminMessageInput.value.trim()) {
    adminMessageInput.value = lastUserMsg.text
  }
  selectTab('ADMIN_CHAT')
}

function handleEscapeKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault()
    closeWidget({ restoreFocus: true })
  }
}

function syncGuestInquiryPolling() {
  if (inquiryPollTimer) {
    clearInterval(inquiryPollTimer)
    inquiryPollTimer = null
  }
  // Background 20s polling ONLY for guests while panel is closed (open panel uses 5s poll; logged-in uses SSE)
  if (!import.meta.client || currentCustomer.value || !hasWaitingInquiries.value) return
  inquiryPollTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !(isOpen.value && activeTab.value === 'ADMIN_CHAT')) {
      void fetchMyInquiries({ force: true, notifyNewReplies: true })
    }
  }, 20_000)
}

function handleVisibilityRefresh() {
  if (document.visibilityState === 'visible' && hasWaitingInquiries.value) {
    void fetchMyInquiries({ force: true, notifyNewReplies: true })
  }
}

function syncCustomerRealtime() {
  if (!import.meta.client) return
  if (!currentCustomer.value) {
    stopRealtime?.()
    stopRealtime = null
    return
  }
  if (!stopRealtime) {
    stopRealtime = subscribeRealtimeEvents({
      onInquiryMessage: applyRealtimeInquiryMessage,
      onInquiryRead: applyRealtimeInquiryRead,
      onInquiryResolved: (payload) => applyRealtimeInquiryResolved(payload.inquiry),
      onChatTyping: recordRemoteTyping,
    })
  }
}

watch([hasWaitingInquiries, () => currentCustomer.value?.id ?? null], () => {
  syncGuestInquiryPolling()
  syncCustomerRealtime()
})

onMounted(async () => {
  hydrateCatalogOverrides()
  hydrateOrderDraft(accounts.value, packages.value)
  await hydrateAuth()
  hydrateAdminInquiries(true)
  syncCustomerRealtime()
  if (route.query.openAssistant === 'admin') {
    openWidget({ tab: 'ADMIN_CHAT' })
  }
  syncGuestInquiryPolling()
  window.addEventListener('keydown', handleEscapeKey)
  document.addEventListener('visibilitychange', handleVisibilityRefresh)
})

onBeforeUnmount(() => {
  if (inquiryPollTimer) clearInterval(inquiryPollTimer)
  stopRealtime?.()
  stopRealtime = null
  window.removeEventListener('keydown', handleEscapeKey)
  document.removeEventListener('visibilitychange', handleVisibilityRefresh)
})
</script>

<template>
  <div class="fixed right-4 bottom-4 z-40 sm:right-6 sm:bottom-6">
    <!-- Panel Mengambang Ringkas -->
    <Transition
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="translate-y-2 opacity-0"
    >
      <section
        v-if="isOpen"
        id="floating-assistant-panel"
        aria-label="Asisten AI dan Chat Admin Hallopedia"
        class="mb-3 flex max-h-[74dvh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/15 border-t-2 border-t-[#ed3541] bg-[#0b0b0b] text-white shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-black/40 sm:w-[410px]"
      >
        <!-- Header Widget & Switcher 2 Tab -->
        <header class="shrink-0 border-b border-white/10 bg-[#141414] px-4 pt-3.5 pb-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-[12px] font-bold text-white">
              <MessageSquareMore class="h-4 w-4 text-[#ed3541]" aria-hidden="true" />
              <span>Bantuan Cepat Hallopedia</span>
            </div>
            <button
              type="button"
              class="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 text-[11px] font-semibold text-[#d4d4d4] transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
              aria-label="Tutup jendela bantuan"
              @click="closeWidget({ restoreFocus: true })"
            >
              <span>Tutup</span>
              <X class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div
            class="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#0b0b0b] p-1"
            role="tablist"
            aria-label="Pilih mode bantuan"
            @keydown="handleTabKeydown"
          >
            <button
              id="assistant-tab-ai"
              ref="aiTabButtonRef"
              type="button"
              role="tab"
              aria-controls="assistant-panel-ai"
              :aria-selected="activeTab === 'AI_CHAT'"
              class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
              :class="activeTab === 'AI_CHAT' ? 'bg-[#c81e2b] text-white' : 'bg-transparent text-[#cccccc] hover:bg-white/5 hover:text-white'"
              @click="selectTab('AI_CHAT')"
            >
              <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
              <span>Asisten AI</span>
            </button>
            <button
              id="assistant-tab-admin"
              ref="adminTabButtonRef"
              type="button"
              role="tab"
              aria-controls="assistant-panel-admin"
              :aria-selected="activeTab === 'ADMIN_CHAT'"
              class="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
              :class="activeTab === 'ADMIN_CHAT' ? 'bg-[#c81e2b] text-white' : 'bg-transparent text-[#cccccc] hover:bg-white/5 hover:text-white'"
              @click="selectTab('ADMIN_CHAT')"
            >
              <Headset class="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chat Admin</span>
              <span
                v-if="unreadBadgeCount > 0"
                class="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-black text-[#0b0b0b] tabular-nums"
              >
                {{ unreadBadgeCount }}
              </span>
            </button>
          </div>
        </header>

        <!-- Konten Tab 1: AI Chatbot (Ketik Bebas + Template Klik-ke-Input) -->
        <div
          v-if="activeTab === 'AI_CHAT'"
          id="assistant-panel-ai"
          role="tabpanel"
          aria-labelledby="assistant-tab-ai"
          class="flex min-h-0 flex-1 flex-col"
        >
          <div
            ref="messageListRef"
            role="log"
            aria-live="polite"
            aria-label="Riwayat percakapan AI Chatbot"
            data-lenis-prevent
            class="editorial-scrollbar min-h-[180px] flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
          >
            <div
              v-for="msg in aiMessages"
              :key="msg.id"
              class="flex flex-col"
              :class="msg.sender === 'USER' ? 'items-end' : 'items-start'"
            >
              <div
                class="max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-[13px] leading-[1.55] whitespace-pre-line"
                :class="
                  msg.sender === 'USER'
                    ? 'rounded-br-sm border-[#c81e2b] bg-[#c81e2b] text-white'
                    : 'rounded-bl-sm border-white/10 bg-[#171717] text-[#e5e5e5]'
                "
              >
                {{ msg.text }}
              </div>
              <div class="mt-1 flex items-center gap-2 px-1 text-[11px] text-[#a3a3a3]">
                <span>{{ msg.sender === 'USER' ? 'Anda' : 'Asisten AI' }} · {{ msg.timeLabel }}</span>
                <button
                  v-if="msg.suggestAdminHandoff"
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-bold text-[#ff858d] underline underline-offset-2 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                  @click="handoffLastQuestionToAdmin"
                >
                  <span>Tanya Admin</span>
                  <ArrowRight class="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div v-if="isAiReplying" class="flex items-start" aria-live="polite">
              <div class="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-white/10 bg-[#171717] px-3.5 py-2.5 text-[12px] text-[#cccccc]">
                <span class="h-2 w-2 rounded-full bg-[#ed3541] animate-pulse motion-reduce:animate-none" aria-hidden="true" />
                <span>Asisten AI sedang menyiapkan jawaban...</span>
              </div>
            </div>
          </div>

          <!-- Template Mengambang: klik langsung isi kotak input -->
          <div class="shrink-0 border-t border-white/10 bg-[#121212] px-3.5 pt-2.5 pb-2.5">
            <div class="mb-1.5 text-[11px] font-semibold text-[#a3a3a3]">
              Pilih template pertanyaan:
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="chip in starterPrompts"
                :key="chip.id"
                type="button"
                class="min-h-[34px] cursor-pointer rounded-full border border-white/15 bg-[#1b1b1b] px-3 py-1 text-[11px] font-medium text-[#e5e5e5] transition-colors hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
                @click="applyTemplateToInput(chip)"
              >
                {{ chip.label }}
              </button>
            </div>
          </div>

          <!-- Form Ketik Pesan Sendiri -->
          <form
            class="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#0b0b0b] p-3"
            @submit.prevent="submitAiMessage"
          >
            <label for="floating-ai-input" class="sr-only">Pertanyaan untuk AI Chatbot</label>
            <input
              id="floating-ai-input"
              ref="aiInputRef"
              v-model="aiInput"
              type="text"
              maxlength="500"
              :disabled="isAiReplying"
              placeholder="Ketik pertanyaan Anda..."
              class="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-[#161616] px-3.5 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none disabled:opacity-60 max-[700px]:text-[16px]"
            />
            <button
              type="submit"
              :disabled="!aiInput.trim() || isAiReplying"
              aria-label="Kirim pertanyaan ke Asisten AI"
              class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#c81e2b] px-4 text-[12px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Send class="h-3.5 w-3.5" aria-hidden="true" />
              <span>{{ isAiReplying ? '...' : 'Kirim' }}</span>
            </button>
          </form>
        </div>

        <!-- Konten Tab 2: Chat Langsung Admin & Tunggu Balasan -->
        <AssistantAdminTab v-else />
      </section>
    </Transition>

    <!-- Tombol Pemicu Mengambang (Kontras Tinggi di Section Gelap & Terang) -->
    <div class="flex justify-end">
      <button
        ref="triggerButtonRef"
        type="button"
        :aria-expanded="isOpen"
        aria-controls="floating-assistant-panel"
        class="inline-flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-full border border-white/25 bg-[#111111] px-5 py-2.5 text-[13px] font-bold text-white shadow-[0_14px_34px_rgba(0,0,0,0.45)] ring-1 ring-black/40 transition-colors hover:border-[#ed3541] hover:bg-[#1b1b1b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        @click="toggleWidget"
      >
        <X v-if="isOpen" class="h-4 w-4 text-[#ed3541]" aria-hidden="true" />
        <MessageSquareMore v-else class="h-4 w-4 text-[#ed3541]" aria-hidden="true" />
        <span>{{ isOpen ? 'Tutup Bantuan' : 'Tanya AI / Admin' }}</span>
        <span
          v-if="!isOpen && unreadBadgeCount > 0"
          class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[11px] font-black text-white tabular-nums"
        >
          {{ unreadBadgeCount }}
        </span>
      </button>
    </div>
  </div>
</template>
