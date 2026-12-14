<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAssistantWidget } from '~/composables/useAssistantWidget'
import { useCatalogData } from '~/composables/useCatalogData'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { handleRadioGroupKeydown } from '~/composables/useRadioGroupNavigation'
import { buildDraftInquiryPrefill } from '~/data/assistant-widget'
import {
  ALL_PAYMENT_SCHEMES,
  CONTENT_FORMAT_LABELS,
  IG_COLLAB_MAX_ACCOUNTS,
  PAYMENT_SCHEME_LABELS,
  formatIdr,
  type OrderNotaDraft,
  type PaymentScheme,
  type PublicationStyle,
  type ResolvedNotaLineItem,
  type SmartSavingsSuggestion,
} from '~/data/catalog'

const props = defineProps<{
  isOpen: boolean
  draft: OrderNotaDraft | null
  resolvedLines: readonly ResolvedNotaLineItem[]
  savingsSuggestions: readonly SmartSavingsSuggestion[]
  paymentScheme: PaymentScheme
}>()

const emit = defineEmits<{
  close: []
  removeItem: [itemId: string]
  removeAlaCarteAccount: [payload: { itemId: string; accountId: string }]
  editAllInItem: [line: ResolvedNotaLineItem]
  setPublicationStyle: [payload: { itemId: string; style: PublicationStyle }]
  setPaymentScheme: [scheme: PaymentScheme]
  applySavings: [suggestion: SmartSavingsSuggestion]
  clearAll: []
  checkout: []
}>()

const panelRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const isOpenRef = computed(() => props.isOpen)
const { openWidget } = useAssistantWidget()
const { accounts, packages } = useCatalogData()

useModalAccessibility({
  isOpen: isOpenRef,
  panelRef,
  initialFocusRef: closeBtnRef,
  onClose: () => emit('close'),
})

function handleAskAdmin() {
  if (!props.draft) return
  emit('close')
  openWidget({
    tab: 'ADMIN_CHAT',
    prefillAdmin: buildDraftInquiryPrefill(props.draft, accounts.value, packages.value),
  })
}

function onSchemeGroupKeydown(event: KeyboardEvent) {
  handleRadioGroupKeydown(event, ALL_PAYMENT_SCHEMES, props.paymentScheme, (next) => {
    emit('setPaymentScheme', next)
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition-opacity duration-200 ease-in motion-reduce:transition-none"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isOpen"
        class="fixed inset-0 z-[115] flex justify-end bg-black/75 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nota-drawer-title"
        @click.self="emit('close')"
      >
        <div
          ref="panelRef"
          tabindex="-1"
          data-lenis-prevent
          class="flex h-full w-full max-w-[580px] flex-col border-l border-[#292929] bg-[#0b0b0b] text-white focus:outline-none"
        >
          <!-- Header -->
          <div class="flex shrink-0 items-start justify-between gap-4 border-b border-[#292929] px-6 py-5 max-[700px]:px-5">
            <div>
              <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.8px] text-[#ed3541] uppercase">
                <span class="h-[6px] w-[6px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
                NOTA PESANAN MULTI-ITEM
              </div>
              <h2 id="nota-drawer-title" class="mt-1.5 mb-0 text-[22px] font-extrabold tracking-[-0.03em]">
                Rincian Nota ({{ resolvedLines.length }} Item)
              </h2>
            </div>
            <button
              ref="closeBtnRef"
              type="button"
              class="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center border border-[#333] text-[14px] text-[#ccc] hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              aria-label="Tutup drawer nota pesanan"
              @click="emit('close')"
            >
              ✕
            </button>
          </div>

          <!-- Body -->
          <div class="flex-1 space-y-5 overflow-y-auto px-6 py-5 max-[700px]:px-5">
            <div v-if="resolvedLines.length === 0" class="border border-[#292929] bg-[#141414] p-6 text-center text-[13px] text-[#a3a3a3]">
              Nota masih kosong. Pilih Paket All In, Tarif Satuan (Feed/Story), atau Paket Visit di katalog.
            </div>

            <template v-else>
              <!-- Smart Savings Suggestions (Two-Way) -->
              <div
                v-for="suggestion in savingsSuggestions"
                :key="suggestion.id"
                role="status"
                class="border border-[#ed3541] bg-[#1a1012] p-4"
              >
                <div class="text-[10px] font-bold tracking-[1.4px] text-[#ed3541] uppercase">
                  {{ suggestion.direction === 'UPGRADE_TO_ALL_IN' ? 'REKOMENDASI PAKET HEMAT' : 'TARIF SATUAN LEBIH HEMAT' }}
                </div>
                <div class="mt-1 text-[14px] font-extrabold text-white">{{ suggestion.headline }}</div>
                <p class="mt-1 mb-3 text-[12px] leading-[1.55] text-[#d4d4d4]">{{ suggestion.detail }}</p>
                <button
                  type="button"
                  class="min-h-[44px] cursor-pointer bg-[#c81e2b] px-4 py-2 text-[10px] font-bold tracking-[1.3px] text-white uppercase hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  @click="emit('applySavings', suggestion)"
                >
                  {{ suggestion.ctaLabel }} →
                </button>
              </div>

              <!-- Itemized Nota Lines -->
              <div class="space-y-3">
                <article
                  v-for="line in resolvedLines"
                  :key="line.id"
                  class="border border-[#292929] bg-[#141414] p-4"
                >
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <span class="inline-block border border-[#ed3541]/40 bg-[#ed3541]/10 px-2 py-0.5 text-[9px] font-bold tracking-[1.2px] text-[#ed3541] uppercase">
                        {{ CONTENT_FORMAT_LABELS[line.contentFormat] }}
                      </span>
                      <h3 class="mt-2 mb-0.5 text-[15px] font-extrabold leading-snug text-white">
                        {{ line.label }}
                      </h3>
                      <div class="text-[11px] text-[#a3a3a3]">{{ line.sublabel }}</div>
                    </div>
                    <div class="shrink-0 text-right">
                      <div class="text-[16px] font-black text-white tabular-nums">
                        {{ formatIdr(line.subtotalIdr) }}
                      </div>
                      <button
                        type="button"
                        class="mt-1 inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-end px-1 text-[10px] tracking-[1px] text-[#a3a3a3] uppercase hover:text-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                        @click="emit('removeItem', line.id)"
                      >
                        HAPUS
                      </button>
                    </div>
                  </div>

                  <!-- Per-Account Breakdown for A La Carte -->
                  <ul
                    v-if="line.itemKind === 'A_LA_CARTE'"
                    class="mt-3 mb-0 list-none divide-y divide-[#242424] border-t border-[#242424] p-0"
                  >
                    <li
                      v-for="entry in line.accounts"
                      :key="entry.account.id"
                      class="flex items-center justify-between gap-2 py-2 text-[12px]"
                    >
                      <span class="truncate text-[#e5e5e5]">
                        1x {{ CONTENT_FORMAT_LABELS[line.contentFormat] }} — <strong>{{ entry.account.handle }}</strong>
                      </span>
                      <span class="flex shrink-0 items-center gap-3">
                        <span class="font-semibold text-white tabular-nums">{{ formatIdr(entry.unitPriceIdr ?? 0) }}</span>
                        <button
                          type="button"
                          class="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center text-[11px] text-[#a3a3a3] hover:text-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                          :aria-label="`Hapus ${entry.account.handle} dari ${CONTENT_FORMAT_LABELS[line.contentFormat]}`"
                          @click="emit('removeAlaCarteAccount', { itemId: line.id, accountId: entry.account.id })"
                        >
                          ✕
                        </button>
                      </span>
                    </li>
                  </ul>

                  <!-- Account Chips for All In / Visit -->
                  <div v-else class="mt-3 border-t border-[#242424] pt-3">
                    <div class="flex flex-wrap gap-1.5">
                      <span
                        v-for="entry in line.accounts"
                        :key="entry.account.id"
                        class="border border-[#292929] bg-[#0b0b0b] px-2 py-0.5 text-[10px] text-[#ddd]"
                      >
                        {{ entry.account.handle }}
                      </span>
                    </div>
                    <div v-if="line.bonusMirroringNote" class="mt-2 text-[11px] font-semibold text-[#ed3541]">
                      + {{ line.bonusMirroringNote }}
                    </div>
                  </div>

                  <!-- Controls: Publication Style (Feed/Reels only) & Edit Accounts -->
                  <div
                    v-if="line.itemKind === 'ALL_IN_BUNDLE' || (line.itemKind === 'A_LA_CARTE' && line.contentFormat === 'FEED_REELS' && line.accounts.length >= 2)"
                    class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#242424] pt-3"
                  >
                    <div
                      v-if="line.contentFormat === 'FEED_REELS'"
                      class="inline-flex border border-[#292929]"
                      role="group"
                      aria-label="Gaya penayangan baris nota"
                    >
                      <button
                        type="button"
                        :aria-pressed="line.publicationStyle === 'SEPARATE'"
                        class="min-h-[38px] cursor-pointer px-3 py-1.5 text-[10px] font-semibold uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
                        :class="line.publicationStyle === 'SEPARATE' ? 'bg-white text-[#0b0b0b]' : 'bg-[#0b0b0b] text-[#a3a3a3]'"
                        @click="emit('setPublicationStyle', { itemId: line.id, style: 'SEPARATE' })"
                      >
                        Post Sendiri
                      </button>
                      <button
                        type="button"
                        :aria-pressed="line.publicationStyle === 'COLLAB'"
                        class="min-h-[38px] cursor-pointer px-3 py-1.5 text-[10px] font-semibold uppercase focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#ed3541] max-lg:min-h-[44px]"
                        :class="line.publicationStyle === 'COLLAB' ? 'bg-white text-[#0b0b0b]' : 'bg-[#0b0b0b] text-[#a3a3a3]'"
                        @click="emit('setPublicationStyle', { itemId: line.id, style: 'COLLAB' })"
                      >
                        Collab
                      </button>
                    </div>
                    <span v-else class="text-[10px] tracking-[1px] text-[#a3a3a3] uppercase">INSTASTORY 24 JAM</span>

                    <button
                      v-if="line.itemKind === 'ALL_IN_BUNDLE'"
                      type="button"
                      class="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-[10px] font-bold tracking-[1.1px] text-[#ed3541] uppercase hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                      @click="emit('editAllInItem', line)"
                    >
                      UBAH {{ line.accounts.length }} AKUN
                    </button>
                  </div>
                  <p
                    v-if="line.contentFormat === 'FEED_REELS' && line.publicationStyle === 'COLLAB' && line.accounts.length > IG_COLLAB_MAX_ACCOUNTS"
                    class="mt-2.5 mb-0 border-l-2 border-[#ed3541] pl-2.5 text-[11px] leading-[1.45] text-[#ccc]"
                  >
                    Batas IG maks. {{ IG_COLLAB_MAX_ACCOUNTS }} akun per post Collab — untuk {{ line.accounts.length }} akun, Admin membagi menjadi klaster Collab (maks. 5 akun/post) tanpa biaya tambahan.
                  </p>
                </article>
              </div>

              <!-- Payment Scheme Radio -->
              <div class="border-t border-[#292929] pt-5">
                <div class="mb-2.5 text-[10px] font-bold tracking-[1.5px] text-[#a3a3a3] uppercase">
                  SKEMA PEMBAYARAN (BERLAKU SEMUA PAKET)
                </div>
                <div
                  class="grid grid-cols-3 gap-2"
                  role="radiogroup"
                  aria-label="Pilih skema pembayaran nota"
                  @keydown="onSchemeGroupKeydown"
                >
                  <button
                    v-for="scheme in ALL_PAYMENT_SCHEMES"
                    :key="scheme"
                    type="button"
                    role="radio"
                    :aria-checked="paymentScheme === scheme"
                    :tabindex="paymentScheme === scheme ? 0 : -1"
                    class="min-h-[46px] cursor-pointer border px-2.5 py-2 text-center text-[11px] font-bold uppercase transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                    :class="paymentScheme === scheme ? 'border-[#ed3541] bg-[#1a1a1a] text-white' : 'border-[#292929] bg-[#141414] text-[#bbb] hover:border-white/30'"
                    @click="emit('setPaymentScheme', scheme)"
                  >
                    {{ PAYMENT_SCHEME_LABELS[scheme] }}
                  </button>
                </div>
              </div>
            </template>
          </div>

          <!-- Sticky Footer -->
          <div v-if="draft && resolvedLines.length > 0" class="shrink-0 border-t border-[#292929] bg-[#111] px-6 py-4 max-[700px]:px-5">
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-[11px] tracking-[1.2px] text-[#a3a3a3] uppercase">TOTAL NOTA ({{ resolvedLines.length }} ITEM)</span>
              <span class="text-[24px] font-black tracking-[-0.03em] text-white tabular-nums">
                {{ formatIdr(draft.totalPriceIdr) }}
              </span>
            </div>
            <div v-if="paymentScheme === 'DP'" class="mt-1 flex items-baseline justify-between text-[12px] text-[#ccc]">
              <span>Bayar Awal DP 50%</span>
              <strong class="text-[#ed3541] tabular-nums">{{ formatIdr(draft.payNowIdr) }}</strong>
            </div>

            <div class="mt-4 flex flex-col gap-2">
              <button
                type="button"
                class="flex min-h-[46px] w-full cursor-pointer items-center justify-between bg-[#c81e2b] px-4 py-3 text-[11px] font-bold tracking-[1.4px] text-white uppercase hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                @click="emit('checkout')"
              >
                <span>LANJUT 1x CHECKOUT SEKARANG</span>
                <span aria-hidden="true">→</span>
              </button>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  class="min-h-[44px] cursor-pointer border border-white/25 bg-[#141414] px-3 py-2 text-[10px] font-bold tracking-[1.2px] text-white uppercase hover:border-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  @click="handleAskAdmin"
                >
                  TANYA ADMIN
                </button>
                <button
                  type="button"
                  class="min-h-[44px] cursor-pointer border border-[#333] bg-transparent px-3 py-2 text-[10px] tracking-[1.2px] text-[#a3a3a3] uppercase hover:border-[#ed3541] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  @click="emit('clearAll')"
                >
                  KOSONGKAN NOTA
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
