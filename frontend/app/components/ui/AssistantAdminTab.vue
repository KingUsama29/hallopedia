<script setup lang="ts">
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MessageSquare,
  Phone,
  ReceiptText,
  RefreshCw,
  Send,
} from '@lucide/vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useAppToast } from '~/composables/useAppToast'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { useCatalogData } from '~/composables/useCatalogData'
import { useOrderDraft } from '~/composables/useOrderDraft'
import { buildNotaSummaryTitle, formatIdr } from '~/data/catalog'

const {
  adminContact,
  adminMessageInput,
  adminInquiries,
  focusRequestCounter,
  focusRequestTarget,
  fetchMyInquiries,
  markResolvedInquiriesSeen,
  submitAdminInquiry,
} = useAssistantWidget()
const { toastSuccess, toastError } = useAppToast()

const { accounts, packages } = useCatalogData()
const { orderDraft } = useOrderDraft()
const adminTextareaRef = ref<HTMLTextAreaElement | null>(null)
const honeypotWebsite = ref('')
const isSubmitting = ref(false)
const isRefreshing = ref(false)
const submitError = ref('')
const submitSuccess = ref('')

const draftSummaryLabel = computed(() =>
  orderDraft.value
    ? `${buildNotaSummaryTitle(orderDraft.value.items, accounts.value, packages.value)} (${orderDraft.value.items.length} item · ${formatIdr(orderDraft.value.totalPriceIdr)})`
    : null,
)

function focusAdminInputIfRequested() {
  if (focusRequestTarget.value !== 'ADMIN_TEXTAREA') return
  nextTick(() => adminTextareaRef.value?.focus())
}

async function handleSubmitAdminInquiry() {
  if (isSubmitting.value) return
  submitError.value = ''
  submitSuccess.value = ''

  isSubmitting.value = true
  try {
    const res = await submitAdminInquiry({
      contact: adminContact.value,
      message: adminMessageInput.value,
      packageContext: draftSummaryLabel.value,
      website: honeypotWebsite.value,
    })
    if (!res.ok) {
      submitError.value = res.error
      toastError(res.error)
      return
    }
    adminMessageInput.value = ''
    submitSuccess.value =
      'Pertanyaan Anda masuk ke Inbox Admin Hallopedia. Balasan Admin akan otomatis muncul di riwayat bawah ini.'
    toastSuccess('Pertanyaan terkirim ke Admin Hallopedia.')
  } finally {
    isSubmitting.value = false
  }
}

async function handleManualRefresh() {
  if (isRefreshing.value) return
  isRefreshing.value = true
  try {
    await fetchMyInquiries({ force: true })
    markResolvedInquiriesSeen()
  } finally {
    isRefreshing.value = false
  }
}

watch(focusRequestCounter, focusAdminInputIfRequested)
onMounted(() => {
  focusAdminInputIfRequested()
  void fetchMyInquiries({ force: true }).then(() => markResolvedInquiriesSeen())
})
</script>

<template>
  <div
    id="assistant-panel-admin"
    role="tabpanel"
    aria-labelledby="assistant-tab-admin"
    data-lenis-prevent
    class="editorial-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4"
  >
    <p class="mt-0 mb-3 text-[13px] leading-[1.55] text-[#d4d4d4]">
      Punya permintaan khusus atau ingin dibantu Admin langsung? Kirim pertanyaan Anda di sini agar segera ditindaklanjuti tim PT Hallopedia.
    </p>

    <div
      v-if="draftSummaryLabel"
      class="mb-3 flex items-start gap-2 rounded-xl border border-white/10 bg-[#161616] px-3.5 py-2.5 text-[12px] text-[#e5e5e5]"
    >
      <ReceiptText class="mt-0.5 h-4 w-4 shrink-0 text-[#ed3541]" aria-hidden="true" />
      <span><strong class="text-[#ff858d]">Nota terkait:</strong> {{ draftSummaryLabel }}</span>
    </div>

    <div
      v-if="submitSuccess"
      role="status"
      class="mb-3 flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-[12px] leading-[1.5] text-emerald-300"
    >
      <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
      <span>{{ submitSuccess }}</span>
    </div>

    <div
      v-if="submitError"
      role="alert"
      class="mb-3 flex items-start gap-2 rounded-xl border border-[#ed3541]/40 bg-[#ed3541]/10 px-3.5 py-2.5 text-[12px] leading-[1.5] text-[#ff858d]"
    >
      <AlertCircle class="mt-0.5 h-4 w-4 shrink-0 text-[#ed3541]" aria-hidden="true" />
      <span>{{ submitError }}</span>
    </div>

    <div v-if="adminInquiries.length > 0" class="mb-4 border-b border-white/10 pb-3.5">
      <div class="mb-2 flex items-center justify-between gap-2">
        <span class="text-[11px] font-bold text-[#a3a3a3]">
          Riwayat &amp; Balasan Admin ({{ adminInquiries.length }})
        </span>
        <button
          type="button"
          :disabled="isRefreshing"
          class="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 text-[11px] font-semibold text-[#d4d4d4] transition-colors hover:border-[#ed3541] hover:text-white disabled:opacity-50 max-lg:min-h-[44px]"
          @click="handleManualRefresh"
        >
          <RefreshCw class="h-3 w-3" :class="isRefreshing ? 'animate-spin' : ''" aria-hidden="true" />
          <span>{{ isRefreshing ? 'Memuat...' : 'Cek Balasan' }}</span>
        </button>
      </div>
      <div class="space-y-2">
        <div
          v-for="item in adminInquiries"
          :key="item.id"
          class="rounded-xl border border-white/10 bg-[#161616] p-3 text-[12px]"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span
              class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-bold"
              :class="item.status === 'RESOLVED' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-[#ed3541]/15 text-[#ff858d]'"
            >
              <CheckCircle2 v-if="item.status === 'RESOLVED'" class="h-3 w-3" aria-hidden="true" />
              <Clock v-else class="h-3 w-3" aria-hidden="true" />
              <span>{{ item.status === 'RESOLVED' ? 'Ditanggapi Admin' : 'Menunggu Balasan' }}</span>
            </span>
            <span class="text-[#a3a3a3] tabular-nums">{{ item.resolvedAtLabel || item.createdAtLabel }}</span>
          </div>
          <p class="mt-2 mb-0 text-[13px] leading-[1.5] text-white">{{ item.message }}</p>
          <p
            v-if="item.adminReply"
            class="mt-2 mb-0 rounded-lg border-l-2 border-emerald-500 bg-[#0b0b0b] px-3 py-2 text-[12px] leading-[1.5] text-[#e5e5e5]"
          >
            <strong class="text-emerald-400">Admin:</strong> {{ item.adminReply }}
          </p>
        </div>
      </div>
    </div>

    <form class="space-y-3" @submit.prevent="handleSubmitAdminInquiry">
      <!-- Anti-bot honeypot field (hidden from assistive tech and human visitors) -->
      <div class="sr-only" aria-hidden="true">
        <label for="floating-admin-website">Website</label>
        <input
          id="floating-admin-website"
          v-model="honeypotWebsite"
          type="text"
          name="website"
          tabindex="-1"
          autocomplete="off"
        />
      </div>

      <div>
        <label for="floating-admin-contact" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#d4d4d4]">
          <Phone class="h-3.5 w-3.5 text-[#a3a3a3]" aria-hidden="true" />
          <span>WhatsApp / Email Kontak *</span>
        </label>
        <input
          id="floating-admin-contact"
          v-model="adminContact"
          type="text"
          required
          minlength="3"
          maxlength="120"
          placeholder="Contoh: 0812xxxx atau email aktif Anda"
          class="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#161616] px-3.5 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
        />
      </div>

      <div>
        <label for="floating-admin-message" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#d4d4d4]">
          <MessageSquare class="h-3.5 w-3.5 text-[#a3a3a3]" aria-hidden="true" />
          <span>Pesan untuk Admin *</span>
        </label>
        <textarea
          id="floating-admin-message"
          ref="adminTextareaRef"
          v-model="adminMessageInput"
          rows="3"
          required
          minlength="5"
          maxlength="1500"
          placeholder="Tulis pertanyaan atau detail kampanye Anda untuk Admin..."
          class="w-full resize-none rounded-xl border border-white/15 bg-[#161616] p-3.5 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
        ></textarea>
      </div>

      <button
        type="submit"
        :disabled="!adminMessageInput.trim() || !adminContact.trim() || isSubmitting"
        class="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-5 text-[13px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <Send class="h-4 w-4" aria-hidden="true" />
        <span>{{ isSubmitting ? 'Mengirim ke Admin...' : 'Kirim ke Admin & Tunggu Balasan' }}</span>
      </button>
    </form>
  </div>
</template>
