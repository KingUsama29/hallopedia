<script setup lang="ts">
import { computed } from 'vue'
import { Calendar, Clock, RotateCcw } from '@lucide/vue'
import {
  QUICK_WITA_TIME_SLOTS,
  formatIndonesianFullDateTime,
  isScheduleDateTimeInFuture,
} from '~/data/orders'

const props = withDefaults(
  defineProps<{
    date: string
    timeWita: string
    minDate: string
    dateLabel: string
    timeLabel: string
    previewLabel: string
    required?: boolean
    dateId?: string
    timeId?: string
  }>(),
  {
    required: false,
    dateId: 'wita-date-input',
    timeId: 'wita-time-input',
  },
)

const emit = defineEmits<{
  'update:date': [value: string]
  'update:timeWita': [value: string]
}>()

const formattedSchedulePreview = computed(() => {
  if (props.date && props.minDate && props.date < props.minDate) return null
  return formatIndonesianFullDateTime(props.date, props.timeWita)
})

function addOneDayIso(baseIso: string): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  if (!y || !m || !d) return baseIso
  const next = new Date(Date.UTC(y, m - 1, d + 1))
  return next.toISOString().slice(0, 10)
}

const isTodaySelected = computed(() => props.date.trim() === props.minDate)

function isSlotDisabled(slot: string): boolean {
  return isTodaySelected.value && !isScheduleDateTimeInFuture(props.minDate, slot)
}

const hasDisabledTodaySlot = computed(() => QUICK_WITA_TIME_SLOTS.some((slot) => isSlotDisabled(slot)))

function selectQuickTimeSlot(slot: string) {
  if (isSlotDisabled(slot)) return
  if (!props.date.trim()) {
    const safeDate = isScheduleDateTimeInFuture(props.minDate, slot)
      ? props.minDate
      : addOneDayIso(props.minDate)
    emit('update:date', safeDate)
  }
  emit('update:timeWita', slot)
}

function handleDateInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  emit('update:date', value)
  if (!value) {
    emit('update:timeWita', '')
  }
}
</script>

<template>
  <div class="space-y-3">
    <div class="grid gap-4 sm:grid-cols-2">
      <div>
        <div class="mb-1.5 flex min-h-[28px] items-center">
          <label :for="dateId" class="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--adm-text,#262626)]">
            <Calendar class="h-3.5 w-3.5 text-[var(--adm-text-muted,#737373)]" :stroke-width="2" aria-hidden="true" />
            <span>{{ dateLabel }}<span v-if="required" class="whitespace-nowrap">&nbsp;*</span></span>
          </label>
        </div>
        <input
          :id="dateId"
          :value="date"
          type="date"
          :min="minDate"
          :required="required"
          class="min-h-[46px] w-full rounded-xl border border-[var(--adm-border-strong,rgba(11,11,11,0.16))] bg-[var(--adm-surface,#ffffff)] px-3.5 text-[14px] text-[var(--adm-text,#0b0b0b)] focus:border-[#c81e2b] focus:outline-none max-[700px]:text-[16px]"
          @input="handleDateInput"
        />
      </div>

      <div>
        <div class="mb-1.5 flex min-h-[28px] items-center justify-between gap-2">
          <label :for="timeId" class="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--adm-text,#262626)]">
            <Clock class="h-3.5 w-3.5 text-[var(--adm-text-muted,#737373)]" :stroke-width="2" aria-hidden="true" />
            <span>{{ timeLabel }}<span v-if="required" class="whitespace-nowrap">&nbsp;*</span></span>
          </label>
          <button
            v-if="timeWita"
            type="button"
            class="inline-flex min-h-[28px] cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-0 bg-transparent px-2 py-0 text-[11px] font-bold text-[var(--adm-accent-text,#b81d28)] hover:underline max-lg:min-h-[44px]"
            @click="emit('update:timeWita', '')"
          >
            <RotateCcw class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
            <span>Reset Jam</span>
          </button>
        </div>
        <input
          :id="timeId"
          :value="timeWita"
          type="time"
          :required="required"
          class="min-h-[46px] w-full rounded-xl border border-[var(--adm-border-strong,rgba(11,11,11,0.16))] bg-[var(--adm-surface,#ffffff)] px-3.5 text-[14px] text-[var(--adm-text,#0b0b0b)] focus:border-[#c81e2b] focus:outline-none max-[700px]:text-[16px]"
          @input="emit('update:timeWita', ($event.target as HTMLInputElement).value)"
        />
        <div class="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Pilih cepat slot jam WITA">
          <button
            v-for="slot in QUICK_WITA_TIME_SLOTS"
            :key="slot"
            type="button"
            :disabled="isSlotDisabled(slot)"
            class="min-h-[34px] cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40 max-lg:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
            :class="
              timeWita === slot
                ? 'border-[#0b0b0b] bg-[var(--adm-pill-active-bg,#0b0b0b)] text-[var(--adm-pill-active-text,#ffffff)]'
                : 'border-[var(--adm-border-strong,rgba(11,11,11,0.15))] bg-[var(--adm-surface-muted,#f4f3ef)] text-[var(--adm-text,#0b0b0b)] hover:border-[#c81e2b]'
            "
            :aria-pressed="timeWita === slot"
            @click="selectQuickTimeSlot(slot)"
          >
            {{ slot }} WITA
          </button>
        </div>
        <p v-if="hasDisabledTodaySlot" class="mt-1.5 mb-0 text-[11px] text-[var(--adm-text-muted,#525252)]">
          Slot jam hari ini yang sudah lewat dinonaktifkan; pilih tanggal besok untuk jam tersebut.
        </p>
      </div>
    </div>

    <div
      v-if="formattedSchedulePreview"
      class="rounded-xl border border-[var(--adm-border,rgba(11,11,11,0.09))] border-l-4 border-l-[#c81e2b] bg-[var(--adm-surface-muted,#f4f3ef)] px-4 py-3 text-[13px] leading-[1.5]"
    >
      <div class="text-[11px] font-bold text-[var(--adm-text-muted,#525252)]">
        {{ previewLabel }}
      </div>
      <div class="mt-0.5 font-extrabold text-[var(--adm-text,#0b0b0b)]">
        {{ formattedSchedulePreview }}
      </div>
    </div>
  </div>
</template>
