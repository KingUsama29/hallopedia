<script setup lang="ts">
import {
  ArrowRight,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Film,
  Lock,
  MessageSquareMore,
  Play,
  Send,
  X,
} from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import OrderChatDrivePreviewModal from '~/components/portal/OrderChatDrivePreviewModal.vue'
import { useAppToast } from '~/composables/useAppToast'
import { orderTypingKey, useChatTyping } from '~/composables/useChatTyping'
import { useOrderPortal } from '~/composables/useOrderPortal'
import { extractGoogleDriveLinks, parseChatMessageSegments, type GoogleDriveLinkAttachment } from '~/data/order-chat-preview'
import { resolveOrderChatAccessState } from '~/data/order-chat-sync'
import { formatShortDateTime, type OrderRecord } from '~/data/orders'

const props = defineProps<{ order: OrderRecord }>()

const { sendOrderChatMessage, sendOrderTyping, markOrderMessagesAsRead } = useOrderPortal()
const { toastError } = useAppToast()
const { getRemoteTypingText, createTypingBroadcaster } = useChatTyping()

const isChatOpen = ref(false)
const isSending = ref(false)
const chatInput = ref('')
const chatError = ref('')
const activeDrivePreview = ref<GoogleDriveLinkAttachment | null>(null)
const chatInputRef = ref<HTMLTextAreaElement | null>(null)
const messageLogRef = ref<HTMLElement | null>(null)

const QUICK_ORDER_PROMPTS = [
  'Hasil video sudah saya tinjau dan sesuai (ACC siap tayang).',
  'Sudah saya tinjau, mohon revisi pada bagian: ',
  'Brief & tautan materi Google Drive sudah saya lengkapi.',
  'Mohon konfirmasi slot jadwal tayang / pertemuan WITA.',
] as const

const chatAccess = computed(() => resolveOrderChatAccessState(props.order))
const isOrderLocked = computed(
  () => chatAccess.value.kind === 'LOCKED_CLOSED' || chatAccess.value.kind === 'LOCKED_PUBLISHED_EXPIRED',
)

const unreadCount = computed(() => props.order.messages.filter((m) => m.senderRole === 'ADMIN' && !m.readByCustomer).length)
const lastMessage = computed(() => props.order.messages[props.order.messages.length - 1] ?? null)
const adminTypingText = computed(() => getRemoteTypingText(orderTypingKey(props.order.id), 'ADMIN', 'Admin Hallopedia'))

const typingBroadcaster = createTypingBroadcaster((isTyping) => {
  if (!isOrderLocked.value) return sendOrderTyping(props.order.id, isTyping)
})

function scrollLogToBottom() {
  nextTick(() => {
    const el = messageLogRef.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(() => props.order.id, () => {
  typingBroadcaster.stopTyping()
  isChatOpen.value = false
  activeDrivePreview.value = null
  chatError.value = ''
})

watch([() => props.order.messages.length, adminTypingText], ([nextLen], [prevLen]) => {
  if (!isChatOpen.value) return
  scrollLogToBottom()
  if (nextLen > (prevLen ?? 0) && unreadCount.value > 0) void markOrderMessagesAsRead(props.order.id)
})

onBeforeUnmount(() => typingBroadcaster.stopTyping())

function openChat(options?: { focusInput?: boolean }) {
  isChatOpen.value = true
  void markOrderMessagesAsRead(props.order.id)
  scrollLogToBottom()
  if (options?.focusInput) nextTick(() => chatInputRef.value?.focus())
}

function closeChat() {
  typingBroadcaster.stopTyping()
  isChatOpen.value = false
}

defineExpose({ openChat })

function handleAcknowledgeUnread() {
  if (unreadCount.value > 0) void markOrderMessagesAsRead(props.order.id)
}

function applyQuickPrompt(prompt: string) {
  handleAcknowledgeUnread()
  chatInput.value = prompt
  typingBroadcaster.handleInput(true)
  nextTick(() => chatInputRef.value?.focus())
}

async function handleSendChat() {
  if (isSending.value || isOrderLocked.value) return
  chatError.value = ''
  const textToSend = chatInput.value.trim()
  if (!textToSend) return
  typingBroadcaster.stopTyping()
  isSending.value = true
  try {
    const res = await sendOrderChatMessage(props.order.id, textToSend)
    if (!res.ok) { chatError.value = res.error; toastError(res.error); return }
    chatInput.value = ''
    scrollLogToBottom()
  } finally {
    isSending.value = false
  }
}
</script>

<template>
  <div class="portal-card overflow-hidden">
    <header class="border-t-2 border-t-[#ed3541] border-b border-white/10 bg-[#0b0b0b] px-5 py-4 text-white">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 text-[11px] font-bold tracking-[0.06em] text-[#ff858d]">
          <MessageSquareMore class="h-4 w-4 text-[#ed3541]" aria-hidden="true" />
          <span>Live Chat Admin · {{ order.orderCode }}</span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            v-if="unreadCount > 0 && isChatOpen"
            type="button"
            class="inline-flex min-h-[32px] cursor-pointer items-center rounded-full bg-[#c81e2b] px-3 py-1 text-[11px] font-bold text-white transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-lg:min-h-[44px]"
            @click="handleAcknowledgeUnread"
          >
            {{ unreadCount }} Baru · Tandai Dibaca
          </button>
          <span
            v-else-if="unreadCount > 0"
            class="inline-flex items-center rounded-full bg-[#c81e2b] px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums"
          >
            {{ unreadCount }} Pesan Baru
          </span>

          <button
            v-if="isChatOpen"
            type="button"
            class="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-white/20 bg-white/5 px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:border-[#ed3541] hover:text-[#ff858d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-lg:min-h-[44px]"
            @click="closeChat"
          >
            <span>Tutup</span>
            <X class="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <h2 class="mt-1.5 mb-0 text-[16px] font-bold tracking-[-0.02em] text-white">
        Koordinasi Langsung dengan Admin Operasional
      </h2>
    </header>

    <!-- Ringkasan Tertutup Default -->
    <div v-if="!isChatOpen" class="space-y-4 p-5">
      <div v-if="lastMessage" class="rounded-xl border border-black/10 bg-[#f6f5f2] px-4 py-3">
        <div class="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#525252]">
          <span class="truncate text-[#0b0b0b]">{{ lastMessage.senderName }}</span>
          <span class="flex shrink-0 items-center gap-1 tabular-nums">
            <span>{{ formatShortDateTime(lastMessage.sentAt) }}</span>
            <CheckCheck
              v-if="lastMessage.senderRole === 'CUSTOMER' && lastMessage.readByAdmin"
              class="h-3.5 w-3.5 text-[#ed3541]"
              aria-hidden="true"
            />
            <Check
              v-else-if="lastMessage.senderRole === 'CUSTOMER'"
              class="h-3.5 w-3.5 text-[#737373]"
              aria-hidden="true"
            />
          </span>
        </div>
        <p class="mt-1.5 mb-0 line-clamp-2 text-[13px] leading-[1.55] text-[#262626]">
          {{ lastMessage.text }}
        </p>
      </div>
      <p v-else class="m-0 text-[13px] leading-[1.55] text-[#525252]">
        Belum ada percakapan untuk pesanan ini. Buka chat untuk berkoordinasi langsung dengan Admin.
      </p>

      <button
        type="button"
        :aria-expanded="false"
        :aria-controls="`order-admin-chat-panel-${order.id}`"
        class="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-between rounded-full px-5 py-2.5 text-[13px] font-bold text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
        :class="unreadCount > 0 ? 'bg-[#c81e2b] hover:bg-[#ed3541]' : 'bg-[#0b0b0b] hover:bg-[#c81e2b]'"
        @click="openChat()"
      >
        <span class="inline-flex items-center gap-2">
          <MessageSquareMore class="h-4 w-4" aria-hidden="true" />
          <span>
            {{ unreadCount > 0 ? `Buka & Baca Pesan Baru (${unreadCount})` : `Buka Live Chat Admin (${order.messages.length})` }}
          </span>
        </span>
        <ArrowRight class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>

    <div v-else :id="`order-admin-chat-panel-${order.id}`">
      <!-- Log Percakapan Terikat Pesanan -->
      <div
        ref="messageLogRef"
        role="log"
        aria-live="polite"
        aria-label="Riwayat Live Chat Admin pesanan"
        data-lenis-prevent
        class="editorial-scrollbar max-h-[360px] space-y-3.5 overflow-y-auto overscroll-contain bg-[#f6f5f2] p-4 sm:p-5"
      >
        <div
          v-for="msg in order.messages"
          :key="msg.id"
          class="flex flex-col"
          :class="msg.senderRole === 'CUSTOMER' ? 'items-end' : 'items-start'"
        >
          <div
            class="max-w-[90%] rounded-2xl border px-4 py-2.5 text-[13px] leading-[1.55] whitespace-pre-line shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
            :class="
              msg.senderRole === 'CUSTOMER'
                ? 'rounded-br-sm border-[#c81e2b] bg-[#c81e2b] text-white'
                : msg.senderRole === 'ADMIN'
                  ? 'rounded-bl-sm border-[#0b0b0b] bg-[#0b0b0b] text-white'
                  : 'border-black/10 bg-white text-[#0b0b0b]'
            "
          >
            <template v-for="(seg, sIdx) in parseChatMessageSegments(msg.text)" :key="sIdx">
              <template v-if="seg.kind === 'text'">{{ seg.value }}</template>
              <a
                v-else
                :href="seg.url"
                target="_blank"
                rel="noopener noreferrer"
                class="underline decoration-current underline-offset-2 break-all transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              >{{ seg.displayText }}</a>
            </template>
          </div>
          <div
            v-if="msg.senderRole === 'ADMIN' && extractGoogleDriveLinks(msg.text).length > 0"
            class="mt-2 w-full max-w-[90%] space-y-2"
          >
            <div
              v-for="drive in extractGoogleDriveLinks(msg.text)"
              :key="drive.url"
              class="rounded-xl border border-black/10 bg-white p-3.5 text-[#0b0b0b] shadow-[0_2px_6px_rgba(0,0,0,0.04)]"
            >
              <div class="flex items-center gap-2 text-[11px] font-bold text-[#525252]">
                <Film class="h-3.5 w-3.5 text-[#ed3541]" aria-hidden="true" />
                <span>Hasil Produksi · Google Drive</span>
              </div>
              <div class="mt-2.5 flex flex-wrap gap-2">
                <a
                  :href="drive.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#0b0b0b] px-3.5 py-1.5 text-[12px] font-semibold text-white no-underline transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
                >
                  <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{{ drive.actionLabel }}</span>
                </a>
                <button
                  v-if="drive.previewUrl"
                  type="button"
                  class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-black/15 bg-[#f6f5f2] px-3.5 py-1.5 text-[12px] font-semibold text-[#0b0b0b] transition-colors hover:border-[#ed3541] hover:text-[#c81e2b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
                  @click="activeDrivePreview = drive"
                >
                  <Play class="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Putar Pratinjau</span>
                </button>
              </div>
            </div>
          </div>
          <div class="mt-1.5 flex items-center gap-1.5 px-1 text-[11px] text-[#525252]">
            <span class="font-semibold text-[#262626]">{{ msg.senderName }}</span>
            <span>· {{ formatShortDateTime(msg.sentAt) }}</span>
            <span
              v-if="msg.senderRole === 'CUSTOMER'"
              class="inline-flex items-center"
              :title="msg.readByAdmin ? 'Sudah dibaca Admin' : 'Terkirim · Belum dibaca Admin'"
            >
              <CheckCheck v-if="msg.readByAdmin" class="h-3.5 w-3.5 text-[#ed3541]" aria-hidden="true" />
              <Check v-else class="h-3.5 w-3.5 text-[#737373]" aria-hidden="true" />
              <span class="sr-only">{{ msg.readByAdmin ? 'Sudah dibaca Admin' : 'Belum dibaca Admin' }}</span>
            </span>
            <span
              v-if="msg.senderRole === 'ADMIN' && !msg.readByCustomer"
              class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-bold text-white"
            >
              Baru
            </span>
          </div>
        </div>

        <div v-if="adminTypingText" class="flex items-start" aria-live="polite">
          <div class="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-black/10 bg-white px-3.5 py-2 text-[12px] font-medium text-[#525252]">
            <span class="h-2 w-2 rounded-full bg-[#ed3541] animate-pulse motion-reduce:animate-none" aria-hidden="true" />
            <span>{{ adminTypingText }}</span>
          </div>
        </div>
      </div>

      <!-- Template Pesan Cepat & Input -->
      <div class="space-y-3 border-t border-black/10 bg-white p-4 sm:p-5">
        <div
          v-if="chatAccess.kind === 'LOCKED_CLOSED' || chatAccess.kind === 'LOCKED_PUBLISHED_EXPIRED'"
          class="flex items-start gap-2.5 rounded-xl border border-black/10 bg-[#f6f5f2] px-3.5 py-3 text-[13px] text-[#525252]"
        >
          <Lock class="mt-0.5 h-4 w-4 shrink-0 text-[#525252]" aria-hidden="true" />
          <span>{{ chatAccess.message }}</span>
        </div>

        <template v-else>
          <div
            v-if="chatAccess.kind === 'OPEN_GRACE_PERIOD'"
            class="flex items-start gap-2 rounded-xl border border-amber-600/25 bg-[#fef3c7] px-3.5 py-2.5 text-[12px] font-medium text-[#78350f]"
          >
            <Clock class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Pesanan sudah tayang. Ruang chat tetap terbuka sementara (<strong>{{ chatAccess.remainingLabel }}</strong>) untuk koordinasi akhir sebelum diarsipkan.
            </span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="(prompt, idx) in QUICK_ORDER_PROMPTS"
              :key="idx"
              type="button"
              class="min-h-[34px] cursor-pointer rounded-full border border-black/15 bg-[#f6f5f2] px-3 py-1.5 text-left text-[12px] font-medium text-[#262626] transition-colors hover:border-[#ed3541] hover:bg-white hover:text-[#c81e2b] max-lg:min-h-[44px]"
              @click="applyQuickPrompt(prompt)"
            >
              {{ prompt }}
            </button>
          </div>

          <p
            v-if="chatError"
            role="alert"
            aria-live="polite"
            class="m-0 rounded-xl border border-[#ed3541]/30 bg-[#fef2f2] px-3.5 py-2.5 text-[12px] font-medium text-[#991b1b]"
          >
            {{ chatError }}
          </p>

          <form class="space-y-2.5" @submit.prevent="handleSendChat">
            <label for="order-admin-chat-input" class="sr-only">Tulis pesan untuk Admin pesanan ini</label>
            <textarea
              id="order-admin-chat-input"
              ref="chatInputRef"
              v-model="chatInput"
              rows="2"
              maxlength="2000"
              placeholder="Tulis pesan koordinasi ke Admin untuk pesanan ini..."
              class="portal-input min-h-[76px] w-full resize-y px-3.5 py-2.5 text-[13px] text-[#0b0b0b] max-[700px]:text-[16px]"
              @focus="handleAcknowledgeUnread"
              @input="typingBroadcaster.handleInput(chatInput.trim().length > 0)"
              @blur="typingBroadcaster.stopTyping()"
            ></textarea>
            <button
              type="submit"
              :disabled="!chatInput.trim() || isSending"
              class="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0b0b0b] px-5 py-2.5 text-[13px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            >
              <Send class="h-4 w-4" aria-hidden="true" />
              <span>{{ isSending ? 'Mengirim Pesan...' : 'Kirim Pesan ke Admin' }}</span>
            </button>
          </form>
        </template>
      </div>
    </div>
    <OrderChatDrivePreviewModal :attachment="activeDrivePreview" @close="activeDrivePreview = null" />
  </div>
</template>
