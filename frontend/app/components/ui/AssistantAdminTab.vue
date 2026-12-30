<script setup lang="ts">
import {
  AlertCircle,
  Check,
  CheckCheck,
  Edit3,
  MessageSquare,
  Phone,
  ReceiptText,
  Send,
  UserCheck,
} from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAppToast } from '~/composables/useAppToast'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { useCatalogData } from '~/composables/useCatalogData'
import { inquiryTypingKey, useChatTyping } from '~/composables/useChatTyping'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'
import { buildNotaSummaryTitle, formatIdr } from '~/data/catalog'
import { formatShortDateTime } from '~/data/orders'

const {
  adminContact,
  adminMessageInput,
  activeInquiryThread,
  focusRequestCounter,
  focusRequestTarget,
  fetchMyInquiries,
  markActiveInquiryRead,
  sendInquiryTyping,
  submitAdminInquiry,
} = useAssistantWidget()
const { currentCustomer } = useCustomerAuth()
const { toastError } = useAppToast()
const { getRemoteTypingText, createTypingBroadcaster } = useChatTyping()
const { accounts, packages } = useCatalogData()
const { orderDraft } = useOrderDraft()

const adminInputRef = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
const chatLogRef = ref<HTMLElement | null>(null)
const honeypotWebsite = ref('')
const isSubmitting = ref(false)
const isEditingContact = ref(false)
const submitError = ref('')
let guestShortPollTimer: ReturnType<typeof setInterval> | null = null

const isLoggedInCustomer = computed(() => Boolean(currentCustomer.value))
const showLiveChatView = computed(() => isLoggedInCustomer.value || Boolean(activeInquiryThread.value))
const threadMessages = computed(() => activeInquiryThread.value?.messages ?? [])

const adminTypingLabel = computed(() => {
  if (!isLoggedInCustomer.value || !activeInquiryThread.value) return null
  return getRemoteTypingText(
    inquiryTypingKey(activeInquiryThread.value.id),
    'ADMIN',
    'Admin Hallopedia',
  )
})

const draftSummaryLabel = computed(() =>
  orderDraft.value
    ? `${buildNotaSummaryTitle(orderDraft.value.items, accounts.value, packages.value)} (${orderDraft.value.items.length} item · ${formatIdr(orderDraft.value.totalPriceIdr)})`
    : null,
)

const typingBroadcaster = createTypingBroadcaster((isTyping) => {
  if (isLoggedInCustomer.value && activeInquiryThread.value) {
    return sendInquiryTyping(isTyping)
  }
})

function scrollToBottom() {
  nextTick(() => {
    const el = chatLogRef.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

function focusAdminInputIfRequested() {
  if (focusRequestTarget.value !== 'ADMIN_TEXTAREA') return
  nextTick(() => adminInputRef.value?.focus())
}

function handleMessageInput() {
  typingBroadcaster.handleInput(adminMessageInput.value.trim().length > 0)
}

async function handleSend() {
  if (isSubmitting.value) return
  submitError.value = ''
  typingBroadcaster.stopTyping()

  isSubmitting.value = true
  try {
    const res = await submitAdminInquiry({
      contact: adminContact.value,
      message: adminMessageInput.value,
      packageContext: draftSummaryLabel.value,
      website: honeypotWebsite.value,
      isAuthenticatedCustomer: isLoggedInCustomer.value,
    })
    if (!res.ok) {
      submitError.value = res.error
      toastError(res.error)
      return
    }
    adminMessageInput.value = ''
    isEditingContact.value = false
    scrollToBottom()
  } finally {
    isSubmitting.value = false
  }
}

function syncGuestShortPolling() {
  if (guestShortPollTimer) {
    clearInterval(guestShortPollTimer)
    guestShortPollTimer = null
  }
  // Opsi B: Authenticated customers use real-time SSE; guests use 5s short polling ONLY while Admin tab is open
  if (!import.meta.client || isLoggedInCustomer.value || !activeInquiryThread.value) return
  guestShortPollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      void fetchMyInquiries({ force: true })
    }
  }, 5_000)
}

watch(focusRequestCounter, focusAdminInputIfRequested)
watch([isLoggedInCustomer, () => activeInquiryThread.value?.id ?? null], syncGuestShortPolling)
watch([() => threadMessages.value.length, adminTypingLabel], () => {
  scrollToBottom()
  if ((activeInquiryThread.value?.unreadByCustomerCount ?? 0) > 0) {
    void markActiveInquiryRead()
  }
})

onMounted(() => {
  focusAdminInputIfRequested()
  void fetchMyInquiries({ force: true }).then(() => {
    void markActiveInquiryRead()
    syncGuestShortPolling()
    scrollToBottom()
  })
})

onBeforeUnmount(() => {
  typingBroadcaster.stopTyping()
  if (guestShortPollTimer) {
    clearInterval(guestShortPollTimer)
    guestShortPollTimer = null
  }
})
</script>

<template>
  <div
    id="assistant-panel-admin"
    role="tabpanel"
    aria-labelledby="assistant-tab-admin"
    class="flex min-h-0 flex-1 flex-col"
  >
    <!-- Mode 1: Tamu Baru (Isi Kontak 1 Kali Saja Untuk Mulai Live Chat) -->
    <div
      v-if="!showLiveChatView"
      data-lenis-prevent
      class="editorial-scrollbar flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
    >
      <p class="m-0 text-[13px] leading-[1.55] text-[#d4d4d4]">
        Masukkan kontak Anda <strong class="text-white">satu kali saja</strong> untuk memulai obrolan langsung bersama Admin PT Hallopedia.
      </p>

      <div
        v-if="draftSummaryLabel"
        class="flex items-start gap-2 rounded-xl border border-white/10 bg-[#161616] px-3.5 py-2.5 text-[12px] text-[#e5e5e5]"
      >
        <ReceiptText class="mt-0.5 h-4 w-4 shrink-0 text-[#ed3541]" aria-hidden="true" />
        <span><strong class="text-[#ff858d]">Nota terkait:</strong> {{ draftSummaryLabel }}</span>
      </div>

      <div
        v-if="submitError"
        role="alert"
        class="flex items-start gap-2 rounded-xl border border-[#ed3541]/40 bg-[#ed3541]/10 px-3.5 py-2.5 text-[12px] text-[#ff858d]"
      >
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0 text-[#ed3541]" aria-hidden="true" />
        <span>{{ submitError }}</span>
      </div>

      <form class="space-y-3" @submit.prevent="handleSend">
        <div class="sr-only" aria-hidden="true">
          <label for="floating-admin-website">Website</label>
          <input id="floating-admin-website" v-model="honeypotWebsite" type="text" name="website" tabindex="-1" autocomplete="off" />
        </div>

        <div>
          <label for="floating-admin-contact" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#d4d4d4]">
            <Phone class="h-3.5 w-3.5 text-[#a3a3a3]" aria-hidden="true" />
            <span>WhatsApp / Email Anda *</span>
          </label>
          <input
            id="floating-admin-contact"
            v-model="adminContact"
            type="text"
            required
            minlength="3"
            maxlength="120"
            placeholder="Contoh: 0812xxxx atau email aktif"
            class="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#161616] px-3.5 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>

        <div>
          <label for="floating-admin-message" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#d4d4d4]">
            <MessageSquare class="h-3.5 w-3.5 text-[#a3a3a3]" aria-hidden="true" />
            <span>Pesan Pertama untuk Admin *</span>
          </label>
          <textarea
            id="floating-admin-message"
            ref="adminInputRef"
            v-model="adminMessageInput"
            rows="3"
            required
            minlength="2"
            maxlength="1500"
            placeholder="Tulis pertanyaan atau kebutuhan kampanye Anda..."
            class="w-full resize-none rounded-xl border border-white/15 bg-[#161616] p-3.5 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>

        <button
          type="submit"
          :disabled="!adminMessageInput.trim() || adminContact.trim().length < 3 || isSubmitting"
          class="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-5 text-[13px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <Send class="h-4 w-4" aria-hidden="true" />
          <span>{{ isSubmitting ? 'Memulai Chat...' : 'Mulai Chat dengan Admin' }}</span>
        </button>
      </form>
    </div>

    <!-- Mode 2: Live Chat 2-Arah Berutas (Pelanggan Login langsung masuk · Tamu setelah isi kontak 1x) -->
    <template v-else>
      <div class="shrink-0 space-y-2 border-b border-white/10 bg-[#121212] px-3.5 py-2.5 text-[11px]">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-1.5 text-[#d4d4d4]">
            <UserCheck v-if="isLoggedInCustomer" class="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            <Phone v-else class="h-3.5 w-3.5 shrink-0 text-[#ff858d]" aria-hidden="true" />
            <span class="truncate font-semibold text-white">
              {{ isLoggedInCustomer ? (currentCustomer?.brandName || currentCustomer?.fullName) : activeInquiryThread?.contact }}
            </span>
          </div>
          <div class="flex items-center gap-1.5">
            <span
              v-if="activeInquiryThread"
              class="rounded-full px-2 py-0.5 text-[10px] font-bold"
              :class="activeInquiryThread.status === 'RESOLVED' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-[#e5e5e5]'"
            >
              {{ activeInquiryThread.status === 'RESOLVED' ? 'Selesai' : 'Aktif' }}
            </span>
            <button
              v-if="!isLoggedInCustomer"
              type="button"
              class="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2 text-[10px] font-semibold text-[#d4d4d4] hover:border-[#ed3541] hover:text-white max-lg:min-h-[44px]"
              @click="isEditingContact = !isEditingContact"
            >
              <Edit3 class="h-3 w-3" aria-hidden="true" />
              <span>{{ isEditingContact ? 'Tutup' : 'Ubah' }}</span>
            </button>
          </div>
        </div>

        <input
          v-if="isEditingContact && !isLoggedInCustomer"
          v-model="adminContact"
          type="text"
          maxlength="120"
          placeholder="Perbarui nomor WhatsApp / email Anda"
          class="min-h-[38px] w-full rounded-lg border border-white/15 bg-[#161616] px-3 text-[12px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
        />

        <div
          v-if="draftSummaryLabel"
          class="flex items-center gap-1.5 truncate text-[11px] text-[#a3a3a3]"
        >
          <ReceiptText class="h-3.5 w-3.5 shrink-0 text-[#ed3541]" aria-hidden="true" />
          <span class="truncate">Nota terkait: <strong class="text-[#e5e5e5]">{{ draftSummaryLabel }}</strong></span>
        </div>
      </div>

      <div
        ref="chatLogRef"
        role="log"
        aria-live="polite"
        aria-label="Riwayat Live Chat Admin pra-transaksi"
        data-lenis-prevent
        class="editorial-scrollbar min-h-[190px] flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
      >
        <div
          v-if="threadMessages.length === 0"
          class="rounded-2xl rounded-bl-sm border border-white/10 bg-[#171717] px-3.5 py-2.5 text-[13px] leading-[1.55] text-[#e5e5e5]"
        >
          Halo {{ currentCustomer?.fullName || '' }}! Anda sudah masuk sebagai pelanggan terdaftar — langsung ketik pesan ke Admin di bawah tanpa perlu isi email atau WhatsApp lagi.
        </div>

        <div
          v-for="msg in threadMessages"
          :key="msg.id"
          class="flex flex-col"
          :class="msg.senderRole === 'CUSTOMER' ? 'items-end' : 'items-start'"
        >
          <div
            class="max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-[13px] leading-[1.55] whitespace-pre-line break-words"
            :class="
              msg.senderRole === 'CUSTOMER'
                ? 'rounded-br-sm border-[#c81e2b] bg-[#c81e2b] text-white'
                : 'rounded-bl-sm border-white/10 bg-[#171717] text-[#e5e5e5]'
            "
          >
            {{ msg.text }}
          </div>
          <div class="mt-1 flex items-center gap-1.5 px-1 text-[11px] text-[#a3a3a3] tabular-nums">
            <span>{{ msg.senderRole === 'CUSTOMER' ? 'Anda' : 'Admin Hallopedia' }} · {{ formatShortDateTime(msg.sentAt) }}</span>
            <span
              v-if="msg.senderRole === 'CUSTOMER'"
              class="inline-flex items-center"
              :title="msg.readByAdmin ? 'Sudah dibaca Admin' : 'Terkirim · Belum dibaca Admin'"
            >
              <CheckCheck v-if="msg.readByAdmin" class="h-3.5 w-3.5 text-[#ff6b74]" aria-hidden="true" />
              <Check v-else class="h-3.5 w-3.5 text-[#888888]" aria-hidden="true" />
              <span class="sr-only">{{ msg.readByAdmin ? 'Sudah dibaca Admin' : 'Terkirim' }}</span>
            </span>
          </div>
        </div>

        <div v-if="adminTypingLabel" class="flex items-start" aria-live="polite">
          <div class="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-white/10 bg-[#171717] px-3.5 py-2 text-[12px] text-[#d4d4d4]">
            <span class="h-2 w-2 rounded-full bg-[#ed3541] animate-pulse motion-reduce:animate-none" aria-hidden="true" />
            <span>{{ adminTypingLabel }}</span>
          </div>
        </div>
      </div>

      <div
        v-if="submitError"
        role="alert"
        class="mx-3 mb-2 rounded-lg border border-[#ed3541]/40 bg-[#ed3541]/10 px-3 py-1.5 text-[11px] text-[#ff858d]"
      >
        {{ submitError }}
      </div>

      <form
        class="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#0b0b0b] p-3"
        @submit.prevent="handleSend"
      >
        <div class="sr-only" aria-hidden="true">
          <input v-model="honeypotWebsite" type="text" name="website" tabindex="-1" autocomplete="off" />
        </div>
        <label for="floating-admin-chat-input" class="sr-only">Ketik pesan untuk Admin Hallopedia</label>
        <input
          id="floating-admin-chat-input"
          ref="adminInputRef"
          v-model="adminMessageInput"
          type="text"
          maxlength="1500"
          :disabled="isSubmitting"
          placeholder="Ketik pesan ke Admin..."
          class="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-[#161616] px-3.5 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none disabled:opacity-60 max-[700px]:text-[16px]"
          @input="handleMessageInput"
          @blur="typingBroadcaster.stopTyping()"
        />
        <button
          type="submit"
          :disabled="!adminMessageInput.trim() || isSubmitting"
          aria-label="Kirim pesan ke Admin"
          class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#c81e2b] px-4 text-[12px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <Send class="h-3.5 w-3.5" aria-hidden="true" />
          <span>{{ isSubmitting ? '...' : 'Kirim' }}</span>
        </button>
      </form>
    </template>
  </div>
</template>
