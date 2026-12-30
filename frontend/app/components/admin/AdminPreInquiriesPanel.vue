<script setup lang="ts">
import { reactive, ref } from 'vue'
import { CheckCircle2, ExternalLink, Phone } from '@lucide/vue'
import { useAppToast } from '~/composables/useAppToast'
import { buildWhatsappDirectUrl } from '~/data/admin-analytics'
import type { AdminInquiryItem } from '~/data/assistant-widget'

defineProps<{
  inquiries: readonly AdminInquiryItem[]
}>()

const { replyAndResolveInquiry } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()
const replyDrafts = reactive<Record<string, string>>({})
const inquiryFeedback = ref('')
const inquiryError = ref('')
const resolvingId = ref<string | null>(null)

async function handleResolveInquiry(inquiryId: string) {
  if (resolvingId.value) return
  inquiryFeedback.value = ''
  inquiryError.value = ''
  resolvingId.value = inquiryId
  try {
    const res = await replyAndResolveInquiry(inquiryId, replyDrafts[inquiryId])
    if (!res.ok) {
      inquiryError.value = res.error
      toastError(res.error)
      return
    }
    replyDrafts[inquiryId] = ''
    inquiryFeedback.value = 'Pertanyaan pra-transaksi ditandai sudah ditanggapi dan tersimpan di server.'
    toastSuccess('Balasan Admin terkirim dan langsung muncul di widget pengunjung.')
  } finally {
    resolvingId.value = null
  }
}
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="inquiryError"
      role="alert"
      class="adm-badge-crimson rounded-xl border border-l-4 border-l-[#c81e2b] px-4 py-3 text-[13px] font-semibold"
    >
      {{ inquiryError }}
    </div>

    <div
      v-if="inquiryFeedback"
      role="status"
      class="admin-card flex items-center gap-2 rounded-xl border-l-4 border-l-[var(--adm-success-border)] px-4 py-3 text-[13px] font-semibold text-[var(--adm-text)]"
    >
      <CheckCircle2 class="h-4 w-4 shrink-0 text-[var(--adm-success-text)]" :stroke-width="2" aria-hidden="true" />
      <span>{{ inquiryFeedback }}</span>
    </div>

    <section v-if="inquiries.length === 0" class="admin-card rounded-2xl p-8 text-center">
      <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Belum Ada Pertanyaan Pra-Transaksi</h2>
      <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
        Pesan yang dikirim calon klien melalui tab "Chat Admin" pada widget asisten di halaman Katalog akan otomatis muncul di sini lengkap dengan konteks nota draft mereka.
      </p>
    </section>

    <ul v-else class="m-0 list-none space-y-4 p-0">
      <li
        v-for="(inq, idx) in inquiries"
        :key="inq.id"
        class="admin-card admin-bento-enter rounded-2xl p-5"
        :style="{ animationDelay: `${Math.min(idx, 5) * 45}ms` }"
      >
        <div class="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--adm-border)] pb-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase"
                :class="inq.status === 'RESOLVED' ? 'adm-badge-emerald' : 'adm-badge-crimson'"
              >
                {{ inq.status === 'RESOLVED' ? 'Sudah Ditanggapi' : 'Menunggu Balasan Admin' }}
              </span>
              <span class="text-[11px] font-semibold text-[var(--adm-text-muted)]">{{ inq.createdAtLabel }}</span>
            </div>
            <div class="mt-1.5 text-[15px] font-extrabold text-[var(--adm-text)]">
              Kontak Pengunjung: {{ inq.contact }}
            </div>
          </div>

          <a
            v-if="buildWhatsappDirectUrl(inq.contact)"
            :href="buildWhatsappDirectUrl(inq.contact, 'Halo Kak, terima kasih telah menghubungi Hallopedia. Terkait pertanyaan Anda:')!"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
          >
            <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Hubungi via WA</span>
            <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
          </a>
        </div>

        <div v-if="inq.packageContext" class="mt-3 rounded-xl border-l-2 border-[#c81e2b] bg-[var(--adm-surface-muted)] px-3.5 py-2 text-[12px] text-[var(--adm-text)]">
          <strong class="text-[var(--adm-accent-text)] uppercase">Nota Draft Terkait:</strong> {{ inq.packageContext }}
        </div>

        <p class="mt-3 mb-0 text-[13px] leading-[1.6] text-[var(--adm-text)]">
          {{ inq.message }}
        </p>

        <div
          v-if="inq.status === 'RESOLVED' && inq.adminReply"
          class="adm-badge-emerald mt-3 rounded-xl border border-l-4 border-l-emerald-700 px-3.5 py-2.5 text-[12px]"
        >
          <strong>Balasan Admin ({{ inq.resolvedAtLabel }}):</strong> {{ inq.adminReply }}
        </div>

        <form
          v-else
          class="mt-4 flex flex-col gap-2.5 border-t border-[var(--adm-border)] pt-3.5 sm:flex-row"
          @submit.prevent="handleResolveInquiry(inq.id)"
        >
          <label :for="`inq-reply-${inq.id}`" class="sr-only">Catatan balasan Admin untuk pengunjung</label>
          <input
            :id="`inq-reply-${inq.id}`"
            v-model="replyDrafts[inq.id]"
            type="text"
            placeholder="Tulis balasan singkat (tampil di widget pengunjung) atau kosongkan untuk catatan standar..."
            class="min-h-[44px] flex-1 rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
          />
          <button
            type="submit"
            :disabled="resolvingId === inq.id"
            class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckCircle2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            <span>{{ resolvingId === inq.id ? 'Menyimpan...' : 'Tandai Ditanggapi' }}</span>
          </button>
        </form>
      </li>
    </ul>
  </div>
</template>
