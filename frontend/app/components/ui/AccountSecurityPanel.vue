<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { BellRing, CheckCircle2, Eye, EyeOff, KeyRound, LogOut, ShieldCheck } from '@lucide/vue'
import { useAppToast } from '~/composables/useAppToast'
import { useWebPush } from '~/composables/useWebPush'

const props = defineProps<{
  variant: 'customer' | 'admin'
  onChangePassword: (payload: {
    currentPassword: string
    newPassword: string
  }) => Promise<{ ok: true } | { ok: false; error: string }>
  onRevokeAllSessions: () => Promise<void>
}>()

const { toastSuccess, toastError, toastInfo } = useAppToast()
const { syncWebPushSubscription } = useWebPush()

const isAdmin = computed(() => props.variant === 'admin')
const idPrefix = computed(() => (isAdmin.value ? 'adm' : 'cust'))

const form = reactive({ currentPassword: '', newPassword: '', confirmPassword: '' })
const reveal = reactive({ current: false, next: false, confirm: false })
const isSaving = ref(false)
const isSyncingPush = ref(false)
const isRevoking = ref(false)
const confirmRevoke = ref(false)
const statusMsg = ref('')
const errorMsg = ref('')
const pushPermission = ref<'default' | 'granted' | 'denied' | 'unsupported'>('default')

const passwordStrength = computed(() => {
  const pwd = form.newPassword
  if (!pwd) return null
  const bytes = new TextEncoder().encode(pwd).length
  if (bytes > 72) {
    return { label: 'Melebihi batas 72 byte UTF-8', tone: isAdmin.value ? 'text-[var(--adm-accent-text)]' : 'text-[#8f141e]' }
  }
  if (pwd.length < 8) {
    return { label: 'Terlalu pendek (minimal 8 karakter)', tone: isAdmin.value ? 'text-[var(--adm-accent-text)]' : 'text-[#b81d28]' }
  }
  const hasMixed = /[A-Z]/.test(pwd) && /[a-z]/.test(pwd) && /[0-9]/.test(pwd)
  if (pwd.length >= 12 && hasMixed) {
    return { label: 'Kuat', tone: isAdmin.value ? 'text-[var(--adm-success-text)]' : 'text-[#047857]' }
  }
  return { label: 'Memenuhi syarat minimum', tone: isAdmin.value ? 'text-[var(--adm-text-muted)]' : 'text-[#525252]' }
})

const cardClass = computed(() => (isAdmin.value ? 'admin-card admin-bento-enter rounded-2xl p-6' : 'portal-card p-6 sm:p-7'))
const inputClass = computed(() =>
  isAdmin.value
    ? 'min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] pr-11 pl-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]'
    : 'portal-input !pr-11',
)
const labelClass = computed(() =>
  isAdmin.value
    ? 'mb-1.5 block text-[11px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase'
    : 'mb-1.5 block text-[12px] font-bold text-[#262626]',
)

function refreshPushPermission() {
  if (!import.meta.client) return
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    pushPermission.value = 'unsupported'
    return
  }
  pushPermission.value = Notification.permission
}

onMounted(refreshPushPermission)

watch(
  () => [form.currentPassword, form.newPassword, form.confirmPassword],
  () => {
    if (errorMsg.value) errorMsg.value = ''
  },
)

async function handleSubmitPassword() {
  if (isSaving.value) return
  statusMsg.value = ''
  errorMsg.value = ''
  if (form.newPassword !== form.confirmPassword) {
    errorMsg.value = 'Konfirmasi kata sandi baru tidak cocok.'
    toastError(errorMsg.value)
    return
  }
  isSaving.value = true
  try {
    const res = await props.onChangePassword({
      currentPassword: form.currentPassword,
      newPassword: form.newPassword,
    })
    if (!res.ok) {
      errorMsg.value = res.error
      toastError(res.error)
      return
    }
    form.currentPassword = ''
    form.newPassword = ''
    form.confirmPassword = ''
    if (pushPermission.value === 'granted') {
      void syncWebPushSubscription()
    }
    statusMsg.value = 'Kata sandi diperbarui. Seluruh sesi aktif di perangkat lain telah dicabut otomatis.'
    toastSuccess('Kata sandi berhasil diperbarui.')
  } finally {
    isSaving.value = false
  }
}

async function handleEnablePush() {
  if (!import.meta.client || isSyncingPush.value) return
  isSyncingPush.value = true
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      await Notification.requestPermission()
    }
    refreshPushPermission()
    const res = await syncWebPushSubscription()
    if (res.ok) toastSuccess(res.message)
    else toastInfo(res.message)
  } finally {
    isSyncingPush.value = false
  }
}

async function handleConfirmRevoke() {
  if (isRevoking.value) return
  isRevoking.value = true
  try {
    await props.onRevokeAllSessions()
  } finally {
    isRevoking.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Ganti Kata Sandi -->
    <section :class="cardClass" :aria-labelledby="`${idPrefix}-password-heading`">
      <div
        class="flex items-center gap-2.5 border-b pb-4"
        :class="isAdmin ? 'border-[var(--adm-border)]' : 'border-black/[0.08]'"
      >
        <span
          class="inline-flex h-9 w-9 items-center justify-center rounded-xl"
          :class="isAdmin ? 'bg-[var(--adm-surface-muted)] text-[var(--adm-accent-text)]' : 'bg-[#f4f3ef] text-[#c81e2b]'"
        >
          <KeyRound class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
        </span>
        <div>
          <h2
            :id="`${idPrefix}-password-heading`"
            class="m-0 font-extrabold tracking-[-0.02em]"
            :class="isAdmin ? 'text-[16px] text-[var(--adm-text)]' : 'text-[18px] text-[#0b0b0b]'"
          >
            {{ isAdmin ? 'Ganti Kata Sandi Admin' : 'Ganti Kata Sandi' }}
          </h2>
          <p class="m-0 text-[12px]" :class="isAdmin ? 'text-[var(--adm-text-muted)]' : 'text-[#525252]'">
            Otomatis mencabut seluruh sesi login aktif di perangkat lain.
          </p>
        </div>
      </div>

      <form class="mt-5 space-y-4" novalidate @submit.prevent="handleSubmitPassword">
        <div>
          <label :for="`${idPrefix}-current-pwd`" :class="labelClass">Kata Sandi Saat Ini *</label>
          <div class="relative">
            <input
              :id="`${idPrefix}-current-pwd`"
              v-model="form.currentPassword"
              :type="reveal.current ? 'text' : 'password'"
              autocomplete="current-password"
              required
              :class="inputClass"
              placeholder="Masukkan kata sandi saat ini"
            />
            <button
              type="button"
              :aria-label="reveal.current ? 'Sembunyikan kata sandi saat ini' : 'Tampilkan kata sandi saat ini'"
              :aria-pressed="reveal.current"
              class="absolute top-1/2 right-1 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg"
              :class="isAdmin ? 'text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]' : 'text-[#525252] hover:bg-[#f4f3ef] hover:text-[#0b0b0b]'"
              @click="reveal.current = !reveal.current"
            >
              <EyeOff v-if="reveal.current" class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <Eye v-else class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div>
          <label :for="`${idPrefix}-new-pwd`" :class="labelClass">Kata Sandi Baru (Min. 8 Karakter) *</label>
          <div class="relative">
            <input
              :id="`${idPrefix}-new-pwd`"
              v-model="form.newPassword"
              :type="reveal.next ? 'text' : 'password'"
              autocomplete="new-password"
              :aria-describedby="passwordStrength ? `${idPrefix}-pwd-strength` : undefined"
              required
              :class="inputClass"
              placeholder="Minimal 8 karakter, maks. 72 byte"
            />
            <button
              type="button"
              :aria-label="reveal.next ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'"
              :aria-pressed="reveal.next"
              class="absolute top-1/2 right-1 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg"
              :class="isAdmin ? 'text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]' : 'text-[#525252] hover:bg-[#f4f3ef] hover:text-[#0b0b0b]'"
              @click="reveal.next = !reveal.next"
            >
              <EyeOff v-if="reveal.next" class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <Eye v-else class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
          <p v-if="passwordStrength" :id="`${idPrefix}-pwd-strength`" aria-live="polite" class="mt-1 mb-0 text-[12px] font-semibold" :class="passwordStrength.tone">
            Status sandi: {{ passwordStrength.label }}
          </p>
        </div>

        <div>
          <label :for="`${idPrefix}-confirm-pwd`" :class="labelClass">Konfirmasi Kata Sandi Baru *</label>
          <div class="relative">
            <input
              :id="`${idPrefix}-confirm-pwd`"
              v-model="form.confirmPassword"
              :type="reveal.confirm ? 'text' : 'password'"
              autocomplete="new-password"
              required
              :class="inputClass"
              placeholder="Ulangi kata sandi baru"
            />
            <button
              type="button"
              :aria-label="reveal.confirm ? 'Sembunyikan konfirmasi sandi' : 'Tampilkan konfirmasi sandi'"
              :aria-pressed="reveal.confirm"
              class="absolute top-1/2 right-1 inline-flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg"
              :class="isAdmin ? 'text-[var(--adm-text-muted)] hover:text-[var(--adm-text)]' : 'text-[#525252] hover:bg-[#f4f3ef] hover:text-[#0b0b0b]'"
              @click="reveal.confirm = !reveal.confirm"
            >
              <EyeOff v-if="reveal.confirm" class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <Eye v-else class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          v-if="statusMsg"
          role="status"
          aria-live="polite"
          class="flex items-start gap-2 rounded-xl border border-l-4 px-3.5 py-2.5 text-[12px] font-semibold"
          :class="isAdmin ? 'adm-badge-emerald border-l-emerald-700' : 'border-emerald-700/25 border-l-[#047857] bg-[#ecfdf5] text-[#064e3b]'"
        >
          <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" :stroke-width="2" aria-hidden="true" />
          <span>{{ statusMsg }}</span>
        </div>
        <p
          v-if="errorMsg"
          role="alert"
          aria-live="polite"
          class="m-0 rounded-xl border border-l-4 px-3.5 py-2.5 text-[12px] font-semibold"
          :class="isAdmin ? 'adm-badge-crimson border-l-[#c81e2b]' : 'border-[#c81e2b]/30 border-l-[#c81e2b] bg-[#fef2f2] text-[#8f141e]'"
        >
          {{ errorMsg }}
        </p>

        <button
          type="submit"
          :disabled="isSaving || !form.currentPassword || !form.newPassword || !form.confirmPassword"
          class="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ShieldCheck class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          <span>{{ isSaving ? 'Memperbarui Sandi...' : isAdmin ? 'Perbarui Kata Sandi Admin' : 'Perbarui Kata Sandi' }}</span>
        </button>
      </form>
    </section>

    <!-- Kontrol Sesi & Web Push -->
    <section :class="cardClass" :aria-labelledby="`${idPrefix}-session-heading`">
      <h2
        :id="`${idPrefix}-session-heading`"
        class="m-0 text-[15px] font-extrabold tracking-[-0.02em]"
        :class="isAdmin ? 'text-[var(--adm-text)]' : 'text-[#0b0b0b]'"
      >
        {{ isAdmin ? 'Sesi & Notifikasi Operasional' : 'Keamanan Sesi & Notifikasi Perangkat' }}
      </h2>
      <div class="mt-3.5 space-y-3">
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5"
          :class="isAdmin ? 'admin-card-muted' : 'portal-card-muted'"
        >
          <div class="min-w-0">
            <div
              class="flex flex-wrap items-center gap-1.5 text-[12px] font-bold"
              :class="isAdmin ? 'text-[var(--adm-text)]' : 'text-[#0b0b0b]'"
            >
              <BellRing class="h-4 w-4" :class="isAdmin ? 'text-[var(--adm-accent-text)]' : 'text-[#c81e2b]'" :stroke-width="2" aria-hidden="true" />
              <span>{{ isAdmin ? 'Web Push Alert Admin' : 'Notifikasi Web Push Browser' }}</span>
              <span
                v-if="pushPermission === 'granted'"
                class="rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase"
                :class="isAdmin ? 'adm-badge-emerald' : 'border-emerald-700/25 bg-[#ecfdf5] text-[#064e3b]'"
              >
                Aktif
              </span>
            </div>
            <p class="mt-0.5 mb-0 text-[11px]" :class="isAdmin ? 'text-[var(--adm-text-muted)]' : 'text-[#525252]'">
              {{
                pushPermission === 'denied'
                  ? 'Izin notifikasi diblokir di pengaturan browser Anda.'
                  : pushPermission === 'unsupported'
                    ? 'Browser ini belum mendukung Web Push latar belakang.'
                    : pushPermission === 'granted'
                      ? isAdmin
                        ? 'Aktif di browser ini untuk alert chat, jatuh tempo Hari-H/Overdue, & pelunasan Snap.'
                        : 'Aktif di browser ini untuk balasan Admin & pengingat jatuh tempo tagihan.'
                      : isAdmin
                        ? 'Aktifkan alert chat pelanggan, Invoice jatuh tempo Hari-H/Overdue, & pelunasan Snap.'
                        : 'Aktifkan agar balasan Admin & pengingat jatuh tempo langsung masuk.'
              }}
            </p>
          </div>
          <button
            v-if="pushPermission !== 'unsupported' && pushPermission !== 'denied'"
            type="button"
            :disabled="isSyncingPush"
            class="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center rounded-full border px-3.5 text-[11px] font-bold transition-colors disabled:opacity-50"
            :class="
              isAdmin
                ? 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)] hover:border-[#ed3541]'
                : 'border-black/20 bg-white text-[#0b0b0b] hover:bg-[#0b0b0b] hover:text-white'
            "
            @click="handleEnablePush"
          >
            <span>{{ isSyncingPush ? 'Sinkronisasi...' : pushPermission === 'granted' ? 'Sinkronkan Ulang' : 'Aktifkan Push' }}</span>
          </button>
        </div>

        <div
          class="rounded-xl border p-3.5"
          :class="isAdmin ? 'border-[#c81e2b]/35 bg-[var(--adm-accent-soft)]' : 'border-[#c81e2b]/25 bg-[#fef2f2]/60'"
        >
          <div class="text-[12px] font-bold" :class="isAdmin ? 'text-[var(--adm-text)]' : 'text-[#0b0b0b]'">
            {{ isAdmin ? 'Cabut Semua Sesi Admin' : 'Keluar dari Semua Perangkat' }}
          </div>
          <p class="mt-0.5 mb-2.5 text-[11px]" :class="isAdmin ? 'text-[var(--adm-text-muted)]' : 'text-[#525252]'">
            Menaikkan token versi akun sehingga seluruh sesi login di browser atau perangkat lain langsung terputus.
          </p>
          <button
            v-if="!confirmRevoke"
            type="button"
            class="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[11px] font-bold transition-colors hover:bg-[#c81e2b] hover:text-white"
            :class="isAdmin ? 'border-[#c81e2b]/45 bg-[var(--adm-surface)] text-[var(--adm-accent-text)]' : 'border-[#c81e2b]/40 bg-white text-[#8f141e]'"
            @click="confirmRevoke = true"
          >
            <LogOut class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
            <span>{{ isAdmin ? 'Cabut Semua Sesi' : 'Keluar Semua Perangkat' }}</span>
          </button>
          <div v-else class="flex flex-wrap gap-2">
            <button
              type="button"
              :disabled="isRevoking"
              class="inline-flex min-h-[40px] cursor-pointer items-center rounded-full border-0 bg-[#c81e2b] px-4 text-[11px] font-extrabold text-white hover:bg-[#ed3541] disabled:opacity-60"
              @click="handleConfirmRevoke"
            >
              <span>{{ isRevoking ? 'Memproses...' : 'Ya, Cabut Semua Sesi' }}</span>
            </button>
            <button
              type="button"
              class="inline-flex min-h-[40px] cursor-pointer items-center rounded-full border px-3.5 text-[11px] font-bold"
              :class="isAdmin ? 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)]' : 'border-black/20 bg-white text-[#262626]'"
              @click="confirmRevoke = false"
            >
              Batal
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

