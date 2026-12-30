<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { AlertTriangle, CalendarCheck2, Copy, Link2, X } from '@lucide/vue'
import WitaDateTimePicker from '~/components/portal/WitaDateTimePicker.vue'
import { useAdminPortal } from '~/composables/useAdminPortal'
import { useAdminPreferences } from '~/composables/useAdminPreferences'
import { useAppToast } from '~/composables/useAppToast'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import type { AdminScheduleEntry } from '~/data/admin-schedules'
import { getWitaIsoDate } from '~/data/admin-timeseries'
import { CONTENT_FORMAT_LABELS, formatIdr } from '~/data/catalog'
import { isScheduleDateTimeInFuture } from '~/data/orders'

export type ScheduleModalMode = 'SCHEDULE' | 'PUBLISH'

const props = defineProps<{
  entry: AdminScheduleEntry | null
  mode: ScheduleModalMode
}>()

const emit = defineEmits<{
  close: []
  completed: [message: string]
}>()

const { adminTheme } = useAdminPreferences()
const { getOrderById, fetchAdminOrderById, confirmOrderSchedule, markOrderPublished } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()

const panelRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const isOpen = computed(() => props.entry !== null)

useModalAccessibility({
  isOpen,
  panelRef,
  initialFocusRef: closeBtnRef,
  onClose: () => emit('close'),
})

const todayIso = getWitaIsoDate(Date.now())
const scheduleDate = ref('')
const scheduleTimeWita = ref('19:00')
const instagramPermalink = ref('')
const slotPermalinkInputs = reactive<Record<string, string>>({})
const errorMessage = ref('')
const conflictWarning = ref('')
const forceOverrideReason = ref('')
const isSubmitting = ref(false)

const targetOrder = computed(() => (props.entry ? getOrderById(props.entry.orderId) : null))
const targetSlots = computed(() => targetOrder.value?.schedules ?? [])
const isPerSlotPublishMode = computed(
  () => targetSlots.value.length > 1 && targetOrder.value?.distributionMode !== 'COLLAB_POST',
)

function syncSlotInputs() {
  for (const key of Object.keys(slotPermalinkInputs)) delete slotPermalinkInputs[key]
  for (const slot of targetSlots.value) {
    slotPermalinkInputs[slot.id] = slot.publishedPermalink ?? ''
  }
}

watch(
  () => [props.entry?.orderId, props.mode] as const,
  async ([orderId, mode]) => {
    errorMessage.value = ''
    conflictWarning.value = ''
    forceOverrideReason.value = ''
    if (!props.entry || !orderId) return
    scheduleDate.value = props.entry.dateIso ?? ''
    scheduleTimeWita.value = props.entry.timeWita ?? '19:00'
    instagramPermalink.value = props.entry.publishedPermalink ?? ''
    if (mode === 'PUBLISH' && (!targetOrder.value || targetOrder.value.schedules.length === 0)) {
      await fetchAdminOrderById(orderId)
    }
    syncSlotInputs()
  },
  { immediate: true },
)

function applyFirstSlotToEmpty() {
  const firstId = targetSlots.value[0]?.id
  const firstUrl = firstId ? (slotPermalinkInputs[firstId] ?? '').trim() : ''
  if (!firstUrl) return
  for (const slot of targetSlots.value) {
    if (!(slotPermalinkInputs[slot.id] ?? '').trim()) slotPermalinkInputs[slot.id] = firstUrl
  }
}

async function handleSubmitSchedule(force = false) {
  if (!props.entry || isSubmitting.value) return
  errorMessage.value = ''
  if (!scheduleDate.value.trim()) {
    errorMessage.value = 'Pilih tanggal jadwal WITA terlebih dahulu.'
    toastError(errorMessage.value)
    return
  }
  if (!scheduleTimeWita.value.trim()) {
    errorMessage.value = 'Pilih jam konfirmasi WITA terlebih dahulu.'
    toastError(errorMessage.value)
    return
  }
  if (!isScheduleDateTimeInFuture(scheduleDate.value, scheduleTimeWita.value)) {
    errorMessage.value = 'Tanggal dan jam WITA tidak boleh berada di masa lalu.'
    toastError(errorMessage.value)
    return
  }
  if (force && forceOverrideReason.value.trim().length < 5) {
    errorMessage.value = 'Isi alasan override bentrok minimal 5 karakter.'
    toastError(errorMessage.value)
    return
  }
  isSubmitting.value = true
  try {
    const res = await confirmOrderSchedule(props.entry.orderId, {
      date: scheduleDate.value,
      timeWita: scheduleTimeWita.value,
      ...(force ? { force: true, forceReason: forceOverrideReason.value.trim() } : {}),
    })
    if (!res.ok) {
      if (res.isConflict) {
        conflictWarning.value = res.error
        toastError(res.error, 'Bentrok Jadwal WITA')
      } else {
        conflictWarning.value = ''
        errorMessage.value = res.error
        toastError(res.error)
      }
      return
    }
    const msg = `Jadwal WITA pesanan ${props.entry.orderCode} (${props.entry.brandName}) berhasil dikunci.`
    toastSuccess(msg)
    emit('completed', msg)
  } finally {
    isSubmitting.value = false
  }
}

async function handleSubmitPublish() {
  if (!props.entry || isSubmitting.value) return
  errorMessage.value = ''
  if (isPerSlotPublishMode.value) {
    const missing = targetSlots.value.filter((s) => !(slotPermalinkInputs[s.id] ?? '').trim())
    if (missing.length > 0) {
      errorMessage.value = `Lengkapi tautan bukti Instagram untuk semua akun (${missing.map((s) => s.accountHandle).join(', ')}).`
      toastError(errorMessage.value)
      return
    }
  }
  isSubmitting.value = true
  try {
    const res = isPerSlotPublishMode.value
      ? await markOrderPublished(props.entry.orderId, {
          slotPermalinks: targetSlots.value.map((s) => ({
            scheduleId: s.id,
            instagramUrl: (slotPermalinkInputs[s.id] ?? '').trim(),
          })),
        })
      : await markOrderPublished(props.entry.orderId, { instagramUrl: instagramPermalink.value })
    if (!res.ok) {
      errorMessage.value = res.error
      toastError(res.error)
      return
    }
    const msg = `Pesanan ${props.entry.orderCode} (${props.entry.brandName}) ditandai SUDAH TAYANG.`
    toastSuccess(msg)
    emit('completed', msg)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="entry"
      :data-admin-theme="adminTheme"
      class="admin-theme-root fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-schedule-modal-title"
      @click.self="emit('close')"
    >
      <div
        ref="panelRef"
        data-lenis-prevent
        class="admin-card editorial-scrollbar max-h-[90vh] w-full max-w-[580px] overflow-y-auto overscroll-contain rounded-2xl p-5 sm:p-6"
      >
        <header class="flex items-start justify-between gap-3 border-b border-[var(--adm-border)] pb-4">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
                {{ entry.orderCode }}
              </span>
              <span class="text-[11px] font-bold text-[var(--adm-text-muted)]">
                {{ entry.serviceType === 'VISIT_PRODUCTION' ? 'Kunjungan Produksi (Visit)' : 'Publikasi Langsung' }}
              </span>
            </div>
            <h2 id="admin-schedule-modal-title" class="mt-2 mb-0 text-[18px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
              {{ mode === 'SCHEDULE' ? 'Kunci / Ubah Jadwal Resmi WITA' : 'Tandai Sudah Tayang & Bukti IG' }}
            </h2>
            <p class="mt-0.5 mb-0 text-[12px] text-[var(--adm-text-muted)]">
              {{ entry.brandName }} · {{ entry.accountHandles.join(', ') }}
            </p>
          </div>
          <button
            ref="closeBtnRef"
            type="button"
            aria-label="Tutup modal aksi jadwal"
            class="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)]"
            @click="emit('close')"
          >
            <X class="h-4 w-4" :stroke-width="2.1" aria-hidden="true" />
          </button>
        </header>

        <div
          v-if="entry.hasUnsettledDp"
          class="adm-badge-amber mt-4 flex items-start gap-2 rounded-xl border border-l-4 border-l-amber-600 px-3.5 py-2.5 text-[12px]"
        >
          <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
          <span>
            Sisa DP 50% sebesar <strong>{{ formatIdr(entry.remainingIdr) }}</strong> belum dilunasi pelanggan.
          </span>
        </div>

        <div
          v-if="errorMessage"
          role="alert"
          class="adm-badge-crimson mt-4 rounded-xl border border-l-4 border-l-[#c81e2b] px-3.5 py-2.5 text-[12px] font-semibold"
        >
          {{ errorMessage }}
        </div>

        <form v-if="mode === 'SCHEDULE'" novalidate class="mt-4 space-y-4" @submit.prevent="handleSubmitSchedule(false)">
          <WitaDateTimePicker
            v-model:date="scheduleDate"
            v-model:time-wita="scheduleTimeWita"
            :min-date="todayIso"
            :date-label="entry.serviceType === 'VISIT_PRODUCTION' ? 'TANGGAL KUNJUNGAN / LIPUTAN' : 'TANGGAL TAYANG RESMI'"
            time-label="JAM KONFIRMASI (WITA)"
            preview-label="JADWAL RESMI YANG AKAN DIKIRIM KE PELANGGAN"
            :required="true"
            date-id="modal-schedule-date"
            time-id="modal-schedule-time"
          />

          <div v-if="conflictWarning" class="adm-badge-amber space-y-2.5 rounded-xl border border-l-4 border-l-amber-600 p-3.5 text-[12px]">
            <div class="font-bold">{{ conflictWarning }}</div>
            <input
              v-model="forceOverrideReason"
              type="text"
              maxlength="240"
              placeholder="Alasan override bentrok (min 5 karakter) bila tetap dikunci..."
              class="min-h-[42px] w-full rounded-lg border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3 text-[12px] text-[var(--adm-text)]"
            />
            <button
              type="button"
              :disabled="isSubmitting"
              class="min-h-[40px] cursor-pointer rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541] disabled:opacity-60"
              @click="handleSubmitSchedule(true)"
            >
              {{ isSubmitting ? 'Menyimpan...' : 'Tetap Kunci Jadwal (Override)' }}
            </button>
          </div>

          <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--adm-border)] pt-4">
            <button
              type="button"
              :disabled="isSubmitting"
              class="min-h-[44px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]"
              @click="emit('close')"
            >
              Batal
            </button>
            <button
              type="submit"
              :disabled="isSubmitting"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:opacity-60"
            >
              <CalendarCheck2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <span>{{ isSubmitting ? 'Menyimpan...' : 'Simpan & Konfirmasi WITA' }}</span>
            </button>
          </div>
        </form>

        <form v-else novalidate class="mt-4 space-y-4" @submit.prevent="handleSubmitPublish">
          <div v-if="isPerSlotPublishMode" class="space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-bold text-[var(--adm-text-muted)]">
                Tautan bukti Instagram per akun ({{ targetSlots.length }} slot):
              </span>
              <button
                type="button"
                class="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-2.5 text-[10px] font-bold text-[var(--adm-text)] hover:border-[#c81e2b] max-lg:min-h-[44px]"
                @click="applyFirstSlotToEmpty"
              >
                <Copy class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
                <span>Salin Link Pertama</span>
              </button>
            </div>
            <div v-for="(slot, idx) in targetSlots" :key="slot.id">
              <label :for="`modal-ig-slot-${slot.id}`" class="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[var(--adm-text)]">
                <span>{{ idx + 1 }}. {{ slot.accountHandle }}</span>
                <span v-if="slot.contentFormat" class="rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2 py-0.5 text-[9px] uppercase">
                  {{ CONTENT_FORMAT_LABELS[slot.contentFormat] }}
                </span>
              </label>
              <input
                :id="`modal-ig-slot-${slot.id}`"
                v-model="slotPermalinkInputs[slot.id]"
                type="url"
                :placeholder="`https://www.instagram.com/reel/... (${slot.accountHandle})`"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              />
            </div>
          </div>

          <div v-else>
            <label for="modal-ig-permalink" class="mb-1.5 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
              Tautan Bukti Tayang Instagram (https://www.instagram.com/...) *
            </label>
            <input
              id="modal-ig-permalink"
              v-model="instagramPermalink"
              type="url"
              placeholder="https://www.instagram.com/reel/Hallopedia2026/"
              class="min-h-[46px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
            />
          </div>

          <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--adm-border)] pt-4">
            <button
              type="button"
              :disabled="isSubmitting"
              class="min-h-[44px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]"
              @click="emit('close')"
            >
              Batal
            </button>
            <button
              type="submit"
              :disabled="isSubmitting"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:opacity-60"
            >
              <Link2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <span>{{ isSubmitting ? 'Menyimpan...' : 'Tandai Sudah Tayang' }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

