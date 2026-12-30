<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ArrowLeft, Building2, CheckCircle2, Lock, Phone, RotateCcw, Save, UserCircle2 } from '@lucide/vue'
import PortalTopBar from '~/components/portal/PortalTopBar.vue'
import AccountSecurityPanel from '~/components/ui/AccountSecurityPanel.vue'
import { useAppToast } from '~/composables/useAppToast'
import { useCustomerAuth } from '~/composables/useCustomerAuth'
import { formatShortDateTime } from '~/data/orders'

definePageMeta({ middleware: 'auth' })

const {
  currentCustomer,
  isAuthHydrated,
  hydrateAuth,
  updateCustomerProfile,
  changeCustomerPassword,
  logoutCustomer,
} = useCustomerAuth()
const { toastSuccess, toastError, toastInfo } = useAppToast()

const profileForm = reactive({ fullName: '', brandName: '', whatsappNumber: '' })
const isSavingProfile = ref(false)
const profileStatus = ref('')
const profileError = ref('')

function syncFormFromCustomer() {
  if (!currentCustomer.value) return
  profileForm.fullName = currentCustomer.value.fullName
  profileForm.brandName = currentCustomer.value.brandName
  profileForm.whatsappNumber = currentCustomer.value.whatsappNumber
}

const customerInitials = computed(() => {
  const name = currentCustomer.value?.fullName ?? 'Pengguna'
  return name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'HP'
})

const isProfileDirty = computed(() => {
  if (!currentCustomer.value) return false
  return (
    profileForm.fullName.trim() !== currentCustomer.value.fullName ||
    profileForm.brandName.trim() !== currentCustomer.value.brandName ||
    profileForm.whatsappNumber.trim() !== currentCustomer.value.whatsappNumber
  )
})

watch(() => currentCustomer.value, syncFormFromCustomer, { immediate: true })

onMounted(async () => {
  await hydrateAuth()
  if (!currentCustomer.value) {
    await navigateTo({ path: '/login', query: { redirect: '/dashboard/profile' } })
    return
  }
  syncFormFromCustomer()
})

async function handleSaveProfile() {
  if (isSavingProfile.value) return
  profileStatus.value = ''
  profileError.value = ''
  isSavingProfile.value = true
  try {
    const res = await updateCustomerProfile({
      fullName: profileForm.fullName,
      brandName: profileForm.brandName,
      whatsappNumber: profileForm.whatsappNumber,
    })
    if (!res.ok) {
      profileError.value = res.error
      toastError(res.error)
      return
    }
    syncFormFromCustomer()
    profileStatus.value = 'Profil disimpan dan otomatis dipakai sebagai default pada checkout berikutnya.'
    toastSuccess('Profil akun berhasil diperbarui.')
  } finally {
    isSavingProfile.value = false
  }
}

async function handleRevokeAllCustomerSessions() {
  await logoutCustomer({ allDevices: true })
  toastInfo('Seluruh sesi pada semua perangkat telah dicabut. Silakan masuk kembali.')
  await navigateTo('/login')
}
</script>

<template>
  <div class="min-h-screen bg-[#f4f3ef] text-[#0b0b0b]">
    <PortalTopBar />

    <section class="mx-auto max-w-[1280px] px-[5%] py-[clamp(28px,4.5vw,54px)] sm:px-[6%]">
      <div class="flex flex-wrap items-end justify-between gap-4 border-b border-black/[0.09] pb-6">
        <div>
          <NuxtLink
            to="/dashboard/orders"
            class="inline-flex min-h-[36px] items-center gap-1.5 text-[12px] font-bold text-[#525252] no-underline transition-colors hover:text-[#c81e2b]"
          >
            <ArrowLeft class="h-3.5 w-3.5" :stroke-width="2.2" aria-hidden="true" />
            <span>Kembali ke Pesanan Saya</span>
          </NuxtLink>
          <h1 class="mt-2 mb-1.5 text-[clamp(26px,3.6vw,40px)] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0b0b0b]">
            Profil &amp; Keamanan Akun
          </h1>
          <p class="m-0 text-[14px] leading-[1.6] text-[#525252]">
            Kelola identitas pengiklan, nomor WhatsApp koordinasi, kata sandi, dan keamanan sesi perangkat Anda.
          </p>
        </div>

        <div v-if="currentCustomer" class="flex items-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 shadow-sm">
          <span class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0b0b0b] text-[14px] font-black text-white">
            {{ customerInitials }}
          </span>
          <div class="min-w-0">
            <div class="truncate text-[14px] font-extrabold text-[#0b0b0b]">{{ currentCustomer.fullName }}</div>
            <div class="truncate text-[12px] text-[#525252]">Terdaftar {{ formatShortDateTime(currentCustomer.createdAt) }}</div>
          </div>
        </div>
      </div>

      <div v-if="!isAuthHydrated || !currentCustomer" class="portal-card mt-7 p-8 text-[14px] text-[#525252]">
        Memuat data profil akun Anda...
      </div>

      <div v-else class="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-[1.12fr_0.88fr] lg:items-start">
        <section class="portal-card p-6 sm:p-7" aria-labelledby="customer-profile-identity-heading">
          <div class="flex items-center gap-2.5 border-b border-black/[0.08] pb-4">
            <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#f4f3ef] text-[#c81e2b]">
              <UserCircle2 class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
            </span>
            <div>
              <h2 id="customer-profile-identity-heading" class="m-0 text-[18px] font-extrabold tracking-[-0.02em]">
                Identitas &amp; Kontak Pengiklan
              </h2>
              <p class="m-0 text-[12px] text-[#525252]">
                Dipakai otomatis saat checkout pesanan dan koordinasi jadwal WITA.
              </p>
            </div>
          </div>

          <form class="mt-5 space-y-4" novalidate @submit.prevent="handleSaveProfile">
            <div>
              <label for="cust-profile-email" class="mb-1.5 flex items-center justify-between text-[12px] font-bold text-[#262626]">
                <span>Alamat Email Akun</span>
                <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-[#525252]">
                  <Lock class="h-3 w-3" :stroke-width="2" aria-hidden="true" />
                  Terkunci
                </span>
              </label>
              <input id="cust-profile-email" type="email" :value="currentCustomer.email" aria-describedby="cust-profile-email-hint" disabled readonly class="portal-input !bg-[#f4f3ef]" />
              <p id="cust-profile-email-hint" class="mt-1 mb-0 text-[12px] text-[#525252]">Email dikunci untuk menjaga riwayat invoice dan autentikasi akun.</p>
            </div>

            <div>
              <label for="cust-profile-fullname" class="mb-1.5 block text-[12px] font-bold text-[#262626]">Nama Lengkap PIC *</label>
              <input id="cust-profile-fullname" v-model="profileForm.fullName" type="text" autocomplete="name" maxlength="120" required class="portal-input" placeholder="Contoh: Raka Pratama" />
            </div>

            <div>
              <label for="cust-profile-brand" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                <Building2 class="h-3.5 w-3.5 text-[#525252]" :stroke-width="2" aria-hidden="true" />
                <span>Nama Brand / Usaha / Instansi *</span>
              </label>
              <input id="cust-profile-brand" v-model="profileForm.brandName" type="text" autocomplete="organization" maxlength="120" required class="portal-input" placeholder="Contoh: Kopi Mahakam Samarinda" />
            </div>

            <div>
              <label for="cust-profile-wa" class="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-[#262626]">
                <Phone class="h-3.5 w-3.5 text-[#525252]" :stroke-width="2" aria-hidden="true" />
                <span>Nomor WhatsApp Aktif (Indonesia) *</span>
              </label>
              <input id="cust-profile-wa" v-model="profileForm.whatsappNumber" type="tel" autocomplete="tel" maxlength="24" required class="portal-input" placeholder="Contoh: 081234567890" />
              <p class="mt-1 mb-0 text-[12px] text-[#525252]">Dipakai untuk koordinasi jadwal kunjungan/tayang dan pengingat invoice.</p>
            </div>

            <div
              v-if="profileStatus"
              role="status"
              aria-live="polite"
              class="flex items-start gap-2 rounded-xl border border-emerald-700/25 border-l-4 border-l-[#047857] bg-[#ecfdf5] px-4 py-3 text-[13px] font-semibold text-[#064e3b]"
            >
              <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2.1" aria-hidden="true" />
              <span>{{ profileStatus }}</span>
            </div>
            <p
              v-if="profileError"
              role="alert"
              aria-live="polite"
              class="m-0 rounded-xl border border-[#c81e2b]/30 border-l-4 border-l-[#c81e2b] bg-[#fef2f2] px-4 py-3 text-[13px] font-semibold text-[#8f141e]"
            >
              {{ profileError }}
            </p>

            <div class="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                :disabled="isSavingProfile || !isProfileDirty"
                class="inline-flex min-h-[46px] cursor-pointer items-center gap-2 rounded-full bg-[#0b0b0b] px-6 py-2.5 text-[13px] font-extrabold text-white transition-colors hover:bg-[#c81e2b] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Save class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
                <span>{{ isSavingProfile ? 'Menyimpan...' : 'Simpan Perubahan Profil' }}</span>
              </button>
              <button
                v-if="isProfileDirty"
                type="button"
                class="inline-flex min-h-[46px] cursor-pointer items-center gap-1.5 rounded-full border border-black/20 bg-white px-4 py-2 text-[12px] font-bold text-[#262626] transition-colors hover:border-[#0b0b0b]"
                @click="syncFormFromCustomer"
              >
                <RotateCcw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
                <span>Batalkan</span>
              </button>
            </div>
          </form>
        </section>

        <AccountSecurityPanel
          variant="customer"
          :on-change-password="changeCustomerPassword"
          :on-revoke-all-sessions="handleRevokeAllCustomerSessions"
        />
      </div>
    </section>
  </div>
</template>
