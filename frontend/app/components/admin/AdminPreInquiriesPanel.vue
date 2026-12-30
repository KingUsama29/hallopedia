<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CheckCircle2, Phone, ReceiptText, RotateCcw, Search, UserCheck } from '@lucide/vue'
import AdminInquiryChatPanel from '~/components/admin/AdminInquiryChatPanel.vue'
import { useAppToast } from '~/composables/useAppToast'
import { buildWhatsappDirectUrl } from '~/data/admin-analytics'
import type { AdminInquiryItem } from '~/data/assistant-widget'
import { formatShortDateTime } from '~/data/orders'

const props = defineProps<{
  inquiries: readonly AdminInquiryItem[]
}>()

const { replyAndResolveInquiry } = useAdminPortal()
const { toastSuccess, toastError } = useAppToast()

const filterMode = ref<'ALL' | 'UNREAD' | 'RESOLVED'>('ALL')
const searchQuery = ref('')
const selectedInquiryId = ref<string>('')
const isTogglingStatus = ref(false)

const filteredInquiries = computed(() => {
  const needle = searchQuery.value.trim().toLowerCase()
  return props.inquiries.filter((inq) => {
    if (filterMode.value === 'UNREAD' && (inq.unreadByAdminCount ?? 0) === 0 && inq.status !== 'WAITING_ADMIN') {
      return false
    }
    if (filterMode.value === 'RESOLVED' && inq.status !== 'RESOLVED') return false
    if (!needle) return true
    const haystack = `${inq.customerName ?? ''} ${inq.contact} ${inq.packageContext ?? ''} ${inq.message}`.toLowerCase()
    return haystack.includes(needle)
  })
})

watch(
  filteredInquiries,
  (list) => {
    if (list.length === 0) {
      selectedInquiryId.value = ''
      return
    }
    if (!list.some((item) => item.id === selectedInquiryId.value)) {
      selectedInquiryId.value = list[0]!.id
    }
  },
  { immediate: true },
)

const selectedInquiry = computed<AdminInquiryItem | null>(
  () => props.inquiries.find((item) => item.id === selectedInquiryId.value) ?? null,
)

const selectedWaUrl = computed(() =>
  selectedInquiry.value
    ? buildWhatsappDirectUrl(
        selectedInquiry.value.contact,
        'Halo Kak, Admin Hallopedia menindaklanjuti pertanyaan konsultasi Anda di website:',
      )
    : null,
)

function selectThread(inquiry: AdminInquiryItem) {
  selectedInquiryId.value = inquiry.id
}

async function handleToggleResolved() {
  if (!selectedInquiry.value || isTogglingStatus.value) return
  const nextStatus = selectedInquiry.value.status === 'RESOLVED' ? 'WAITING_ADMIN' : 'RESOLVED'
  isTogglingStatus.value = true
  try {
    const res = await replyAndResolveInquiry(selectedInquiry.value.id, undefined, nextStatus)
    if (!res.ok) {
      toastError(res.error)
      return
    }
    toastSuccess(
      nextStatus === 'RESOLVED'
        ? 'Utas Tanya Katalog ditandai selesai.'
        : 'Utas Tanya Katalog dibuka kembali.',
    )
  } finally {
    isTogglingStatus.value = false
  }
}

function getLastPreviewText(inq: AdminInquiryItem): string {
  const msgs = inq.messages ?? []
  const last = msgs[msgs.length - 1]
  if (!last) return inq.message
  return last.senderRole === 'ADMIN' ? `Admin: ${last.text}` : last.text
}
</script>

<template>
  <section v-if="inquiries.length === 0" class="admin-card rounded-2xl p-8 text-center">
    <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Belum Ada Percakapan Pra-Transaksi</h2>
    <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
      Pesan calon klien dari tab "Chat Admin" pada widget Katalog akan otomatis masuk ke sini sebagai utas Live Chat 2-arah.
    </p>
  </section>

  <div v-else class="grid grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[376px_minmax(0,1fr)]">
    <!-- Kolom Kiri: Daftar Utas Tanya Katalog (Paritas Split-Inbox dengan Chat Pesanan) -->
    <section class="admin-card min-w-0 overflow-hidden rounded-2xl">
      <div class="space-y-3 border-b border-[var(--adm-border)] p-4">
        <div class="inline-flex w-full rounded-full bg-[var(--adm-surface-muted)] p-0.5" role="group" aria-label="Filter utas Tanya Katalog">
          <button
            type="button"
            class="min-h-[38px] flex-1 cursor-pointer rounded-full border-0 text-[11px] font-bold transition-colors max-lg:min-h-[44px]"
            :class="filterMode === 'ALL' ? 'bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="filterMode = 'ALL'"
          >
            Semua ({{ inquiries.length }})
          </button>
          <button
            type="button"
            class="min-h-[38px] flex-1 cursor-pointer rounded-full border-0 text-[11px] font-bold transition-colors max-lg:min-h-[44px]"
            :class="filterMode === 'UNREAD' ? 'bg-[#c81e2b] text-white' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="filterMode = 'UNREAD'"
          >
            Aktif
          </button>
          <button
            type="button"
            class="min-h-[38px] flex-1 cursor-pointer rounded-full border-0 text-[11px] font-bold transition-colors max-lg:min-h-[44px]"
            :class="filterMode === 'RESOLVED' ? 'bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'bg-transparent text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]'"
            @click="filterMode = 'RESOLVED'"
          >
            Selesai
          </button>
        </div>

        <div class="relative">
          <label for="admin-inquiry-search" class="sr-only">Cari kontak, nama, atau isi pesan pra-transaksi</label>
          <Search
            class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--adm-text-muted)]"
            :stroke-width="1.9"
            aria-hidden="true"
          />
          <input
            id="admin-inquiry-search"
            v-model="searchQuery"
            type="search"
            placeholder="Cari kontak, nama, atau topik..."
            class="min-h-[42px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] pr-3 pl-10 text-[13px] text-[var(--adm-text)] placeholder:text-[var(--adm-text-muted)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
          />
        </div>
      </div>

      <p v-if="filteredInquiries.length === 0" class="p-5 text-[13px] text-[var(--adm-text-muted)]">
        Tidak ada percakapan pra-transaksi yang cocok dengan filter ini.
      </p>

      <ul v-else data-lenis-prevent class="m-0 max-h-[600px] list-none divide-y divide-[var(--adm-border)] overflow-y-auto overscroll-contain p-0">
        <li v-for="inq in filteredInquiries" :key="inq.id">
          <button
            type="button"
            class="block w-full cursor-pointer border-0 px-4 py-3.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541]"
            :class="
              selectedInquiryId === inq.id
                ? 'border-l-4 border-[#c81e2b] bg-[var(--adm-surface-muted)]'
                : 'bg-transparent hover:bg-[var(--adm-surface-muted)]'
            "
            @click="selectThread(inq)"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="rounded-md border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-2 py-0.5 text-[9px] font-extrabold tracking-[0.5px] text-[var(--adm-text)] uppercase">
                  PRA-TRANSAKSI
                </span>
                <span
                  class="rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase"
                  :class="inq.isRegisteredCustomer ? 'adm-badge-dark' : 'adm-badge-neutral'"
                >
                  {{ inq.isRegisteredCustomer ? 'Pelanggan' : 'Tamu' }}
                </span>
              </div>
              <span
                v-if="(inq.unreadByAdminCount ?? 0) > 0"
                class="rounded-full bg-[#c81e2b] px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums"
              >
                {{ inq.unreadByAdminCount }} Baru
              </span>
              <span v-else class="text-[10px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
                {{ inq.lastMessageAt ? formatShortDateTime(inq.lastMessageAt) : inq.createdAtLabel }}
              </span>
            </div>

            <div class="mt-1.5 truncate text-[14px] font-extrabold text-[var(--adm-text)]">
              {{ inq.customerName || inq.contact }}
            </div>
            <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span v-if="inq.customerName" class="font-semibold text-[var(--adm-text-muted)] tabular-nums">{{ inq.contact }}</span>
              <span
                class="rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase"
                :class="inq.status === 'RESOLVED' ? 'adm-badge-emerald' : 'adm-badge-amber'"
              >
                {{ inq.status === 'RESOLVED' ? 'Selesai' : 'Aktif' }}
              </span>
            </div>
            <p class="mt-1.5 mb-0 truncate text-[12px] text-[var(--adm-text-muted)]">
              {{ getLastPreviewText(inq) }}
            </p>
          </button>
        </li>
      </ul>
    </section>

    <!-- Kolom Kanan: Header Konteks Pra-Transaksi + Live Chat 2-Arah -->
    <div v-if="selectedInquiry" class="min-w-0 space-y-4">
      <div class="admin-card space-y-3 rounded-2xl px-5 py-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2 text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
              <span>TANYA KATALOG · PRA-TRANSAKSI</span>
              <span
                class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px]"
                :class="selectedInquiry.isRegisteredCustomer ? 'adm-badge-dark' : 'adm-badge-neutral'"
              >
                <UserCheck v-if="selectedInquiry.isRegisteredCustomer" class="h-3 w-3" aria-hidden="true" />
                <span>{{ selectedInquiry.isRegisteredCustomer ? 'Pelanggan Terdaftar' : 'Pengunjung Tamu' }}</span>
              </span>
            </div>
            <div class="mt-1 text-[16px] font-extrabold text-[var(--adm-text)]">
              {{ selectedInquiry.customerName || selectedInquiry.contact }}
              <span v-if="selectedInquiry.customerName" class="text-[12px] font-semibold text-[var(--adm-text-muted)]">
                ({{ selectedInquiry.contact }})
              </span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <a
              v-if="selectedWaUrl"
              :href="selectedWaUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] no-underline transition-colors hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
            >
              <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>WA</span>
            </a>
            <button
              type="button"
              :disabled="isTogglingStatus"
              class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-4 text-[11px] font-bold transition-colors disabled:opacity-50 max-lg:min-h-[44px]"
              :class="
                selectedInquiry.status === 'RESOLVED'
                  ? 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]'
                  : 'border-emerald-700/40 bg-emerald-700 text-white hover:bg-emerald-800'
              "
              @click="handleToggleResolved"
            >
              <RotateCcw v-if="selectedInquiry.status === 'RESOLVED'" class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <CheckCircle2 v-else class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>{{ selectedInquiry.status === 'RESOLVED' ? 'Buka Lagi' : 'Tandai Selesai' }}</span>
            </button>
          </div>
        </div>

        <div
          v-if="selectedInquiry.packageContext"
          class="flex items-start gap-2 rounded-xl border-l-2 border-[#c81e2b] bg-[var(--adm-surface-muted)] px-3.5 py-2 text-[12px] text-[var(--adm-text)]"
        >
          <ReceiptText class="mt-0.5 h-4 w-4 shrink-0 text-[var(--adm-accent-text)]" :stroke-width="2" aria-hidden="true" />
          <span><strong class="text-[var(--adm-accent-text)] uppercase">Nota Draft Terkait:</strong> {{ selectedInquiry.packageContext }}</span>
        </div>
      </div>

      <AdminInquiryChatPanel :inquiry="selectedInquiry" />
    </div>
  </div>
</template>
