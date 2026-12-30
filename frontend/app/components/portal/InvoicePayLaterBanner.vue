<script setup lang="ts">
import { computed } from 'vue'
import { AlertTriangle, ArrowRight, Building2, CalendarClock, CreditCard } from '@lucide/vue'
import { formatIdr } from '~/data/catalog'
import { resolveInvoiceDueState } from '~/data/invoice-paylater'
import type { OrderRecord } from '~/data/orders'

const props = defineProps<{
  order: OrderRecord
  nowMs?: number
}>()

const emit = defineEmits<{
  openPayment: []
}>()

const invoiceSummary = computed(() =>
  props.order.paymentSummary.scheme === 'INVOICE' ? props.order.paymentSummary : null,
)
const dueState = computed(() => resolveInvoiceDueState(props.order, props.nowMs))

const isUrgent = computed(
  () => dueState.value?.kind === 'OVERDUE' || dueState.value?.kind === 'DUE_TODAY',
)
const isWarning = computed(
  () => dueState.value?.kind === 'DUE_TOMORROW' || dueState.value?.kind === 'DUE_SOON',
)
</script>

<template>
  <div
    v-if="invoiceSummary && order.status !== 'CANCELLED' && order.status !== 'EXPIRED' && invoiceSummary.remainingIdr > 0"
    class="no-print mt-4 rounded-xl border p-4 text-[13px]"
    :class="
      isUrgent
        ? 'border-[#c81e2b]/35 border-l-4 border-l-[#c81e2b] bg-[#fef2f2]'
        : isWarning
          ? 'border-amber-600/35 border-l-4 border-l-amber-600 bg-[#fffbeb]'
          : 'border-black/10 border-l-4 border-l-[#0b0b0b] bg-[#f4f3ef]'
    "
  >
    <template v-if="dueState?.kind === 'PENDING_REVIEW'">
      <div class="inline-flex items-center gap-1.5 font-extrabold text-[#0b0b0b]">
        <Building2 class="h-4 w-4 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
        <span>Menunggu Persetujuan Invoice Admin Keuangan</span>
      </div>
      <p class="mt-1.5 mb-0 text-[13px] leading-[1.6] text-[#404040]">
        Pengajuan Invoice atas nama <strong class="text-[#0b0b0b]">{{ invoiceSummary.companyName }}</strong> sedang ditinjau tim PT Hallopedia. Begitu disetujui, formulir brief &amp; tombol pelunasan online langsung aktif.
      </p>
    </template>

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1.5 font-extrabold text-[#0b0b0b]">
          <AlertTriangle
            v-if="isUrgent"
            class="h-4 w-4 text-[#c81e2b]"
            :stroke-width="2.2"
            aria-hidden="true"
          />
          <CalendarClock
            v-else
            class="h-4 w-4"
            :class="isWarning ? 'text-amber-700' : 'text-[#047857]'"
            :stroke-width="2"
            aria-hidden="true"
          />
          <span>
            {{
              dueState?.kind === 'OVERDUE'
                ? 'Tagihan Invoice Melewati Jatuh Tempo'
                : dueState?.kind === 'DUE_TODAY'
                  ? 'Tagihan Invoice Jatuh Tempo Hari Ini'
                  : 'Tagihan Invoice Tempo (PayLater) Aktif'
            }}
          </span>
        </span>

        <span
          v-if="dueState && 'badgeLabel' in dueState"
          class="rounded-full px-3 py-0.5 text-[11px] font-extrabold tabular-nums"
          :class="
            isUrgent
              ? 'bg-[#c81e2b] text-white'
              : isWarning
                ? 'bg-amber-600 text-white'
                : 'border border-black/15 bg-white text-[#0b0b0b]'
          "
        >
          {{ dueState.badgeLabel }}
        </span>
      </div>

      <p class="mt-2 mb-0 text-[13px] leading-[1.6] text-[#262626]">
        <template v-if="dueState && 'dueDateLabel' in dueState">
          Jatuh tempo resmi: <strong class="text-[#0b0b0b]">{{ dueState.dueDateLabel }}</strong>.
        </template>
        Kampanye iklan Anda tetap berjalan sesuai jadwal; silakan lunasi tagihan sebesar
        <strong class="text-[#0b0b0b]">{{ formatIdr(invoiceSummary.remainingIdr) }}</strong>
        langsung melalui <strong class="text-[#0b0b0b]">Midtrans Snap</strong> agar status otomatis tercatat <strong class="text-[#0b0b0b]">Lunas 100%</strong>.
      </p>

      <div class="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.08] pt-3.5">
        <span class="text-[12px] text-[#525252]">
          Tersedia QRIS, Virtual Account (BCA/BRI/Mandiri), &amp; E-Wallet — atau koordinasi transfer bendahara via Live Chat.
        </span>
        <button
          type="button"
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#c81e2b] px-5 py-2.5 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541]"
          @click="emit('openPayment')"
        >
          <CreditCard class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>Bayar Tagihan Invoice ({{ formatIdr(invoiceSummary.remainingIdr) }})</span>
          <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
        </button>
      </div>
    </template>
  </div>
</template>

