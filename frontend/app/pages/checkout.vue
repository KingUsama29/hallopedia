<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import CheckoutOrderSummary from '~/components/checkout/CheckoutOrderSummary.vue'
import CheckoutScheduleSection from '~/components/checkout/CheckoutScheduleSection.vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import { useCatalogData } from '~/composables/useCatalogData'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'
import { useOrderPortal, type ServerOrderQuote } from '~/composables/useOrderPortal'
import { handleRadioGroupKeydown } from '~/composables/useRadioGroupNavigation'
import { PAYMENT_SCHEME_LABELS, formatIdr, type PaymentScheme } from '~/data/catalog'
import { getLocalTodayIsoDate, resolveCheckoutPricing } from '~/data/orders'

definePageMeta({ middleware: 'auth' })

const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { orderDraft, recreateNotice, clearRecreateNotice, hydrateOrderDraft } = useOrderDraft()
const { currentCustomer, isAuthHydrated, hydrateAuth } = useCustomerAuth()
const { fetchOrderQuote, submitCheckoutOrder } = useOrderPortal()

const brandName = ref('')
const contactWhatsapp = ref('')
const selectedScheme = ref<PaymentScheme>('FULL')
const invoiceCompanyName = ref('')
const invoicePoNumber = ref('')
const targetPublishDate = ref('')
const targetPublishTimeWita = ref('')
const visitMeetingLocation = ref('')
const visitMeetingMapsUrl = ref('')
const initialNotes = ref('')
const formError = ref('')
const formErrorRef = ref<HTMLElement | null>(null)
const isSubmitting = ref(false)
const serverQuote = ref<ServerOrderQuote | null>(null)
let quoteRequestSeq = 0
let lastQuoteKey = ''

const todayIsoDate = computed(() => getLocalTodayIsoDate())

const pricingSummary = computed(() =>
  orderDraft.value
    ? resolveCheckoutPricing(orderDraft.value, accounts.value, packages.value, selectedScheme.value)
    : null,
)
const effectiveTotalIdr = computed(() => serverQuote.value?.totalIdr ?? pricingSummary.value?.totalIdr ?? 0)
const effectivePayNowIdr = computed(() => serverQuote.value?.payNowIdr ?? pricingSummary.value?.payNowIdr ?? 0)
const effectiveRemainingIdr = computed(() => serverQuote.value?.remainingAfterPayNowIdr ?? pricingSummary.value?.remainingIdr ?? 0)
const effectiveAllowedSchemes = computed(() => serverQuote.value?.allowedPaymentSchemes ?? pricingSummary.value?.allowedSchemes ?? [])

async function refreshServerQuote() {
  if (!orderDraft.value || !import.meta.client) {
    serverQuote.value = null
    lastQuoteKey = ''
    return
  }
  const key = JSON.stringify({ scheme: selectedScheme.value, items: orderDraft.value.items })
  if (key === lastQuoteKey) return
  lastQuoteKey = key
  const seq = ++quoteRequestSeq
  const quote = await fetchOrderQuote(orderDraft.value, selectedScheme.value)
  if (seq !== quoteRequestSeq) return
  serverQuote.value = quote
  if (!quote) lastQuoteKey = ''
}

watch(
  orderDraft,
  (draft) => {
    if (!draft) {
      serverQuote.value = null
      lastQuoteKey = ''
      return
    }
    selectedScheme.value = resolveCheckoutPricing(draft, accounts.value, packages.value, draft.paymentScheme).effectiveScheme
  },
  { immediate: true },
)

watch([orderDraft, selectedScheme], () => void refreshServerQuote(), { immediate: true, flush: 'post' })

watch(
  currentCustomer,
  (cust) => {
    if (!cust) return
    if (!brandName.value) brandName.value = cust.brandName
    if (!contactWhatsapp.value) contactWhatsapp.value = cust.whatsappNumber
  },
  { immediate: true },
)

onMounted(async () => {
  await hydrateCatalogOverrides()
  await hydrateAuth()
  hydrateOrderDraft(accounts.value, packages.value)
  if (!currentCustomer.value) {
    await navigateTo({ path: '/login', query: { redirect: '/checkout' } })
    return
  }
  brandName.value = currentCustomer.value.brandName
  contactWhatsapp.value = currentCustomer.value.whatsappNumber
})

function schemeSubtitle(scheme: PaymentScheme): string {
  if (scheme === 'FULL') return 'Pelunasan 100% langsung diproses via Midtrans.'
  if (scheme === 'DP') return 'Bayar 50% di awal untuk kunci jadwal; pelunasan sebelum tayang.'
  return 'Tagihan resmi atas nama instansi (menunggu persetujuan admin).'
}

async function setFormError(message: string) {
  formError.value = message
  if (!message || !import.meta.client) return
  await nextTick()
  formErrorRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  formErrorRef.value?.focus({ preventScroll: true })
}

async function handleCheckoutSubmit() {
  if (isSubmitting.value) return
  formError.value = ''
  if (!currentCustomer.value || !orderDraft.value) return

  isSubmitting.value = true
  try {
    const result = await submitCheckoutOrder(
      {
        customer: currentCustomer.value,
        draft: orderDraft.value,
        brandName: brandName.value,
        contactWhatsapp: contactWhatsapp.value,
        paymentScheme: selectedScheme.value,
        invoiceCompanyName: invoiceCompanyName.value,
        invoicePoNumber: invoicePoNumber.value,
        targetPublishDate: targetPublishDate.value,
        targetPublishTimeWita: targetPublishTimeWita.value,
        visitMeetingLocation: visitMeetingLocation.value,
        visitMeetingMapsUrl: visitMeetingMapsUrl.value,
        initialNotes: initialNotes.value,
      },
      accounts.value,
      packages.value,
    )
    if (!result.ok) {
      await setFormError(result.error)
      return
    }
    await navigateTo(`/dashboard/orders/${result.order.id}`)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-[#f6f5f2] text-[#0b0b0b]">
    <PortalTopBar />

    <section class="mx-auto max-w-[1400px] px-[6%] pt-[clamp(44px,6vw,84px)] pb-[112px] max-[700px]:px-[5%]">
      <div class="mb-8 border-b border-black/15 pb-6">
        <div class="flex items-center gap-[10px] text-[10px] font-bold tracking-[2px] text-[#525252] uppercase">
          <span class="h-[7px] w-[7px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
          KONFIRMASI &amp; PEMBAYARAN
        </div>
        <h1 class="mt-3 mb-2 text-[clamp(30px,4.2vw,52px)] font-extrabold leading-[1.02] tracking-[-0.04em] text-[#0b0b0b]">
          Checkout Layanan Iklan
        </h1>
        <p class="m-0 max-w-[660px] text-[13px] leading-[1.6] text-[#525252]">
          Verifikasi rincian paket dan metode pembayaran Anda. Pengiriman brief lengkap, caption, serta materi Google Drive akan dilakukan setelah pesanan dibuat.
        </p>
      </div>

      <!-- Loading Auth Hydration State -->
      <div v-if="!isAuthHydrated || !currentCustomer" class="border border-black/15 bg-white p-8 text-[13px] text-[#525252]" aria-busy="true">
        Memuat data checkout Anda...
      </div>

      <!-- Empty Draft State -->
      <div v-else-if="!orderDraft || !pricingSummary" class="border border-black/15 bg-white p-8 sm:p-12">
        <h2 class="mt-0 mb-2 text-[22px] font-bold tracking-[-0.03em] text-[#0b0b0b]">
          Belum Ada Paket Iklan yang Dipilih
        </h2>
        <p class="mt-0 mb-6 max-w-[520px] text-[13px] leading-[1.65] text-[#525252]">
          Silakan pilih Paket Hemat All In, Tarif Satuan (Feed/Reels &amp; Instastory), atau Paket Visit + Talent dari katalog terlebih dahulu sebelum melanjutkan checkout.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink
            to="/#katalog"
            class="inline-flex min-h-[46px] items-center gap-2 bg-[#c81e2b] px-5 py-3 text-[11px] font-bold tracking-[1.4px] text-white uppercase no-underline transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
          >
            <span>PILIH PAKET DI KATALOG</span>
            <span aria-hidden="true">→</span>
          </NuxtLink>
          <NuxtLink
            to="/dashboard/orders"
            class="inline-flex min-h-[46px] items-center border border-black/25 px-5 py-3 text-[11px] font-bold tracking-[1.4px] text-[#0b0b0b] uppercase no-underline transition-colors hover:border-[#0b0b0b]"
          >
            PESANAN SAYA
          </NuxtLink>
        </div>
      </div>

      <!-- Checkout Grid -->
      <div v-else class="space-y-6">
        <div
          v-if="recreateNotice"
          role="status"
          aria-live="polite"
          class="flex flex-wrap items-center justify-between gap-3 border-l-4 border-[#0b0b0b] bg-white px-5 py-3.5 text-[12px] text-[#0b0b0b] shadow-none"
        >
          <p class="m-0 leading-[1.55]">
            <strong class="font-bold">Nota dimuat ulang dari {{ recreateNotice.sourceOrderCode }}:</strong>
            <template v-if="recreateNotice.priceChanged">
              Tarif telah disesuaikan ke harga katalog terbaru ({{ formatIdr(recreateNotice.previousTotalIdr) }} → <strong class="text-[#b81d28]">{{ formatIdr(recreateNotice.nextTotalIdr) }}</strong>).
            </template>
            <template v-else>
              Komposisi layanan siap dilanjutkan dengan tarif katalog terbaru ({{ formatIdr(recreateNotice.nextTotalIdr) }}).
            </template>
            <span v-if="recreateNotice.droppedItemsCount > 0"> {{ recreateNotice.droppedItemsCount }} item lama tidak lagi tersedia dan telah disesuaikan.</span>
          </p>
          <button
            type="button"
            class="min-h-[36px] shrink-0 cursor-pointer border border-black/20 px-3 py-1 text-[10px] font-bold tracking-[1.2px] text-[#0b0b0b] uppercase hover:border-[#0b0b0b] max-lg:min-h-[44px]"
            @click="clearRecreateNotice"
          >
            TUTUP
          </button>
        </div>
        <div class="grid grid-cols-1 gap-8 lg:grid-cols-[1.25fr_0.75fr] lg:items-start">
        <form class="space-y-6 border border-black/15 bg-white p-6 sm:p-8" @submit.prevent="handleCheckoutSubmit">
          <p
            v-if="formError"
            ref="formErrorRef"
            tabindex="-1"
            role="alert"
            aria-live="polite"
            class="m-0 border-l-2 border-[#ed3541] bg-[#0b0b0b] px-4 py-3 text-[12px] text-white focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-[#ed3541]"
          >
            {{ formError }}
          </p>

          <!-- 1. Identitas Pemesan -->
          <div>
            <div class="mb-4 border-b border-black/10 pb-2 text-[11px] font-bold tracking-[1.5px] text-[#0b0b0b] uppercase">
              01 · KONFIRMASI KONTAK &amp; BRAND
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="checkout-brand" class="mb-1.5 block text-[10px] font-bold tracking-[1.3px] text-[#525252] uppercase">
                  NAMA BRAND / PENGIKLAN *
                </label>
                <input
                  id="checkout-brand"
                  v-model="brandName"
                  type="text"
                  required
                  placeholder="Nama brand atau usaha Anda"
                  class="min-h-[46px] w-full border border-black/20 bg-white px-3.5 text-[13px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
                />
              </div>
              <div>
                <label for="checkout-wa" class="mb-1.5 block text-[10px] font-bold tracking-[1.3px] text-[#525252] uppercase">
                  WHATSAPP KOORDINASI *
                </label>
                <input
                  id="checkout-wa"
                  v-model="contactWhatsapp"
                  type="tel"
                  required
                  placeholder="0812xxxxxxxx"
                  class="min-h-[46px] w-full border border-black/20 bg-white px-3.5 text-[13px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
                />
              </div>
            </div>
            <p v-if="currentCustomer" class="mt-2 mb-0 text-[11px] text-[#525252]">
              Terdaftar atas nama <strong>{{ currentCustomer.fullName }}</strong> ({{ currentCustomer.email }}).
            </p>
          </div>

          <!-- 2. Jadwal Target, Lokasi Visit & Catatan -->
          <CheckoutScheduleSection
            v-model:target-date="targetPublishDate"
            v-model:target-time-wita="targetPublishTimeWita"
            v-model:visit-location="visitMeetingLocation"
            v-model:visit-maps-url="visitMeetingMapsUrl"
            v-model:initial-notes="initialNotes"
            :service-type="pricingSummary.serviceType"
            :min-date="todayIsoDate"
          />

          <!-- 3. Skema Pembayaran -->
          <div>
            <div class="mb-4 border-b border-black/10 pb-2 text-[11px] font-bold tracking-[1.5px] text-[#0b0b0b] uppercase">
              03 · PILIH SKEMA PEMBAYARAN
            </div>
            <div
              class="grid gap-2.5 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Pilih skema pembayaran"
              @keydown="handleRadioGroupKeydown($event, effectiveAllowedSchemes, selectedScheme, (s) => (selectedScheme = s))"
            >
              <button
                v-for="scheme in effectiveAllowedSchemes"
                :key="scheme"
                type="button"
                role="radio"
                :tabindex="selectedScheme === scheme ? 0 : -1"
                :aria-checked="selectedScheme === scheme"
                class="min-h-[44px] cursor-pointer border p-3.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                :class="selectedScheme === scheme ? 'border-[#ed3541] bg-[#0b0b0b] text-white' : 'border-black/20 bg-[#f6f5f2] text-[#0b0b0b] hover:border-[#0b0b0b]'"
                @click="selectedScheme = scheme"
              >
                <div class="text-[11px] font-bold tracking-[1px] uppercase">{{ PAYMENT_SCHEME_LABELS[scheme] }}</div>
                <div class="mt-1 text-[11px] leading-[1.45]" :class="selectedScheme === scheme ? 'text-[#ccc]' : 'text-[#525252]'">
                  {{ schemeSubtitle(scheme) }}
                </div>
              </button>
            </div>

            <!-- Kolom Wajib Invoice Resmi -->
            <div
              v-if="selectedScheme === 'INVOICE'"
              class="mt-4 space-y-3 border-l-2 border-[#ed3541] bg-[#f6f5f2] p-4"
            >
              <div class="text-[10px] font-bold tracking-[1.4px] text-[#b81d28] uppercase">
                DATA PENGAJUAN INVOICE RESMI
              </div>
              <div class="grid gap-3 sm:grid-cols-2">
                <div>
                  <label for="invoice-company" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[#525252] uppercase">
                    NAMA PERUSAHAAN / INSTANSI *
                  </label>
                  <input
                    id="invoice-company"
                    v-model="invoiceCompanyName"
                    type="text"
                    required
                    placeholder="Contoh: PT Kaltim Sejahtera"
                    class="min-h-[44px] w-full border border-black/25 bg-white px-3 text-[13px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
                  />
                </div>
                <div>
                  <label for="invoice-po" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[#525252] uppercase">
                    NOMOR PO / CATATAN TERMIN (OPSIONAL)
                  </label>
                  <input
                    id="invoice-po"
                    v-model="invoicePoNumber"
                    type="text"
                    placeholder="PO-2026-001 atau jatuh tempo 14 hari"
                    class="min-h-[44px] w-full border border-black/25 bg-white px-3 text-[13px] text-[#0b0b0b] focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
                  />
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            :disabled="isSubmitting"
            class="flex min-h-[50px] w-full cursor-pointer items-center justify-between bg-[#c81e2b] px-6 py-3.5 text-[11px] font-bold tracking-[1.6px] text-white uppercase transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
          >
            <span>
              {{
                isSubmitting
                  ? 'MEMPROSES PESANAN...'
                  : selectedScheme === 'INVOICE'
                    ? 'AJUKAN INVOICE & BUAT PESANAN'
                    : 'BUAT PESANAN & LANJUT KE PEMBAYARAN'
              }}
            </span>
            <span aria-hidden="true">→</span>
          </button>
        </form>

        <CheckoutOrderSummary
          :source-name="serverQuote?.sourceName ?? pricingSummary.sourceName"
          :service-type="serverQuote?.serviceType ?? pricingSummary.serviceType"
          :resolved-lines="pricingSummary.resolvedLines"
          :total-idr="effectiveTotalIdr"
          :pay-now-idr="effectivePayNowIdr"
          :remaining-idr="effectiveRemainingIdr"
          :selected-scheme="selectedScheme"
        />
        </div>
      </div>
    </section>
  </div>
</template>

