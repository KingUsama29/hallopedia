<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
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
  submitAdminInquiry,
} = useAssistantWidget()

const { accounts, packages } = useCatalogData()
const { orderDraft } = useOrderDraft()
const adminTextareaRef = ref<HTMLTextAreaElement | null>(null)
const honeypotWebsite = ref('')
const isSubmitting = ref(false)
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
      return
    }
    adminMessageInput.value = ''
    submitSuccess.value =
      'Pertanyaan Anda masuk ke Inbox Admin Hallopedia. Tim kami akan menghubungi Anda melalui kontak yang tercantum.'
  } finally {
    isSubmitting.value = false
  }
}

watch(focusRequestCounter, focusAdminInputIfRequested)
onMounted(focusAdminInputIfRequested)
</script>

<template>
  <div
    id="assistant-panel-admin"
    role="tabpanel"
    aria-labelledby="assistant-tab-admin"
    data-lenis-prevent
    class="editorial-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4"
  >
    <p class="mt-0 mb-3 text-[12px] leading-[1.55] text-[#ccc]">
      Punya permintaan khusus atau ingin dibantu Admin langsung? Kirim pertanyaan Anda di sini agar segera ditindaklanjuti oleh Admin PT Hallopedia.
    </p>

    <div
      v-if="draftSummaryLabel"
      class="mb-3 border border-[#292929] bg-[#141414] px-3 py-2 text-[11px] text-[#ccc]"
    >
      <span class="font-bold text-[#ed3541]">NOTA TERKAIT:</span>
      {{ draftSummaryLabel }}
    </div>

    <div
      v-if="submitSuccess"
      role="status"
      class="mb-3 border-l-2 border-emerald-500 bg-[#141414] px-3 py-2.5 text-[11px] leading-[1.5] text-emerald-300"
    >
      {{ submitSuccess }}
    </div>

    <div
      v-if="submitError"
      role="alert"
      class="mb-3 border-l-2 border-[#ed3541] bg-[#141414] px-3 py-2.5 text-[11px] leading-[1.5] text-[#ff858d]"
    >
      {{ submitError }}
    </div>

    <div v-if="adminInquiries.length > 0" class="mb-4 border-b border-[#292929] pb-3.5">
      <div class="mb-2 text-[10px] font-bold tracking-[1.4px] text-[#a3a3a3] uppercase">
        PERTANYAAN TERKIRIM SESI INI ({{ adminInquiries.length }})
      </div>
      <div class="space-y-2">
        <div
          v-for="item in adminInquiries"
          :key="item.id"
          class="border border-[#292929] bg-[#141414] p-3 text-[12px]"
        >
          <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase">
            <span
              class="inline-flex items-center gap-1.5 font-bold"
              :class="item.status === 'RESOLVED' ? 'text-emerald-400' : 'text-[#ed3541]'"
            >
              <span
                class="h-[6px] w-[6px] rounded-full"
                :class="item.status === 'RESOLVED' ? 'bg-emerald-400' : 'bg-[#ed3541]'"
                aria-hidden="true"
              ></span>
              {{ item.status === 'RESOLVED' ? 'DITANGGAPI ADMIN' : 'MENUNGGU BALASAN ADMIN' }}
            </span>
            <span class="text-[#a3a3a3]">{{ item.resolvedAtLabel || item.createdAtLabel }}</span>
          </div>
          <p class="mt-1.5 mb-0 leading-[1.5] text-white">{{ item.message }}</p>
          <p
            v-if="item.adminReply"
            class="mt-2 mb-0 border-l-2 border-emerald-500 bg-[#0b0b0b] px-2.5 py-2 text-[11px] leading-[1.5] text-[#e5e5e5]"
          >
            <strong class="text-emerald-400">Admin:</strong> {{ item.adminReply }}
          </p>
        </div>
      </div>
    </div>

    <form class="space-y-2.5" @submit.prevent="handleSubmitAdminInquiry">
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
        <label for="floating-admin-contact" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[#a3a3a3] uppercase">
          WHATSAPP / EMAIL KONTAK *
        </label>
        <input
          id="floating-admin-contact"
          v-model="adminContact"
          type="text"
          required
          minlength="3"
          maxlength="120"
          placeholder="Contoh: 0812xxxx atau email aktif Anda"
          class="min-h-[44px] w-full border border-[#292929] bg-[#141414] px-3 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
        />
      </div>

      <div>
        <label for="floating-admin-message" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[#a3a3a3] uppercase">
          PESAN UNTUK ADMIN *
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
          class="w-full resize-none border border-[#292929] bg-[#141414] p-3 text-[13px] text-white placeholder-[#888888] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
        ></textarea>
      </div>

      <button
        type="submit"
        :disabled="!adminMessageInput.trim() || !adminContact.trim() || isSubmitting"
        class="min-h-[44px] w-full cursor-pointer bg-[#c81e2b] px-4 text-[11px] font-bold tracking-[1.4px] text-white uppercase transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {{ isSubmitting ? 'MENGIRIM KE ADMIN...' : 'KIRIM KE ADMIN & TUNGGU BALASAN' }}
      </button>
    </form>
  </div>
</template>
