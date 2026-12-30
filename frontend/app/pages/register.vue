<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, Building2, CheckCircle2, Lock, Mail, Phone, User, UserPlus } from '@lucide/vue'
import CheckoutDraftPreviewCard from '~/components/checkout/CheckoutDraftPreviewCard.vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import { useAppToast } from '~/composables/useAppToast'
import { useCatalogData } from '~/composables/useCatalogData'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { useOrderDraft } from '~/composables/useOrderDraft'

const route = useRoute()
const { accounts, packages, hydrateCatalogOverrides } = useCatalogData()
const { orderDraft, hydrateOrderDraft } = useOrderDraft()
const { currentCustomer, hydrateAuth, registerCustomer } = useCustomerAuth()
const { toastError, toastSuccess } = useAppToast()

const fullName = ref('')
const brandName = ref('')
const email = ref('')
const whatsappNumber = ref('')
const secretInput = ref('')
const errorMessage = ref('')
const isSubmitting = ref(false)

const safeRedirectPath = computed(() => {
  const raw = route.query.redirect
  return typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')
    ? raw
    : '/dashboard/orders'
})

const loginLinkLocation = computed(() =>
  route.query.redirect ? { path: '/login', query: { redirect: safeRedirectPath.value } } : '/login',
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
    const result = await registerCustomer({
      fullName: fullName.value,
      brandName: brandName.value,
      email: email.value,
      whatsappNumber: whatsappNumber.value,
      secretInput: secretInput.value,
    })
    if (!result.ok) {
      errorMessage.value = result.error
      toastError(result.error)
      return
    }
    toastSuccess('Pendaftaran berhasil! Selamat datang di Hallopedia.')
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
      <div class="grid grid-cols-1 gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <div class="portal-card p-6 sm:p-9">
          <div class="inline-flex items-center gap-2 rounded-full border border-black/10 bg-[#f4f3ef] px-3 py-1 text-[11px] font-bold text-[#404040]">
            <UserPlus class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2.2" aria-hidden="true" />
            <span>Pendaftaran Pelanggan Baru</span>
          </div>

          <h1 class="mt-4 mb-2 text-[clamp(28px,3.6vw,40px)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0b0b0b]">
            Buat Akun Pengiklan
          </h1>
          <p class="mt-0 mb-6 text-[14px] leading-[1.6] text-[#525252]">
            Akun ini menyimpan riwayat pesanan, pengiriman brief &amp; materi, jadwal tayang WITA, serta percakapan langsung dengan Admin.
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
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="reg-fullname" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                  <User class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                  <span>Nama Lengkap *</span>
                </label>
                <input
                  id="reg-fullname"
                  v-model="fullName"
                  type="text"
                  autocomplete="name"
                  required
                  placeholder="Nama penanggung jawab"
                  class="portal-input"
                />
              </div>

              <div>
                <label for="reg-brand" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                  <Building2 class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                  <span>Nama Brand / Usaha (Opsional)</span>
                </label>
                <input
                  id="reg-brand"
                  v-model="brandName"
                  type="text"
                  placeholder="Misal: Kopi Mahakam"
                  class="portal-input"
                />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="reg-email" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                  <Mail class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                  <span>Alamat Email *</span>
                </label>
                <input
                  id="reg-email"
                  v-model="email"
                  type="email"
                  autocomplete="email"
                  required
                  placeholder="nama@brandanda.id"
                  class="portal-input"
                />
              </div>

              <div>
                <label for="reg-whatsapp" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                  <Phone class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                  <span>Nomor WhatsApp Aktif *</span>
                </label>
                <input
                  id="reg-whatsapp"
                  v-model="whatsappNumber"
                  type="tel"
                  autocomplete="tel"
                  required
                  placeholder="0812xxxxxxxx"
                  class="portal-input"
                />
              </div>
            </div>

            <div>
              <label for="reg-password" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                <Lock class="h-3.5 w-3.5 text-[#737373]" :stroke-width="2" aria-hidden="true" />
                <span>Kata Sandi *</span>
              </label>
              <input
                id="reg-password"
                v-model="secretInput"
                type="password"
                autocomplete="new-password"
                required
                minlength="8"
                placeholder="Minimal 8 karakter"
                class="portal-input"
              />
            </div>

            <button
              type="submit"
              :disabled="isSubmitting"
              class="mt-2 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#c81e2b] px-6 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
            >
              <span>{{ isSubmitting ? 'Mendaftarkan Akun...' : 'Daftar & Lanjutkan' }}</span>
              <ArrowRight class="h-4 w-4" :stroke-width="2.2" aria-hidden="true" />
            </button>
          </form>

          <p class="mt-6 mb-0 border-t border-black/[0.08] pt-5 text-[13px] text-[#525252]">
            Sudah pernah mendaftar?
            <NuxtLink
              :to="loginLinkLocation"
              class="font-bold text-[#b81d28] underline decoration-[#c81e2b]/50 underline-offset-4 hover:text-[#ed3541]"
            >
              Masuk di sini
            </NuxtLink>
          </p>
        </div>

        <div class="space-y-5">
          <CheckoutDraftPreviewCard v-if="orderDraft" :draft="orderDraft" />

          <div v-else class="portal-card p-6 sm:p-7">
            <div class="text-[11px] font-bold tracking-[1px] text-[#525252] uppercase">
              Keuntungan Akun Pelanggan
            </div>
            <ul class="mt-4 mb-0 list-none space-y-3 p-0 text-[13px] leading-[1.6] text-[#262626]">
              <li class="flex items-start gap-2.5">
                <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" :stroke-width="2.2" aria-hidden="true" />
                <span>Lacak status pembayaran Penuh, DP 50%, maupun Invoice secara transparan.</span>
              </li>
              <li class="flex items-start gap-2.5">
                <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" :stroke-width="2.2" aria-hidden="true" />
                <span>Kirim brief, unggah materi gambar/PDF, atau tautan Google Drive per pesanan.</span>
              </li>
              <li class="flex items-start gap-2.5">
                <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" :stroke-width="2.2" aria-hidden="true" />
                <span>Terhubung langsung ke Live Chat Admin real-time &amp; notifikasi perangkat.</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
