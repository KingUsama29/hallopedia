<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ArrowLeft, Building2, CheckCircle2, Lock, Phone, RotateCcw, Save, UserCog } from '@lucide/vue'
import AccountSecurityPanel from '~/components/ui/AccountSecurityPanel.vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { useAppToast } from '~/composables/useAppToast'
import { formatShortDateTime } from '~/data/orders'

definePageMeta({ layout: 'admin' })

const { currentAdmin, updateAdminProfile, changeAdminPassword, logoutAdmin } = useAdminAuth()
const { toastSuccess, toastError, toastInfo } = useAppToast()

const profileForm = reactive({ fullName: '', brandName: '', whatsappNumber: '' })
const isSavingProfile = ref(false)
const profileStatus = ref('')
const profileError = ref('')

function syncFormFromAdmin() {
  if (!currentAdmin.value) return
  profileForm.fullName = currentAdmin.value.fullName
  profileForm.brandName = currentAdmin.value.brandName
  profileForm.whatsappNumber = currentAdmin.value.whatsappNumber
}

const adminInitials = computed(() => {
  const name = currentAdmin.value?.fullName ?? 'Admin'
  return name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'AD'
})

const isProfileDirty = computed(() => {
  if (!currentAdmin.value) return false
  return (
    profileForm.fullName.trim() !== currentAdmin.value.fullName ||
    profileForm.brandName.trim() !== currentAdmin.value.brandName ||
    profileForm.whatsappNumber.trim() !== currentAdmin.value.whatsappNumber
  )
})

watch(() => currentAdmin.value, syncFormFromAdmin, { immediate: true })
onMounted(syncFormFromAdmin)

async function handleSaveProfile() {
  if (isSavingProfile.value) return
  profileStatus.value = ''
  profileError.value = ''
  isSavingProfile.value = true
  try {
    const res = await updateAdminProfile({
      fullName: profileForm.fullName,
      brandName: profileForm.brandName,
      whatsappNumber: profileForm.whatsappNumber,
    })
    if (!res.ok) {
      profileError.value = res.error
      toastError(res.error)
      return
    }
    syncFormFromAdmin()
    profileStatus.value = 'Profil Admin diperbarui. Nama tampil langsung tersinkron di Live Chat & header.'
    toastSuccess('Profil Admin berhasil diperbarui.')
  } finally {
    isSavingProfile.value = false
  }
}

async function handleRevokeAllAdminSessions() {
  await logoutAdmin({ allDevices: true })
  toastInfo('Seluruh sesi Admin telah dicabut. Silakan masuk kembali.')
  await navigateTo('/admin/login')
}
</script>

<template>
  <div class="space-y-6">
    <header class="admin-bento-enter flex flex-wrap items-end justify-between gap-4 border-b border-[var(--adm-border)] pb-5">
      <div>
        <NuxtLink
          to="/admin"
          class="inline-flex min-h-[34px] items-center gap-1.5 text-[12px] font-bold text-[var(--adm-text-muted)] no-underline transition-colors hover:text-[var(--adm-accent-text)]"
        >
          <ArrowLeft class="h-3.5 w-3.5" :stroke-width="2.2" aria-hidden="true" />
          <span>Kembali ke Ringkasan Operasional</span>
        </NuxtLink>
        <h1 class="mt-2 mb-1 text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-0.03em] text-[var(--adm-text)]">
          Profil &amp; Keamanan Admin
        </h1>
        <p class="m-0 text-[13px] text-[var(--adm-text-muted)]">
          Perbarui nama tampil operasional di Live Chat pelanggan, nomor koordinasi, kata sandi, dan kontrol sesi Admin.
        </p>
      </div>

      <div v-if="currentAdmin" class="admin-card flex items-center gap-3 rounded-2xl px-4 py-3">
        <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] text-[13px] font-black text-[var(--adm-code-text)]">
          {{ adminInitials }}
        </span>
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="truncate text-[13px] font-extrabold text-[var(--adm-text)]">{{ currentAdmin.fullName }}</span>
            <span class="adm-badge-crimson rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase">ADMIN</span>
          </div>
          <div class="truncate text-[11px] text-[var(--adm-text-muted)]">Aktif sejak {{ formatShortDateTime(currentAdmin.createdAt) }}</div>
        </div>
      </div>
    </header>

    <div v-if="currentAdmin" class="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
      <section class="admin-card admin-bento-enter rounded-2xl p-6" aria-labelledby="admin-profile-identity-heading">
        <div class="flex items-center gap-2.5 border-b border-[var(--adm-border)] pb-4">
          <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--adm-surface-muted)] text-[var(--adm-accent-text)]">
            <UserCog class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
          </span>
          <div>
            <h2 id="admin-profile-identity-heading" class="m-0 text-[16px] font-extrabold text-[var(--adm-text)]">
              Identitas Staf Operasional
            </h2>
            <p class="m-0 text-[12px] text-[var(--adm-text-muted)]">
              Nama tampil ini terlihat oleh pelanggan saat Anda membalas Live Chat &amp; mengirim pengingat Invoice.
            </p>
          </div>
        </div>

        <form class="mt-5 space-y-4" novalidate @submit.prevent="handleSaveProfile">
          <div>
            <label for="adm-profile-email" class="mb-1.5 flex items-center justify-between text-[11px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase">
              <span>Email Resmi Admin</span>
              <span class="inline-flex items-center gap-1"><Lock class="h-3 w-3" :stroke-width="2" aria-hidden="true" />Terkunci</span>
            </label>
            <input
              id="adm-profile-email"
              type="email"
              :value="currentAdmin.email"
              disabled
              readonly
              class="min-h-[44px] w-full cursor-not-allowed rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text-muted)] opacity-80"
            />
          </div>

          <div>
            <label for="adm-profile-fullname" class="mb-1.5 block text-[11px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase">
              Nama Tampil Admin *
            </label>
            <input
              id="adm-profile-fullname"
              v-model="profileForm.fullName"
              type="text"
              autocomplete="name"
              maxlength="120"
              required
              class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              placeholder="Contoh: Admin Hallopedia"
            />
          </div>

          <div>
            <label for="adm-profile-org" class="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase">
              <Building2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>Unit / Organisasi *</span>
            </label>
            <input
              id="adm-profile-org"
              v-model="profileForm.brandName"
              type="text"
              autocomplete="organization"
              maxlength="120"
              required
              class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              placeholder="PT Hallopedia"
            />
          </div>

          <div>
            <label for="adm-profile-wa" class="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase">
              <Phone class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>Nomor WhatsApp Operasional *</span>
            </label>
            <input
              id="adm-profile-wa"
              v-model="profileForm.whatsappNumber"
              type="tel"
              autocomplete="tel"
              maxlength="24"
              required
              class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              placeholder="081234567890"
            />
          </div>

          <div v-if="profileStatus" role="status" aria-live="polite" class="adm-badge-emerald flex items-start gap-2 rounded-xl border border-l-4 border-l-emerald-700 px-3.5 py-2.5 text-[12px] font-semibold">
            <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
            <span>{{ profileStatus }}</span>
          </div>
          <p v-if="profileError" role="alert" aria-live="polite" class="adm-badge-crimson m-0 rounded-xl border border-l-4 border-l-[#c81e2b] px-3.5 py-2.5 text-[12px] font-semibold">
            {{ profileError }}
          </p>

          <div class="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              :disabled="isSavingProfile || !isProfileDirty"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-extrabold text-[var(--adm-pill-active-text)] transition-colors hover:bg-[#c81e2b] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Save class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <span>{{ isSavingProfile ? 'Menyimpan...' : 'Simpan Profil Admin' }}</span>
            </button>
            <button
              v-if="isProfileDirty"
              type="button"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)]"
              @click="syncFormFromAdmin"
            >
              <RotateCcw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </form>
      </section>

      <AccountSecurityPanel
        variant="admin"
        :on-change-password="changeAdminPassword"
        :on-revoke-all-sessions="handleRevokeAllAdminSessions"
      />
    </div>
  </div>
</template>
