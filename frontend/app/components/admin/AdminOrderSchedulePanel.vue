<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { AlertTriangle, CalendarCheck2, CheckCircle2, Copy, ExternalLink, Link2, Lock } from '@lucide/vue'
import WitaDateTimePicker from '~/components/portal/WitaDateTimePicker.vue'
import { useAppToast } from '~/composables/useAppToast'
import { CONTENT_FORMAT_LABELS, formatIdr, sanitizeInstagramPermalink } from '~/data/catalog'
import { getLocalTodayIsoDate, isScheduleDateTimeInFuture, type OrderRecord } from '~/data/orders'

const props = defineProps<{ order: OrderRecord }>()

const { confirmOrderSchedule, markOrderPublished } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()

const todayIso = getLocalTodayIsoDate()
const scheduleDate = ref('')
const scheduleTimeWita = ref('')
const instagramPermalink = ref('')
const slotPermalinkInputs = reactive<Record<string, string>>({})
const statusFeedback = ref('')
const errorFeedback = ref('')
const conflictWarning = ref('')
const forceOverrideReason = ref('')
const isSubmitting = ref(false)

const isClosedOrder = computed(() => props.order.status === 'CANCELLED' || props.order.status === 'EXPIRED')
const isAwaitingPaymentOrApproval = computed(
  () => props.order.status === 'PENDING_PAYMENT' || props.order.status === 'WAITING_INVOICE_APPROVAL',
)
const hasUnsettledDpRemaining = computed(
  () => !isClosedOrder.value && props.order.paymentSummary.scheme === 'DP' && props.order.paymentSummary.paidIdr > 0 && props.order.paymentSummary.remainingIdr > 0,
)
const isPerSlotPublishMode = computed(
  () => props.order.schedules.length > 1 && props.order.distributionMode !== 'COLLAB_POST',
)

function syncSlotPermalinkInputs() {
  for (const key of Object.keys(slotPermalinkInputs)) delete slotPermalinkInputs[key]
  for (const slot of props.order.schedules) slotPermalinkInputs[slot.id] = slot.publishedPermalink ?? ''
}

watch(
  () => props.order.id,
  () => {
    scheduleDate.value = props.order.schedulePreference?.preferredDate ?? props.order.targetPublishDate ?? ''
    scheduleTimeWita.value = props.order.schedulePreference?.preferredTimeWita ?? '19:00'
    instagramPermalink.value = props.order.schedules.find((s) => s.publishedPermalink)?.publishedPermalink ?? ''
    syncSlotPermalinkInputs()
    statusFeedback.value = ''
    errorFeedback.value = ''
    conflictWarning.value = ''
    forceOverrideReason.value = ''
  },
  { immediate: true },
)

watch(
  () => props.order.schedules.map((s) => `${s.id}:${s.publishedPermalink ?? ''}`).join('|'),
  () => {
    for (const slot of props.order.schedules) {
      if (slotPermalinkInputs[slot.id] === undefined) slotPermalinkInputs[slot.id] = slot.publishedPermalink ?? ''
    }
  },
)

function failValidation(message: string) {
  errorFeedback.value = message
  toastError(message)
}

function applyFirstLinkToEmptySlots() {
  const firstId = props.order.schedules[0]?.id
  const firstUrl = firstId ? (slotPermalinkInputs[firstId] ?? '').trim() : ''
  if (!firstUrl) return
  for (const slot of props.order.schedules) {
    if (!(slotPermalinkInputs[slot.id] ?? '').trim()) slotPermalinkInputs[slot.id] = firstUrl
  }
}

async function handleConfirmSchedule(force = false) {
  if (isSubmitting.value) return
  statusFeedback.value = ''
  errorFeedback.value = ''
  if (!scheduleDate.value.trim()) { failValidation('Pilih tanggal tayang/kunjungan terlebih dahulu.'); return }
  if (!scheduleTimeWita.value.trim()) { failValidation('Pilih jam konfirmasi WITA terlebih dahulu.'); return }
  if (!isScheduleDateTimeInFuture(scheduleDate.value, scheduleTimeWita.value)) {
    failValidation('Tanggal dan jam WITA tidak boleh berada di masa lalu.')
    return
  }
  if (force && forceOverrideReason.value.trim().length < 5) {
    failValidation('Isi alasan override bentrok minimal 5 karakter.')
    return
  }
  isSubmitting.value = true
  try {
    const res = await confirmOrderSchedule(props.order.id, {
      date: scheduleDate.value,
      timeWita: scheduleTimeWita.value,
      ...(force ? { force: true, forceReason: forceOverrideReason.value.trim() } : {}),
    })
    if (!res.ok) {
      if (res.isConflict) { conflictWarning.value = res.error; toastError(res.error, 'Bentrok Jadwal WITA') }
      else { conflictWarning.value = ''; failValidation(res.error) }
      return
    }
    conflictWarning.value = ''
    forceOverrideReason.value = ''
    statusFeedback.value = 'Jadwal resmi WITA berhasil dikonfirmasi dan dikirim ke pelanggan.'
    toastSuccess(statusFeedback.value)
  } finally {
    isSubmitting.value = false
  }
}

async function handleMarkPublished() {
  if (isSubmitting.value) return
  statusFeedback.value = ''
  errorFeedback.value = ''
  if (isPerSlotPublishMode.value) {
    const missing = props.order.schedules.filter((s) => !(slotPermalinkInputs[s.id] ?? '').trim())
    if (missing.length > 0) {
      failValidation(`Isi tautan bukti Instagram untuk semua akun (${missing.map((s) => s.accountHandle).join(', ')}).`)
      return
    }
  }
  isSubmitting.value = true
  try {
    const payload = isPerSlotPublishMode.value
      ? { slotPermalinks: props.order.schedules.map((s) => ({ scheduleId: s.id, instagramUrl: (slotPermalinkInputs[s.id] ?? '').trim() })) }
      : { instagramUrl: instagramPermalink.value }
    const res = await markOrderPublished(props.order.id, payload)
    if (!res.ok) { failValidation(res.error); return }
    statusFeedback.value = isPerSlotPublishMode.value
      ? `Pesanan ditandai SUDAH TAYANG dengan ${props.order.schedules.length} tautan bukti Instagram per akun.`
      : 'Pesanan ditandai SUDAH TAYANG beserta tautan bukti Instagram.'
    toastSuccess(statusFeedback.value)
  } finally {
    isSubmitting.value = false
  }
}

function safePermalink(url: string | null | undefined): string | null {
  return url ? sanitizeInstagramPermalink(url) : null
}

function scheduleStatusLabel(status: OrderRecord['schedules'][number]['status']): string {
  if (status === 'PUBLISHED') return 'SUDAH TAYANG'
  if (status === 'CONFIRMED') return 'TERKONFIRMASI'
  return 'TERENCANA'
}
</script>

<template>
  <section class="admin-card rounded-2xl p-5 sm:p-6">
    <header class="border-b border-[var(--adm-border)] pb-3.5">
      <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
        <CalendarCheck2 class="h-3.5 w-3.5 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
        <span>Penjadwalan WITA &amp; Bukti Tayang</span>
      </div>
      <h2 class="mt-1 mb-0 text-[17px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
        {{ order.serviceType === 'VISIT_PRODUCTION' ? 'Konfirmasi Jadwal Kunjungan & Publikasi' : 'Konfirmasi Slot Publikasi Langsung' }}
      </h2>
    </header>

    <div
      v-if="statusFeedback"
      role="status"
      class="adm-badge-emerald mt-4 flex items-center gap-2 rounded-xl border border-l-4 border-l-emerald-700 px-3.5 py-2.5 text-[12px] font-semibold"
    >
      <CheckCircle2 class="h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
      <span>{{ statusFeedback }}</span>
    </div>
    <div
      v-if="errorFeedback"
      role="alert"
      class="adm-badge-crimson mt-4 rounded-xl border border-l-4 border-l-[#c81e2b] px-3.5 py-2.5 text-[12px] font-semibold"
    >
      {{ errorFeedback }}
    </div>

    <div v-if="isClosedOrder" class="mt-4 flex items-start gap-2.5 rounded-xl bg-[var(--adm-surface-muted)] p-4 text-[13px] text-[var(--adm-text-muted)]">
      <Lock class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
      <span>Pesanan ini berstatus <strong class="text-[var(--adm-text)]">{{ order.status === 'EXPIRED' ? 'Kedaluwarsa' : 'Dibatalkan' }}</strong>. Perubahan jadwal dan status tayang dinonaktifkan.</span>
    </div>

    <div
      v-else-if="isAwaitingPaymentOrApproval"
      class="no-print mt-4 rounded-xl border border-[var(--adm-hero-border)] bg-[var(--adm-hero-bg)] p-4 text-[var(--adm-hero-text)]"
    >
      <div class="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[1.3px] text-[#ff6b74] uppercase print:text-[#b81d28]">
        <Lock class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        <span>Penjadwalan Terkunci Sebelum Pembayaran / ACC Invoice</span>
      </div>
      <p class="mt-1.5 mb-0 text-[12px] leading-[1.6] text-[var(--adm-hero-muted)]">
        <template v-if="order.status === 'WAITING_INVOICE_APPROVAL'">
          Setujui pengajuan Invoice pada panel <strong class="text-[var(--adm-hero-text)]">Verifikasi Keuangan</strong> di atas terlebih dahulu agar slot jadwal WITA dan bukti tayang dapat dibuka.
        </template>
        <template v-else>
          Pelanggan belum menyelesaikan pembayaran awal (DP 50% atau Penuh). Slot jadwal &amp; tim Visit baru boleh dikunci setelah pembayaran terkonfirmasi.
        </template>
      </p>
    </div>

    <div v-else class="no-print mt-4 space-y-4">
      <div
        v-if="hasUnsettledDpRemaining"
        class="adm-badge-amber flex items-start gap-2.5 rounded-xl border border-l-4 border-l-amber-600 px-3.5 py-2.5 text-[12px]"
      >
        <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
        <span>
          <strong>Perhatian Pelunasan DP:</strong> Sisa tagihan <strong>{{ formatIdr(order.paymentSummary.remainingIdr) }}</strong> belum dilunasi pelanggan. Pastikan pelunasan selesai sebelum konten ditayangkan final.
        </span>
      </div>

      <form novalidate class="space-y-4 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-4 text-[var(--adm-text)]" @submit.prevent="handleConfirmSchedule(false)">
        <div class="text-[11px] font-extrabold tracking-[1.1px] text-[var(--adm-text)] uppercase">
          1. Tetapkan Jadwal Resmi (WITA)
        </div>
        <WitaDateTimePicker
          v-model:date="scheduleDate"
          v-model:time-wita="scheduleTimeWita"
          :min-date="todayIso"
          :date-label="order.serviceType === 'VISIT_PRODUCTION' ? 'TANGGAL KUNJUNGAN / LIPUTAN' : 'TANGGAL TAYANG RESMI'"
          time-label="JAM KONFIRMASI (WITA)"
          preview-label="JADWAL RESMI YANG AKAN DIKIRIM KE PELANGGAN"
          :required="true"
          date-id="admin-schedule-date"
          time-id="admin-schedule-time"
        />
        <div v-if="conflictWarning" class="adm-badge-amber space-y-2.5 rounded-xl border border-l-4 border-l-amber-600 p-3.5 text-[12px]">
          <div class="font-bold">{{ conflictWarning }}</div>
          <p class="m-0 text-[11px]">Geser jam/tanggal di atas, atau tulis alasan operasional untuk tetap mengunci jadwal bentrok:</p>
          <input
            v-model="forceOverrideReason"
            type="text"
            maxlength="240"
            placeholder="Contoh: Tim produksi ke-2 siap meliput di jam yang sama"
            class="min-h-[42px] w-full rounded-lg border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3 text-[12px] text-[var(--adm-text)]"
          />
          <button
            type="button"
            :disabled="isSubmitting"
            class="min-h-[40px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541] disabled:opacity-60"
            @click="handleConfirmSchedule(true)"
          >
            {{ isSubmitting ? 'Menyimpan...' : 'Tetap Kunci Jadwal (Override Bentrok)' }}
          </button>
        </div>
        <button
          type="submit"
          :disabled="isSubmitting"
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-5 text-[11px] font-extrabold text-[var(--adm-pill-active-text)] transition-colors hover:bg-[#c81e2b] hover:text-white disabled:opacity-60"
        >
          <CalendarCheck2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>{{ isSubmitting ? 'Menyimpan...' : 'Konfirmasi Jadwal Resmi WITA' }}</span>
        </button>
      </form>

      <form novalidate class="space-y-3 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-4" @submit.prevent="handleMarkPublished">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-[11px] font-extrabold tracking-[1.1px] text-[var(--adm-text)] uppercase">
            2. Tandai Sudah Tayang &amp; Lampirkan Permalink Instagram
          </div>
          <button
            v-if="isPerSlotPublishMode"
            type="button"
            class="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3 text-[10px] font-bold text-[var(--adm-text)] hover:border-[#c81e2b] hover:text-[var(--adm-accent-text)] max-lg:min-h-[44px]"
            @click="applyFirstLinkToEmptySlots"
          >
            <Copy class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
            <span>Salin Link Pertama ke Slot Kosong</span>
          </button>
        </div>

        <div v-if="isPerSlotPublishMode" class="space-y-2.5">
          <p class="m-0 text-[12px] text-[var(--adm-text-muted)]">
            Mode publikasi terpisah per akun ({{ order.schedules.length }} slot): masukkan tautan postingan/story Instagram masing-masing akun di bawah ini.
          </p>
          <div v-for="(slot, idx) in order.schedules" :key="slot.id">
            <label :for="`admin-ig-slot-${slot.id}`" class="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[var(--adm-text)]">
              <span>{{ idx + 1 }}. {{ slot.accountHandle }}</span>
              <span v-if="slot.contentFormat" class="rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface)] px-2 py-0.5 text-[9px] font-bold text-[var(--adm-text-muted)] uppercase">
                {{ CONTENT_FORMAT_LABELS[slot.contentFormat] }}
              </span>
            </label>
            <input
              :id="`admin-ig-slot-${slot.id}`"
              v-model="slotPermalinkInputs[slot.id]"
              type="url"
              required
              :placeholder="`https://www.instagram.com/reel/... (${slot.accountHandle})`"
              class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
            />
          </div>
        </div>

        <div v-else>
          <label for="admin-ig-permalink" class="mb-1.5 block text-[10px] font-bold tracking-[1.1px] text-[var(--adm-text-muted)] uppercase">
            Tautan Bukti Tayang Utama (https://www.instagram.com/...)
          </label>
          <input
            id="admin-ig-permalink"
            v-model="instagramPermalink"
            type="url"
            required
            placeholder="https://www.instagram.com/reel/Hallopedia2026/"
            class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>
        <button
          type="submit"
          :disabled="isSubmitting"
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[11px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:opacity-60"
        >
          <Link2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>{{ isSubmitting ? 'Menyimpan...' : 'Tandai Sudah Tayang' }}</span>
        </button>
      </form>
    </div>

    <div class="mt-5 border-t border-[var(--adm-border)] pt-4">
      <div class="text-[10px] font-bold tracking-[1.4px] text-[var(--adm-text-muted)] uppercase">
        Daftar Slot Akun Media ({{ order.schedules.length }})
      </div>
      <p v-if="order.schedules.length === 0" class="mt-2 mb-0 text-[12px] text-[var(--adm-text-muted)]">
        {{
          isClosedOrder
            ? `Tidak ada slot tayang karena pesanan berstatus ${order.status === 'EXPIRED' ? 'kedaluwarsa' : 'dibatalkan'}.`
            : 'Belum ada slot terjadwal. Setelah pembayaran/Invoice sah, gunakan formulir di atas untuk mengunci slot WITA.'
        }}
      </p>
      <ul v-else class="mt-2.5 mb-0 grid list-none gap-2.5 p-0 sm:grid-cols-2">
        <li
          v-for="slot in order.schedules"
          :key="slot.id"
          class="flex flex-col justify-between gap-2 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3.5 py-2.5 text-[12px]"
        >
          <div>
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <span class="font-extrabold text-[var(--adm-text)]">{{ slot.accountHandle }}</span>
              <span
                class="rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase"
                :class="slot.status === 'PUBLISHED' ? 'adm-badge-emerald' : slot.status === 'CONFIRMED' ? 'adm-badge-dark' : 'border-[var(--adm-border)] bg-[var(--adm-surface)] text-[var(--adm-text-muted)]'"
              >
                {{ scheduleStatusLabel(slot.status) }}
              </span>
            </div>
            <div v-if="slot.contentFormat" class="mt-1 text-[10px] font-bold text-[var(--adm-text-muted)] uppercase">
              {{ CONTENT_FORMAT_LABELS[slot.contentFormat] }}
            </div>
            <div class="mt-0.5 text-[11px] text-[var(--adm-text-muted)]">
              {{ slot.scheduledAtLabel }}
            </div>
          </div>
          <a
            v-if="safePermalink(slot.publishedPermalink)"
            :href="safePermalink(slot.publishedPermalink)!"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
          >
            <span>Buka Bukti IG</span>
            <ExternalLink class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
          </a>
        </li>
      </ul>
    </div>
  </section>
</template>
