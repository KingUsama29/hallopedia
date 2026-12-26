<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, FileCheck2, MessageSquareMore } from '@lucide/vue'
import { countOrderUnreadByAdmin, getAdminStatusBadgeClass } from '~/data/admin-analytics'
import { groupOrdersForKanbanBoard } from '~/data/admin-timeseries'
import { formatIdr, PAYMENT_SCHEME_LABELS } from '~/data/catalog'
import { ORDER_STATUS_LABELS, type OrderRecord } from '~/data/orders'

const props = defineProps<{
  orders: readonly OrderRecord[]
}>()

const emit = defineEmits<{
  quickApprove: [orderId: string, orderCode: string]
}>()

const columns = computed(() => groupOrdersForKanbanBoard(props.orders))
const closedCount = computed(
  () => props.orders.filter((o) => o.status === 'CANCELLED' || o.status === 'EXPIRED').length,
)

function canQuickApprove(order: OrderRecord): boolean {
  return (
    order.paymentSummary.scheme === 'INVOICE' &&
    order.paymentSummary.approvalStatus === 'PENDING_REVIEW' &&
    order.status !== 'CANCELLED' &&
    order.status !== 'EXPIRED'
  )
}
</script>

<template>
  <div class="space-y-4">
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      <section
        v-for="(col, colIdx) in columns"
        :key="col.id"
        class="admin-card-muted admin-bento-enter flex min-w-0 flex-col rounded-2xl p-3.5"
        :style="{ animationDelay: `${colIdx * 55}ms` }"
      >
        <header class="mb-3 flex items-center justify-between gap-2 px-1">
          <div class="flex items-center gap-2">
            <span class="h-2.5 w-2.5 shrink-0 rounded-full" :class="col.dotClass" aria-hidden="true" />
            <h2 class="m-0 text-[12px] font-extrabold text-[var(--adm-text)]">
              {{ col.label }}
            </h2>
          </div>
          <span class="rounded-full bg-[var(--adm-surface)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-text-muted)] tabular-nums">
            {{ col.orders.length }}
          </span>
        </header>

        <p
          v-if="col.orders.length === 0"
          class="m-0 rounded-xl border border-dashed border-[var(--adm-border-strong)] p-4 text-center text-[11px] text-[var(--adm-text-muted)]"
        >
          Kosong
        </p>

        <ul v-else class="m-0 list-none space-y-2.5 p-0">
          <li
            v-for="(order, itemIdx) in col.orders"
            :key="order.id"
            class="admin-card admin-bento-enter rounded-xl p-3.5 transition-colors hover:border-[var(--adm-border-strong)]"
            :style="{ animationDelay: `${colIdx * 55 + itemIdx * 40}ms` }"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
                {{ order.orderCode }}
              </span>
              <span
                v-if="countOrderUnreadByAdmin(order) > 0"
                class="inline-flex items-center gap-1 rounded-full bg-[#c81e2b] px-2 py-0.5 text-[9px] font-extrabold text-white tabular-nums"
              >
                <MessageSquareMore class="h-3 w-3" :stroke-width="2.2" aria-hidden="true" />
                {{ countOrderUnreadByAdmin(order) }}
              </span>
            </div>

            <div class="mt-2 text-[14px] font-extrabold text-[var(--adm-text)]">
              {{ order.brandName }}
            </div>
            <div class="mt-0.5 text-[11px] text-[var(--adm-text-muted)]">
              {{ order.customerName }} · {{ PAYMENT_SCHEME_LABELS[order.paymentSummary.scheme] }}
            </div>

            <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <span
                class="rounded-md border px-2 py-0.5 text-[9px] leading-tight font-extrabold uppercase"
                :class="getAdminStatusBadgeClass(order.status)"
              >
                {{ ORDER_STATUS_LABELS[order.status] }}
              </span>
              <span class="text-[13px] font-black text-[var(--adm-text)] tabular-nums">
                {{ formatIdr(order.paymentSummary.totalIdr) }}
              </span>
            </div>

            <div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--adm-border)] pt-2.5">
              <button
                v-if="canQuickApprove(order)"
                type="button"
                class="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-2.5 text-[10px] font-bold text-[var(--adm-text)] transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)]"
                @click="emit('quickApprove', order.id, order.orderCode)"
              >
                <FileCheck2 class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
                <span>ACC Invoice</span>
              </button>
              <NuxtLink
                :to="`/admin/orders/${order.id}`"
                class="group ml-auto inline-flex min-h-[34px] items-center gap-1 text-[11px] font-bold text-[var(--adm-accent-text)] no-underline hover:underline"
              >
                <span>Kelola</span>
                <ArrowRight class="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" :stroke-width="2.2" aria-hidden="true" />
              </NuxtLink>
            </div>
          </li>
        </ul>
      </section>
    </div>

    <p v-if="closedCount > 0" class="m-0 text-[12px] text-[var(--adm-text-muted)]">
      {{ closedCount }} pesanan berstatus Batal / Kedaluwarsa tersimpan di tab <strong>Batal / Hangus</strong> pada tampilan Daftar.
    </p>
  </div>
</template>

