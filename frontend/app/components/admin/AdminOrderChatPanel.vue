<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, CheckCheck, CheckCircle2, Clock, ExternalLink, Lock, MessageSquareMore, Send, Video } from '@lucide/vue'
import OrderChatDrivePreviewModal from '~/components/portal/OrderChatDrivePreviewModal.vue'
import { useAppToast } from '~/composables/useAppToast'
import { orderTypingKey, useChatTyping } from '~/composables/useChatTyping'
import { countOrderUnreadByAdmin } from '~/data/admin-analytics'
import { buildSampleAdminDriveReply, extractGoogleDriveLinks, parseChatMessageSegments, type GoogleDriveLinkAttachment } from '~/data/order-chat-preview'
import { resolveOrderChatAccessState } from '~/data/order-chat-sync'
import { formatShortDateTime, type OrderRecord } from '~/data/orders'

const props = withDefaults(
  defineProps<{ order: OrderRecord; compactHeader?: boolean; autoMarkReadOnMount?: boolean }>(),
  { compactHeader: false, autoMarkReadOnMount: true },
)

const { replyToOrderChat, markOrderCustomerMessagesRead, sendOrderAdminTyping } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()
const { getRemoteTypingText, createTypingBroadcaster } = useChatTyping()

const replyInput = ref('')
const isSending = ref(false)
const feedbackError = ref('')
const feedbackStatus = ref('')
const activeDrivePreview = ref<GoogleDriveLinkAttachment | null>(null)
const messageFeedRef = ref<HTMLElement | null>(null)

const chatAccess = computed(() => resolveOrderChatAccessState(props.order))
const isOrderLocked = computed(
  () => chatAccess.value.kind === 'LOCKED_CLOSED' || chatAccess.value.kind === 'LOCKED_PUBLISHED_EXPIRED',
)

const unreadCount = computed(() => countOrderUnreadByAdmin(props.order))
const customerTypingText = computed(() =>
  getRemoteTypingText(orderTypingKey(props.order.id), 'CUSTOMER', props.order.customerName),
)

const typingBroadcaster = createTypingBroadcaster((isTyping) => {
  if (!isOrderLocked.value) return sendOrderAdminTyping(props.order.id, isTyping)
})

function scrollFeedToBottom() {
  nextTick(() => {
    const el = messageFeedRef.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(
  () => [props.order.id, unreadCount.value] as const,
  ([orderId, unread]) => {
    if (props.autoMarkReadOnMount && orderId && unread > 0 && !isOrderLocked.value) {
      void markOrderCustomerMessagesRead(orderId)
    }
  },
  { immediate: true },
)

watch(() => props.order.id, () => {
  typingBroadcaster.stopTyping()
  replyInput.value = ''
  feedbackError.value = ''
  feedbackStatus.value = ''
  scrollFeedToBottom()
})

watch([() => props.order.messages.length, customerTypingText], () => {
  scrollFeedToBottom()
})

onMounted(() => scrollFeedToBottom())
onBeforeUnmount(() => typingBroadcaster.stopTyping())

function handleMarkReadNow() {
  if (unreadCount.value === 0 || isOrderLocked.value) return
  void markOrderCustomerMessagesRead(props.order.id)
}

function applyQuickTemplate(kind: 'BRIEF_OK' | 'SCHEDULE_NOTE' | 'DRIVE_RESULT') {
  feedbackError.value = ''
  if (kind === 'BRIEF_OK') {
    replyInput.value = `Halo ${props.order.brandName}, brief & materi untuk pesanan ${props.order.orderCode} sudah kami terima dengan lengkap. Tim Admin segera mengonfirmasi slot tayang WITA.`
    return
  }
  if (kind === 'SCHEDULE_NOTE') {
    replyInput.value = `Halo ${props.order.brandName}, jadwal pesanan ${props.order.orderCode} siap kami kunci sesuai permintaan WITA. Mohon konfirmasi jika sudah sesuai.`
    return
  }
  replyInput.value = buildSampleAdminDriveReply(props.order.orderCode, props.order.serviceType)
}

async function handleSendReply() {
  if (isSending.value || isOrderLocked.value) return
  feedbackError.value = ''
  feedbackStatus.value = ''
  typingBroadcaster.stopTyping()
  isSending.value = true
  try {
    const res = await replyToOrderChat(props.order.id, replyInput.value)
    if (!res.ok) {
      feedbackError.value = res.error
      toastError(res.error)
      return
    }
    replyInput.value = ''
    feedbackStatus.value = 'Balasan Admin terkirim ke ruang pesanan pelanggan.'
    toastSuccess(feedbackStatus.value)
    scrollFeedToBottom()
  } finally {
    isSending.value = false
  }
}
</script>

<template>
  <section class="admin-card flex flex-col overflow-hidden rounded-2xl">
    <header
      v-if="!compactHeader"
      class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--adm-border)] px-5 py-4"
    >
      <div>
        <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
          <MessageSquareMore class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
          <span>Live Chat Admin · {{ order.orderCode }}</span>
        </div>
        <h2 class="mt-0.5 mb-0 text-[17px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
          Koordinasi Langsung dengan {{ order.brandName }}
        </h2>
      </div>
      <div class="flex items-center gap-2">
        <button
          v-if="unreadCount > 0 && !isOrderLocked"
          type="button"
          class="min-h-[34px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-3 text-[10px] font-extrabold text-white hover:bg-[#ed3541] max-lg:min-h-[44px]"
          @click="handleMarkReadNow"
        >
          Tandai Dibaca ({{ unreadCount }})
        </button>
        <span class="rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2.5 py-1 text-[10px] font-bold text-[var(--adm-text)] tabular-nums">
          {{ order.messages.length }} Pesan
        </span>
      </div>
    </header>

    <div
      v-else-if="unreadCount > 0 && !isOrderLocked"
      class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--adm-border)] bg-[var(--adm-accent-soft)] px-4 py-2.5 text-[11px]"
    >
      <span class="font-bold text-[var(--adm-accent-text)]">
        {{ unreadCount }} pesan pelanggan belum ditandai dibaca pada utas ini.
      </span>
      <button
        type="button"
        class="min-h-[32px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-3 text-[10px] font-extrabold text-white hover:bg-[#ed3541] max-lg:min-h-[44px]"
        @click="handleMarkReadNow"
      >
        Tandai Sudah Dibaca
      </button>
    </div>

    <!-- Message Feed -->
    <div
      ref="messageFeedRef"
      role="log"
      aria-live="polite"
      data-lenis-prevent
      class="editorial-scrollbar max-h-[420px] space-y-3 overflow-y-auto overscroll-contain bg-[var(--adm-surface-muted)] p-4 sm:p-5"
    >
      <p v-if="order.messages.length === 0" class="m-0 text-[13px] text-[var(--adm-text-muted)]">
        Belum ada percakapan pada pesanan ini. Kirim pesan pertama untuk menyambut pelanggan.
      </p>

      <article
        v-for="msg in order.messages"
        :key="msg.id"
        class="max-w-[90%] rounded-2xl border p-3.5 text-[13px] leading-[1.55]"
        :class="
          msg.senderRole === 'ADMIN'
            ? 'ml-auto border-[var(--adm-hero-border)] bg-[var(--adm-hero-bg)] text-white'
            : msg.senderRole === 'SYSTEM'
              ? 'mx-auto max-w-full border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text-muted)]'
              : 'mr-auto border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text)]'
        "
      >
        <div class="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold tracking-[0.8px] uppercase">
          <span :class="msg.senderRole === 'ADMIN' ? 'text-[#ff6b74]' : 'text-[var(--adm-text-muted)]'">
            {{ msg.senderName }}
          </span>
          <span class="inline-flex items-center gap-1.5 tabular-nums" :class="msg.senderRole === 'ADMIN' ? 'text-[#a6a6b0]' : 'text-[var(--adm-text-muted)]'">
            <span>{{ formatShortDateTime(msg.sentAt) }}</span>
            <span
              v-if="msg.senderRole === 'ADMIN'"
              class="inline-flex items-center"
              :title="msg.readByCustomer ? 'Sudah dibaca pelanggan' : 'Terkirim · Belum dibaca pelanggan'"
            >
              <CheckCheck
                v-if="msg.readByCustomer"
                class="h-3.5 w-3.5 text-[#ff6b74]"
                :stroke-width="2.1"
                aria-hidden="true"
              />
              <Check
                v-else
                class="h-3.5 w-3.5 text-[#888]"
                :stroke-width="2.1"
                aria-hidden="true"
              />
              <span class="sr-only">{{ msg.readByCustomer ? 'Sudah dibaca pelanggan' : 'Belum dibaca pelanggan' }}</span>
            </span>
          </span>
        </div>

        <p class="m-0 break-words whitespace-pre-line">
          <template v-for="(seg, idx) in parseChatMessageSegments(msg.text)" :key="`${msg.id}-seg-${idx}`">
            <span v-if="seg.kind === 'text'">{{ seg.value }}</span>
            <a
              v-else
              :href="seg.url"
              target="_blank"
              rel="noopener noreferrer"
              class="underline underline-offset-2"
              :class="msg.senderRole === 'ADMIN' ? 'text-[#ff858d]' : 'text-[var(--adm-accent-text)]'"
            >
              {{ seg.displayText }}
            </a>
          </template>
        </p>

        <div
          v-if="extractGoogleDriveLinks(msg.text).length > 0"
          class="mt-2.5 flex flex-wrap gap-2 border-t pt-2.5"
          :class="msg.senderRole === 'ADMIN' ? 'border-white/15' : 'border-[var(--adm-border)]'"
        >
          <template v-for="drive in extractGoogleDriveLinks(msg.text)" :key="`${msg.id}-${drive.url}`">
            <button
              v-if="drive.previewUrl"
              type="button"
              class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[#c81e2b] px-3 text-[10px] font-extrabold text-white hover:bg-[#ed3541] max-lg:min-h-[44px]"
              @click="activeDrivePreview = drive"
            >
              <Video class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>Pratinjau Video Drive</span>
            </button>
            <a
              :href="drive.url"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-[10px] font-bold no-underline max-lg:min-h-[44px]"
              :class="msg.senderRole === 'ADMIN' ? 'border-white/30 text-white hover:border-white' : 'border-[var(--adm-border-strong)] text-[var(--adm-text)]'"
            >
              <span>{{ drive.actionLabel.replace(' ↗', '') }}</span>
              <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
            </a>
          </template>
        </div>
      </article>

      <div v-if="customerTypingText" class="flex items-start" aria-live="polite">
        <div class="inline-flex items-center gap-2 rounded-2xl border border-[var(--adm-border)] bg-[var(--adm-surface)] px-3.5 py-2 text-[12px] font-medium text-[var(--adm-text-muted)]">
          <span class="h-2 w-2 rounded-full bg-[#ed3541] animate-pulse motion-reduce:animate-none" aria-hidden="true" />
          <span>{{ customerTypingText }}</span>
        </div>
      </div>
    </div>

    <!-- Reply Composer -->
    <div class="no-print border-t border-[var(--adm-border)] bg-[var(--adm-surface)] p-4 sm:p-5">
      <div
        v-if="feedbackStatus"
        role="status"
        class="adm-badge-emerald mb-3 flex items-center gap-2 rounded-xl border border-l-4 border-l-emerald-700 px-3 py-2 text-[12px] font-semibold"
      >
        <CheckCircle2 class="h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
        <span>{{ feedbackStatus }}</span>
      </div>
      <div
        v-if="feedbackError"
        role="alert"
        class="adm-badge-crimson mb-3 rounded-xl border border-l-4 border-l-[#c81e2b] px-3 py-2 text-[12px] font-semibold"
      >
        {{ feedbackError }}
      </div>

      <div
        v-if="chatAccess.kind === 'LOCKED_CLOSED' || chatAccess.kind === 'LOCKED_PUBLISHED_EXPIRED'"
        class="flex items-start gap-2 text-[12px] font-semibold text-[var(--adm-text-muted)]"
      >
        <Lock class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
        <span>{{ chatAccess.message }}</span>
      </div>

      <form v-else class="space-y-3" @submit.prevent="handleSendReply">
        <div
          v-if="chatAccess.kind === 'OPEN_GRACE_PERIOD'"
          class="adm-badge-amber flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px]"
        >
          <Clock class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
          <span>Masa tenggang chat pascatayang: <strong>{{ chatAccess.remainingLabel }}</strong> sebelum diarsipkan otomatis.</span>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="min-h-[34px] cursor-pointer rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:border-[var(--adm-border-strong)] max-lg:min-h-[44px]"
            @click="applyQuickTemplate('BRIEF_OK')"
          >
            + Brief Diterima
          </button>
          <button
            type="button"
            class="min-h-[34px] cursor-pointer rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:border-[var(--adm-border-strong)] max-lg:min-h-[44px]"
            @click="applyQuickTemplate('SCHEDULE_NOTE')"
          >
            + Konfirmasi Jadwal
          </button>
          <button
            type="button"
            class="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-[#c81e2b]/35 bg-[var(--adm-accent-soft)] px-3 text-[10px] font-bold text-[var(--adm-accent-text)] hover:border-[#c81e2b] max-lg:min-h-[44px]"
            @click="applyQuickTemplate('DRIVE_RESULT')"
          >
            <Video class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Sisip Link Drive Hasil</span>
          </button>
        </div>

        <div>
          <label :for="`admin-reply-${order.id}`" class="sr-only">Tulis balasan Admin Operasional</label>
          <textarea
            :id="`admin-reply-${order.id}`"
            v-model="replyInput"
            rows="3"
            placeholder="Tulis balasan operasional atau tempel tautan Google Drive hasil video..."
            class="w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] p-3 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
            @input="typingBroadcaster.handleInput(replyInput.trim().length > 0)"
            @blur="typingBroadcaster.stopTyping()"
          />
        </div>

        <div class="flex justify-end">
          <button
            type="submit"
            :disabled="!replyInput.trim() || isSending"
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[11px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>{{ isSending ? 'Mengirim...' : 'Kirim Balasan Admin' }}</span>
          </button>
        </div>
      </form>
    </div>

    <OrderChatDrivePreviewModal
      :attachment="activeDrivePreview"
      @close="activeDrivePreview = null"
    />
  </section>
</template>
