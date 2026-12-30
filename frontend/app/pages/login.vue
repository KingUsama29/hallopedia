<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, CheckCircle2, Lock, LogIn, Mail } from '@lucide/vue'
import CheckoutDraftPreviewCard from '~/components/checkout/CheckoutDraftPreviewCard.vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import { useAppToast } from '~/composables/useAppToast'
import { useCatalogData } from '~/composables/useCatalogData'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'

const route = useRoute()
const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { orderDraft, hydrateOrderDraft } = useOrderDraft()
const { currentCustomer, hydrateAuth, loginCustomer } = useCustomerAuth()
const { toastError, toastSuccess } = useAppToast()

const email = ref('')
const secretInput = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)

const safeRedirectPath = computed(() => {
  const raw = route.query.redirect
  return typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')
    ? raw
    : '/dashboard/orders'
})

const registerLinkLocation = computed(() =>
  route.query.redirect ? { path: '/register', query: { redirect: safeRedirectPath.value } } : '/register',
)

onMounted(async () => {
  await hydrateCatalogOverrides()
  await hydrateAuth()
  hydrateOrderDraft(accounts.value, packages.value)
  if (currentCustomer.value) {
    await navigateTo(safeRedirectPath.value)
  }
})

async function handleSubmit() {
  if (isSubmitting.value) return
  errorMessage.value = ''
  isSubmitting.value = true
  try {
    const result = await loginCustomer({
      email: email.value,
      secretInput: secretInput.value,
    })
    if (!result.ok) {
      errorMessage.value = result.error
      toastError(result.error)
      return
    }
    toastSuccess('Berhasil masuk ke Portal Hallopedia.')
    await navigateTo(safeRedirectPath.value)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-[#f4f3ef] text-[#0b0b0b]">
    <PortalTopBar />

    <section class="mx-auto max-w-[1200px] px-[5%] pt-[clamp(36px,6vw,72px)] pb-[112px] sm:px-[6%]">
      <div class="grid grid-cols-1 gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
        <div class="portal-card p-6 sm:p-9">
          <div class="inline-flex items-center gap-2 rounded-full border border-black/10 bg-[#f4f3ef] px-3 py-1 text-[11px] font-bold text-[#404040]">
            <LogIn class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
            <span>Akses Akun Pelanggan</span>
          </div>

          <h1 class="mt-4 mb-2 text-[clamp(28px,3.6vw,40px)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0b0b0b]">
            Masuk ke Portal Pemesanan
          </h1>
          <p class="mt-0 mb-6 text-[14px] leading-[1.6] text-[#525252]">
            Masuk untuk melanjutkan checkout, memantau status pembayaran, serta mengelola brief dan jadwal publikasi pesanan Anda.
          </p>

          <p
            v-if="errorMessage"
            role="alert"
            aria-live="polite"
            class="mb-5 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-3 text-[13px] font-semibold text-[#8f141e]"
          >
            {{ errorMessage }}
          </p>

          <form class="space-y-4" @submit.prevent="handleSubmit">
            <div>
              <label for="login-email" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                <Mail class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                <span>Alamat Email</span>
              </label>
              <input
                id="login-email"
                v-model="email"
                type="email"
                autocomplete="email"
                required
                placeholder="nama@brandanda.id"
                class="portal-input"
              />
            </div>

            <div>
              <label for="login-password" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                <Lock class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                <span>Kata Sandi</span>
              </label>
              <input
                id="login-password"
                v-model="secretInput"
                type="password"
                autocomplete="current-password"
                required
                placeholder="Masukkan kata sandi akun Anda"
                class="portal-input"
              />
            </div>

            <button
              type="submit"
              :disabled="isSubmitting"
              class="mt-2 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-6 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
            >
              <span>{{ isSubmitting ? 'Memverifikasi...' : 'Masuk & Lanjutkan' }}</span>
              <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
            </button>
          </form>

          <div class="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-black/[0.08] pt-5 text-[13px]">
            <span class="text-[#525252]">
              Belum punya akun?
              <NuxtLink
                :to="registerLinkLocation"
                class="font-bold text-[#b81d28] underline decoration-[#c81e2b]/50 underline-offset-4 hover:text-[#ed3541]"
              >
                Daftar Sekarang
              </NuxtLink>
            </span>
          </div>
        </div>

        <div class="space-y-5">
          <CheckoutDraftPreviewCard v-if="orderDraft" :draft="orderDraft" />

          <div v-else class="portal-card p-6 sm:p-7">
            <div class="text-[11px] font-bold tracking-[1px] text-[#525252] uppercase">
              Alur Pemesanan Hallopedia
            </div>
            <ol class="mt-4 mb-0 list-none space-y-3 p-0 text-[13px] leading-[1.6] text-[#262626]">
              <li class="flex items-start gap-2.5">
                <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
                <span>Pilih paket Hemat All In, satuan akun media, atau Paket Visit di Katalog.</span>
              </li>
              <li class="flex items-start gap-2.5">
                <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
                <span>Selesaikan checkout dengan pembayaran Penuh, DP 50%, atau pengajuan Invoice resmi.</span>
              </li>
              <li class="flex items-start gap-2.5">
                <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
                <span>Kirim brief, unggah gambar/Drive, kunci jadwal WITA, dan pantau tayang di satu portal.</span>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
