<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, CheckCheck, Send } from '@lucide/vue'
import { useAppToast } from '~/composables/useAppToast'
import { inquiryTypingKey, useChatTyping } from '~/composables/useChatTyping'
import type { AdminInquiryItem } from '~/data/assistant-widget'
import { formatShortDateTime } from '~/data/orders'

const props = defineProps<{
  inquiry: AdminInquiryItem
}>()

const { sendAdminInquiryMessage, markAdminInquiryRead, sendAdminConversationTyping } = useAdminPortal()
const { toastError } = useAppToast()
const { getRemoteTypingText, createTypingBroadcaster } = useChatTyping()

const replyInput = ref('')
const isSending = ref(false)
const feedbackError = ref('')
const messageFeedRef = ref<HTMLElement | null>(null)

const messages = computed(() => props.inquiry.messages ?? [])
const unreadCount = computed(() => props.inquiry.unreadByAdminCount ?? 0)
const visitorTypingText = computed(() => {
  if (!props.inquiry.isRegisteredCustomer) return null
  return getRemoteTypingText(
    inquiryTypingKey(props.inquiry.id),
    'CUSTOMER',
    props.inquiry.customerName || props.inquiry.contact,
  )
})

const typingBroadcaster = createTypingBroadcaster((isTyping) => {
  // Opsi B: only emit typing SSE when counterparty is an authenticated registered customer
  if (props.inquiry.isRegisteredCustomer && props.inquiry.conversationId) {
    return sendAdminConversationTyping(props.inquiry.conversationId, isTyping)
  }
})

function scrollFeedToBottom() {
  nextTick(() => {
    const el = messageFeedRef.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

watch(
  () => props.inquiry.id,
  () => {
    typingBroadcaster.stopTyping()
    replyInput.value = ''
    feedbackError.value = ''
    if (unreadCount.value > 0) void markAdminInquiryRead(props.inquiry.id)
    scrollFeedToBottom()
  },
  { immediate: true },
)

watch([() => messages.value.length, visitorTypingText], () => {
  scrollFeedToBottom()
  if (unreadCount.value > 0) void markAdminInquiryRead(props.inquiry.id)
})

onMounted(() => scrollFeedToBottom())
onBeforeUnmount(() => typingBroadcaster.stopTyping())

function applyQuickTemplate(kind: 'ALL_IN' | 'VISIT' | 'CHECKOUT') {
  feedbackError.value = ''
  if (kind === 'ALL_IN') {
    replyInput.value =
      'Halo Kak! Paket Hemat All In Feed/Reels tersedia mulai Rp 1.000.000 (3 akun), Rp 1.500.000 (5 akun), hingga Rp 2.500.000 (10 akun bebas pilih). Mau dibantu rekomendasikan akun wilayah Samarinda atau Balikpapan?'
  } else if (kind === 'VISIT') {
    replyInput.value =
      'Halo Kak! Paket Visit + Talent seharga Rp 2.500.000 sudah termasuk tim produksi & talent ke lokasi, tayang Reels & Story di 5 akun utama + mirroring TikTok @hallopedia.id. Boleh info rencana lokasi & tanggal liputannya?'
  } else {
    replyInput.value =
      'Silakan langsung pilih akun/paketnya di halaman Katalog lalu klik Lanjut Checkout ya Kak. Tersedia pembayaran Penuh, DP 50%, maupun Invoice Resmi untuk instansi.'
  }
  typingBroadcaster.handleInput(true)
}

async function handleSendReply() {
  if (isSending.value) return
  const text = replyInput.value.trim()
  if (!text) return
  feedbackError.value = ''
  typingBroadcaster.stopTyping()
  isSending.value = true
  try {
    const res = await sendAdminInquiryMessage(props.inquiry.id, text)
    if (!res.ok) {
      feedbackError.value = res.error
      toastError(res.error)
      return
    }
    replyInput.value = ''
    scrollFeedToBottom()
  } finally {
    isSending.value = false
  }
}
</script>

<template>
  <section class="admin-card flex flex-col overflow-hidden rounded-2xl">
    <div
      v-if="unreadCount > 0"
      class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--adm-border)] bg-[var(--adm-accent-soft)] px-4 py-2.5 text-[11px]"
    >
      <span class="font-bold text-[var(--adm-accent-text)]">
        {{ unreadCount }} pesan baru dari pengunjung pada utas ini.
      </span>
      <button
        type="button"
        class="min-h-[32px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-3 text-[10px] font-extrabold text-white hover:bg-[#ed3541] max-lg:min-h-[44px]"
        @click="markAdminInquiryRead(inquiry.id)"
      >
        Tandai Sudah Dibaca
      </button>
    </div>

    <div
      ref="messageFeedRef"
      role="log"
      aria-live="polite"
      aria-label="Riwayat percakapan Tanya Katalog"
      data-lenis-prevent
      class="editorial-scrollbar max-h-[420px] min-h-[260px] space-y-3 overflow-y-auto overscroll-contain bg-[var(--adm-surface-muted)] p-4 sm:p-5"
    >
      <p v-if="messages.length === 0" class="m-0 text-[13px] text-[var(--adm-text-muted)]">
        Belum ada riwayat pesan pada utas ini.
      </p>

      <article
        v-for="msg in messages"
        :key="msg.id"
        class="max-w-[90%] rounded-2xl border p-3.5 text-[13px] leading-[1.55]"
        :class="
          msg.senderRole === 'ADMIN'
            ? 'ml-auto border-[var(--adm-hero-border)] bg-[var(--adm-hero-bg)] text-white'
            : 'mr-auto border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text)]'
        "
      >
        <div class="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold tracking-[0.8px] uppercase">
          <span :class="msg.senderRole === 'ADMIN' ? 'text-[#ff6b74]' : 'text-[var(--adm-text-muted)]'">
            {{ msg.senderRole === 'ADMIN' ? msg.senderName : (inquiry.customerName || inquiry.contact) }}
          </span>
          <span
            class="inline-flex items-center gap-1.5 tabular-nums"
            :class="msg.senderRole === 'ADMIN' ? 'text-[#a6a6b0]' : 'text-[var(--adm-text-muted)]'"
          >
            <span>{{ formatShortDateTime(msg.sentAt) }}</span>
            <span
              v-if="msg.senderRole === 'ADMIN'"
              class="inline-flex items-center"
              :title="msg.readByCustomer ? 'Sudah dibaca pengunjung' : 'Terkirim · Belum dibaca pengunjung'"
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
              <span class="sr-only">{{ msg.readByCustomer ? 'Sudah dibaca pengunjung' : 'Belum dibaca' }}</span>
            </span>
          </span>
        </div>
        <p class="m-0 break-words whitespace-pre-line">{{ msg.text }}</p>
      </article>

      <div v-if="visitorTypingText" class="flex items-start" aria-live="polite">
        <div class="inline-flex items-center gap-2 rounded-2xl border border-[var(--adm-border)] bg-[var(--adm-surface)] px-3.5 py-2 text-[12px] font-medium text-[var(--adm-text-muted)]">
          <span class="h-2 w-2 rounded-full bg-[#ed3541] animate-pulse motion-reduce:animate-none" aria-hidden="true" />
          <span>{{ visitorTypingText }}</span>
        </div>
      </div>
    </div>

    <div class="no-print border-t border-[var(--adm-border)] bg-[var(--adm-surface)] p-4 sm:p-5">
      <div
        v-if="feedbackError"
        role="alert"
        class="adm-badge-crimson mb-3 rounded-xl border border-l-4 border-l-[#c81e2b] px-3 py-2 text-[12px] font-semibold"
      >
        {{ feedbackError }}
      </div>

      <form class="space-y-3" @submit.prevent="handleSendReply">
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="min-h-[34px] cursor-pointer rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:border-[var(--adm-border-strong)] max-lg:min-h-[44px]"
            @click="applyQuickTemplate('ALL_IN')"
          >
            + Info Paket All In
          </button>
          <button
            type="button"
            class="min-h-[34px] cursor-pointer rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:border-[var(--adm-border-strong)] max-lg:min-h-[44px]"
            @click="applyQuickTemplate('VISIT')"
          >
            + Info Visit + Talent
          </button>
          <button
            type="button"
            class="min-h-[34px] cursor-pointer rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:border-[var(--adm-border-strong)] max-lg:min-h-[44px]"
            @click="applyQuickTemplate('CHECKOUT')"
          >
            + Arahkan ke Checkout
          </button>
        </div>

        <div>
          <label :for="`admin-inquiry-reply-${inquiry.id}`" class="sr-only">Tulis balasan Admin untuk percakapan pra-transaksi</label>
          <textarea
            :id="`admin-inquiry-reply-${inquiry.id}`"
            v-model="replyInput"
            rows="3"
            maxlength="1500"
            placeholder="Tulis balasan langsung ke widget Chat Admin pengunjung..."
            class="w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] p-3 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
            @input="typingBroadcaster.handleInput(replyInput.trim().length > 0)"
            @blur="typingBroadcaster.stopTyping()"
          />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] text-[var(--adm-text-muted)]">
            {{
              inquiry.isRegisteredCustomer
                ? 'Pelanggan terdaftar · Real-time SSE, ✓✓ & typing aktif'
                : 'Pengunjung tamu · Sinkron otomatis tiap 5 detik saat tab dibuka'
            }}
          </span>
          <button
            type="submit"
            :disabled="!replyInput.trim() || isSending"
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[11px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>{{ isSending ? 'Mengirim...' : 'Kirim Balasan' }}</span>
          </button>
        </div>
      </form>
    </div>
  </section>
</template>
