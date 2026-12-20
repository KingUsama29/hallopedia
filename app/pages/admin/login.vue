<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  ArrowRight,
  FileCheck2,
  Lock,
  Mail,
  MessageSquareMore,
  ShieldCheck,
  TrendingUp,
  Zap,
} from '@lucide/vue'
import { useAdminAuth } from '~/composables/useAdminAuth'

definePageMeta({
  layout: false,
})

useSeoMeta({
  title: 'Masuk Admin Operasional · Hallopedia',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const { isAuthenticatedAdmin, hydrateAdminAuth, loginAdmin, loginPreviewAdmin } = useAdminAuth()

const email = ref('')
const secretInput = ref('')
const errorMessage = ref('')

const redirectTarget = computed(() => {
  const raw = route.query.redirect
  if (typeof raw === 'string' && raw.startsWith('/admin') && !raw.startsWith('/admin/login')) {
    return raw
  }
  return '/admin'
})

onMounted(async () => {
  hydrateAdminAuth()
  if (isAuthenticatedAdmin.value) {
    await navigateTo(redirectTarget.value)
  }
})

async function handleSubmit() {
  errorMessage.value = ''
  const res = loginAdmin({
    email: email.value,
    secretInput: secretInput.value,
  })
  if (!res.ok) {
    errorMessage.value = res.error
    return
  }
  await navigateTo(redirectTarget.value)
}

async function handlePreviewAdminLogin() {
  errorMessage.value = ''
  loginPreviewAdmin()
  await navigateTo(redirectTarget.value)
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-[#f4f3ef] text-[#0b0b0b]">
    <header class="border-b border-black/10 bg-white/90 px-[6%] py-4 backdrop-blur-md max-[700px]:px-[5%]">
      <div class="mx-auto flex max-w-[1160px] items-center justify-between gap-4">
        <NuxtLink
          to="/"
          class="text-[22px] font-black tracking-[-1.4px] text-[#0b0b0b] no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ed3541]"
          aria-label="Hallopedia, kembali ke beranda"
        >
          HALLOPEDIA<span class="text-[#ed3541]">.</span>
        </NuxtLink>
        <div class="inline-flex items-center gap-2 rounded-full border border-black/10 bg-[#f4f3ef] px-3.5 py-1.5 text-[10px] font-bold tracking-[1.4px] text-[#0b0b0b] uppercase">
          <ShieldCheck class="h-3.5 w-3.5 text-[#c81e2b]" :stroke-width="2" aria-hidden="true" />
          <span>AKSES INTERNAL ADMIN</span>
        </div>
      </div>
    </header>

    <main id="main-content" class="flex flex-1 items-center justify-center px-[6%] py-10 sm:py-14 max-[700px]:px-[5%]">
      <div class="admin-bento-enter grid w-full max-w-[1040px] grid-cols-1 overflow-hidden rounded-2xl border border-black/10 bg-white shadow-[0_8px_30px_rgba(11,11,11,0.06)] lg:grid-cols-[1.08fr_0.92fr]">
        <section class="p-7 sm:p-10 lg:p-12" aria-labelledby="admin-login-title">
          <div class="flex items-center gap-2 text-[10px] font-bold tracking-[1.8px] text-[#525252] uppercase">
            <span class="h-[7px] w-[7px] rounded-full bg-[#ed3541]" aria-hidden="true"></span>
            PORTAL OPERASIONAL PT HALLOPEDIA
          </div>

          <h1 id="admin-login-title" class="mt-3.5 mb-2 text-[clamp(28px,3.6vw,40px)] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#0b0b0b]">
            Masuk Ruang Kendali <span class="text-[#c81e2b]">Admin.</span>
          </h1>
          <p class="mt-0 mb-7 text-[13px] leading-[1.6] text-[#525252]">
            Kelola antrean pesanan iklan, verifikasi Invoice instansi, penjadwalan WITA, serta Live Chat pelanggan dalam satu dasbor terpadu.
          </p>

          <p
            v-if="errorMessage"
            role="alert"
            aria-live="polite"
            class="mb-5 rounded-xl border-l-4 border-[#c81e2b] bg-red-50 px-4 py-3 text-[12px] font-semibold text-[#8f141e]"
          >
            {{ errorMessage }}
          </p>

          <form class="space-y-4" @submit.prevent="handleSubmit">
            <div>
              <label for="admin-email" class="mb-1.5 block text-[10px] font-bold tracking-[1.4px] text-[#525252] uppercase">
                EMAIL RESMI ADMIN *
              </label>
              <div class="relative">
                <Mail
                  class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#525252]"
                  :stroke-width="1.8"
                  aria-hidden="true"
                />
                <input
                  id="admin-email"
                  v-model="email"
                  type="email"
                  required
                  autocomplete="username"
                  placeholder="admin@hallopedia.id"
                  class="min-h-[48px] w-full rounded-xl border border-black/15 bg-[#f4f3ef] pr-3.5 pl-10 text-[13px] text-[#0b0b0b] placeholder-[#737373] transition-colors focus:border-[#ed3541] focus:bg-white focus:outline-none max-[700px]:text-[16px]"
                />
              </div>
            </div>

            <div>
              <label for="admin-password" class="mb-1.5 block text-[10px] font-bold tracking-[1.4px] text-[#525252] uppercase">
                KATA SANDI *
              </label>
              <div class="relative">
                <Lock
                  class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#525252]"
                  :stroke-width="1.8"
                  aria-hidden="true"
                />
                <input
                  id="admin-password"
                  v-model="secretInput"
                  type="password"
                  required
                  minlength="6"
                  autocomplete="current-password"
                  placeholder="Minimal 6 karakter"
                  class="min-h-[48px] w-full rounded-xl border border-black/15 bg-[#f4f3ef] pr-3.5 pl-10 text-[13px] text-[#0b0b0b] placeholder-[#737373] transition-colors focus:border-[#ed3541] focus:bg-white focus:outline-none max-[700px]:text-[16px]"
                />
              </div>
            </div>

            <button
              type="submit"
              class="group flex min-h-[48px] w-full cursor-pointer items-center justify-between rounded-xl bg-[#c81e2b] px-5 py-3 text-[11px] font-extrabold tracking-[1.4px] text-white uppercase transition-colors hover:bg-[#ed3541] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b0b0b]"
            >
              <span>MASUK PORTAL ADMIN</span>
              <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-1" :stroke-width="2" aria-hidden="true" />
            </button>
          </form>

          <div class="mt-6 border-t border-black/10 pt-5">
            <div class="mb-2 text-[10px] font-bold tracking-[1.4px] text-[#525252] uppercase">
              AKSES CEPAT PRATINJAU LOKAL
            </div>
            <button
              type="button"
              class="group flex min-h-[46px] w-full cursor-pointer items-center justify-between rounded-xl border border-black/15 bg-[#f4f3ef] px-4 py-2.5 text-[11px] font-bold text-[#0b0b0b] transition-colors hover:border-[#0b0b0b] hover:bg-[#0b0b0b] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ed3541]"
              @click="handlePreviewAdminLogin"
            >
              <span class="inline-flex items-center gap-2">
                <Zap class="h-4 w-4 text-[#c81e2b] transition-colors group-hover:text-[#ff6b74]" :stroke-width="2" aria-hidden="true" />
                <span>Masuk Admin Uji (admin@hallopedia.id)</span>
              </span>
              <ArrowRight class="h-4 w-4 transition-transform group-hover:translate-x-1" :stroke-width="2" aria-hidden="true" />
            </button>
          </div>
        </section>

        <aside class="flex flex-col justify-between bg-[#0b0b0b] p-7 text-white sm:p-10 lg:border-l lg:border-white/10">
          <div>
            <div class="flex items-center justify-between gap-2 border-b border-white/10 pb-4 text-[10px] font-bold tracking-[1.5px] text-[#a6a6b0] uppercase">
              <span>CAKUPAN OPERASIONAL</span>
              <span class="rounded-full bg-white/10 px-2.5 py-0.5 text-white tabular-nums">15 AKUN · WITA</span>
            </div>

            <ul class="mt-6 mb-0 list-none space-y-5 p-0">
              <li class="flex items-start gap-3.5">
                <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#161619] text-[#ff6b74]">
                  <TrendingUp class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
                </span>
                <div>
                  <div class="text-[12px] font-bold text-white">Analitik Tren &amp; Kolektibilitas</div>
                  <p class="mt-1 mb-0 text-[12px] leading-[1.55] text-[#b8b8c2]">
                    Pantau omzet terkonfirmasi, rasio pelunasan, dan tren pendapatan per periode WITA secara interaktif.
                  </p>
                </div>
              </li>

              <li class="flex items-start gap-3.5">
                <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#161619] text-[#ff6b74]">
                  <FileCheck2 class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
                </span>
                <div>
                  <div class="text-[12px] font-bold text-white">Verifikasi Invoice &amp; Papan Pipeline</div>
                  <p class="mt-1 mb-0 text-[12px] leading-[1.55] text-[#b8b8c2]">
                    ACC atau tolak Invoice B2B, tinjau brief &amp; lokasi Visit, lalu kelola antrean dalam tampilan Daftar maupun Papan.
                  </p>
                </div>
              </li>

              <li class="flex items-start gap-3.5">
                <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#161619] text-[#ff6b74]">
                  <MessageSquareMore class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
                </span>
                <div>
                  <div class="text-[12px] font-bold text-white">Inbox Dual-Saluran Pelanggan</div>
                  <p class="mt-1 mb-0 text-[12px] leading-[1.55] text-[#b8b8c2]">
                    Tangani Live Chat pesanan pasca-transaksi sekaligus pertanyaan calon klien dari widget Katalog.
                  </p>
                </div>
              </li>
            </ul>
          </div>

          <div class="mt-8 flex items-start gap-2.5 border-t border-white/10 pt-4 text-[11px] leading-[1.55] text-[#a6a6b0]">
            <Lock class="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ff6b74]" :stroke-width="1.9" aria-hidden="true" />
            <p class="m-0">
              Rute internal khusus tim PT Hallopedia. Tidak ditautkan dari navigasi publik maupun halaman login pelanggan.
            </p>
          </div>
        </aside>
      </div>
    </main>
  </div>
</template>
