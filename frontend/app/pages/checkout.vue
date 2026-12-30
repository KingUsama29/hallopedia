<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ArrowRight, Building2, CheckCircle2, CreditCard, Phone, ReceiptText, ShoppingBag, X } from '@lucide/vue'
import CheckoutOrderSummary from '~/components/checkout/CheckoutOrderSummary.vue'
import CheckoutScheduleSection from '~/components/checkout/CheckoutScheduleSection.vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import { useAppToast } from '~/composables/useAppToast'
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
const { toastError, toastSuccess } = useAppToast()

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
  if (scheme === 'DP') return 'Bayar 50% di awal untuk kunci jadwal; lunas sebelum tayang.'
  return 'Tagihan resmi instansi (menunggu persetujuan Admin).'
}

async function setFormError(message: string) {
  formError.value = message
  if (message) toastError(message)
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
    toastSuccess(`Pesanan ${result.order.orderCode} berhasil dibuat.`)
    await navigateTo(`/dashboard/orders/${result.order.id}`)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-[#f4f3ef] text-[#0b0b0b]">
    <PortalTopBar />

    <section class="mx-auto max-w-[1400px] px-[5%] pt-[clamp(32px,5vw,60px)] pb-[112px] sm:px-[6%]">
      <div class="mb-7 border-b border-black/[0.09] pb-6">
        <div class="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-3 py-1 text-[11px] font-bold text-[#404040] shadow-sm">
          <CreditCard class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
          <span>Konfirmasi &amp; Pembayaran</span>
        </div>
        <h1 class="mt-3 mb-2 text-[clamp(28px,3.8vw,44px)] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0b0b0b]">
          Checkout Layanan Iklan
        </h1>
        <p class="m-0 max-w-[660px] text-[14px] leading-[1.6] text-[#525252]">
          Verifikasi rincian paket dan metode pembayaran Anda. Pengiriman brief lengkap, caption, serta materi Google Drive dilakukan setelah pesanan dibuat.
        </p>
      </div>

      <div v-if="!isAuthHydrated || !currentCustomer" class="portal-card p-8 text-[14px] text-[#525252]" aria-busy="true">
        Memuat data checkout Anda...
      </div>

      <div v-else-if="!orderDraft || !pricingSummary" class="portal-card p-8 sm:p-12">
        <div class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f4f3ef] text-[#c81e2b]">
          <ShoppingBag class="h-6 w-6" :stroke-width="2" aria-hidden="true" />
        </div>
        <h2 class="mt-4 mb-2 text-[22px] font-extrabold tracking-[-0.02em] text-[#0b0b0b]">
          Belum Ada Paket Iklan yang Dipilih
        </h2>
        <p class="mt-0 mb-6 max-w-[540px] text-[14px] leading-[1.65] text-[#525252]">
          Silakan pilih Paket Hemat All In, Tarif Satuan (Feed/Reels &amp; Instastory), atau Paket Visit + Talent dari katalog terlebih dahulu sebelum melanjutkan checkout.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink
            to="/#katalog"
            class="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#c81e2b] px-6 py-3 text-[13px] font-bold text-white no-underline transition-colors hover:bg-[#ed3541]"
          >
            <span>Pilih Paket di Katalog</span>
            <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/dashboard/orders"
            class="inline-flex min-h-[46px] items-center rounded-full border border-black/15 bg-white px-5 py-3 text-[13px] font-bold text-[#0b0b0b] no-underline transition-colors hover:border-[#0b0b0b]"
          >
            Pesanan Saya
          </NuxtLink>
        </div>
      </div>

      <div v-else class="space-y-6">
        <div
          v-if="recreateNotice"
          role="status"
          aria-live="polite"
          class="portal-card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-[#0b0b0b] px-5 py-4 text-[13px] text-[#0b0b0b]"
        >
          <p class="m-0 leading-[1.6]">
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
            class="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-full border border-black/15 bg-[#f4f3ef] px-3.5 py-1 text-[12px] font-bold text-[#0b0b0b] hover:border-[#0b0b0b] max-lg:min-h-[44px]"
            @click="clearRecreateNotice"
          >
            <X class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>Tutup</span>
          </button>
        </div>

        <div class="grid grid-cols-1 gap-7 lg:grid-cols-[1.25fr_0.75fr] lg:items-start">
          <form class="portal-card space-y-7 p-6 sm:p-8" @submit.prevent="handleCheckoutSubmit">
            <p
              v-if="formError"
              ref="formErrorRef"
              tabindex="-1"
              role="alert"
              aria-live="polite"
              class="m-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-3 text-[13px] font-semibold text-[#8f141e]"
            >
              {{ formError }}
            </p>

            <div>
              <div class="mb-4 inline-flex w-full items-center gap-2 border-b border-black/[0.08] pb-3 text-[13px] font-extrabold text-[#0b0b0b]">
                <Building2 class="h-4 w-4 text-[#c81e2b]" :stroke-width="2.1" aria-hidden="true" />
                <span>01 · Konfirmasi Kontak &amp; Brand</span>
              </div>
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label for="checkout-brand" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                    <Building2 class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                    <span>Nama Brand / Pengiklan *</span>
                  </label>
                  <input id="checkout-brand" v-model="brandName" type="text" required placeholder="Nama brand atau usaha Anda" class="portal-input" />
                </div>
                <div>
                  <label for="checkout-wa" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                    <Phone class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                    <span>WhatsApp Koordinasi *</span>
                  </label>
                  <input id="checkout-wa" v-model="contactWhatsapp" type="tel" required placeholder="0812xxxxxxxx" class="portal-input" />
                </div>
              </div>
              <p v-if="currentCustomer" class="mt-2.5 mb-0 text-[12px] text-[#525252]">
                Terdaftar atas nama <strong class="text-[#0b0b0b]">{{ currentCustomer.fullName }}</strong> ({{ currentCustomer.email }}).
              </p>
            </div>

            <CheckoutScheduleSection
              v-model:target-date="targetPublishDate"
              v-model:target-time-wita="targetPublishTimeWita"
              v-model:visit-location="visitMeetingLocation"
              v-model:visit-maps-url="visitMeetingMapsUrl"
              v-model:initial-notes="initialNotes"
              :service-type="pricingSummary.serviceType"
              :min-date="todayIsoDate"
            />

            <div>
              <div class="mb-4 inline-flex w-full items-center gap-2 border-b border-black/[0.08] pb-3 text-[13px] font-extrabold text-[#0b0b0b]">
                <ReceiptText class="h-4 w-4 text-[#c81e2b]" :stroke-width="2.1" aria-hidden="true" />
                <span>03 · Pilih Skema Pembayaran</span>
              </div>
              <div
                class="grid gap-3 sm:grid-cols-3"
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
                  class="flex min-h-[44px] cursor-pointer flex-col justify-between rounded-xl border p-4 text-left transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
                  :class="
                    selectedScheme === scheme
                      ? 'border-[#0b0b0b] bg-[#0b0b0b] text-white shadow-sm'
                      : 'border-black/[0.12] bg-[#f4f3ef] text-[#0b0b0b] hover:border-[#c81e2b]/50 hover:bg-white'
                  "
                  @click="selectedScheme = scheme"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[13px] font-extrabold">{{ PAYMENT_SCHEME_LABELS[scheme] }}</span>
                    <CheckCircle2
                      v-if="selectedScheme === scheme"
                      class="h-4 w-4 shrink-0 text-[#ff6b74]"
                      :stroke-width="2.3"
                      aria-hidden="true"
                    />
                  </div>
                  <div class="mt-1.5 text-[12px] leading-[1.5]" :class="selectedScheme === scheme ? 'text-[#d4d4dc]' : 'text-[#525252]'">
                    {{ schemeSubtitle(scheme) }}
                  </div>
                </button>
              </div>

              <div
                v-if="selectedScheme === 'INVOICE'"
                class="mt-4 space-y-3 rounded-xl border border-[#c81e2b]/25 border-l-4 border-l-[#c81e2b] bg-[#f4f3ef] p-4"
              >
                <div class="text-[12px] font-extrabold text-[#b81d28]">
                  Data Pengajuan Invoice Resmi
                </div>
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="invoice-company" class="mb-1.5 block text-[12px] font-bold text-[#262626]">
                      Nama Perusahaan / Instansi *
                    </label>
                    <input
                      id="invoice-company"
                      v-model="invoiceCompanyName"
                      type="text"
                      required
                      placeholder="Contoh: PT Kaltim Sejahtera"
                      class="portal-input"
                    />
                  </div>
                  <div>
                    <label for="invoice-po" class="mb-1.5 block text-[12px] font-bold text-[#262626]">
                      Nomor PO / Catatan Termin (Opsional)
                    </label>
                    <input
                      id="invoice-po"
                      v-model="invoicePoNumber"
                      type="text"
                      placeholder="PO-2026-001 atau jatuh tempo 14 hari"
                      class="portal-input"
                    />
                  </div>
                </div>
              </div>
            </div>

            <button
              type="submit"
              :disabled="isSubmitting"
              class="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-6 py-3.5 text-[13px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
            >
              <span>
                {{
                  isSubmitting
                    ? 'Memproses Pesanan...'
                    : selectedScheme === 'INVOICE'
                      ? 'Ajukan Invoice & Buat Pesanan'
                      : 'Buat Pesanan & Lanjut ke Pembayaran'
                }}
              </span>
              <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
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
