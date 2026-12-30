<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { CheckCircle2, X } from '@lucide/vue'
import { useAdminPreferences } from '~/composables/useAdminPreferences'
import { useAppToast } from '~/composables/useAppToast'
import { useCatalogData } from '~/composables/useCatalogData'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { ADMIN_REGION_OPTIONS } from '~/data/admin-catalog'
import { formatIdr, type MediaAccount } from '~/data/catalog'

const props = defineProps<{
  isOpen: boolean
  account: MediaAccount | null
  forceSellable?: boolean
}>()

const emit = defineEmits<{
  close: []
  saved: [message: string]
}>()

const { adminTheme } = useAdminPreferences()
const { toastError } = useAppToast()
const { saveManagedAccount } = useCatalogData()

const panelRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)

useModalAccessibility({
  isOpen: computed(() => props.isOpen),
  panelRef,
  initialFocusRef: closeBtnRef,
  onClose: () => emit('close'),
})

const form = reactive({
  name: '',
  handle: '',
  profileUrl: 'https://www.instagram.com/',
  regionCode: 'SAMARINDA',
  monogram: '',
  isActive: true,
  isSellable: true,
  feedReelsPriceStr: '',
  instastoryPriceStr: '',
  brandNote: '',
})
const errorMessage = ref('')
const isSubmitting = ref(false)

watch(
  () => [props.isOpen, props.account?.id, props.forceSellable] as const,
  ([open]) => {
    if (!open) return
    errorMessage.value = ''
    if (props.account) {
      form.name = props.account.name
      form.handle = props.account.handle
      form.profileUrl = props.account.profileUrl
      form.regionCode = props.account.regionCode
      form.monogram = props.account.monogram
      form.isActive = props.account.isActive
      form.isSellable = props.forceSellable ? true : props.account.isSellable
      form.feedReelsPriceStr =
        props.account.pricing.feedReelsPriceIdr !== null
          ? String(props.account.pricing.feedReelsPriceIdr)
          : props.forceSellable
            ? '500000'
            : ''
      form.instastoryPriceStr =
        props.account.pricing.instastoryPriceIdr !== null
          ? String(props.account.pricing.instastoryPriceIdr)
          : props.forceSellable
            ? '250000'
            : ''
      form.brandNote = props.account.brandNote ?? ''
      return
    }
    form.name = ''
    form.handle = '@'
    form.profileUrl = 'https://www.instagram.com/'
    form.regionCode = 'SAMARINDA'
    form.monogram = ''
    form.isActive = true
    form.isSellable = true
    form.feedReelsPriceStr = '250000'
    form.instastoryPriceStr = '150000'
    form.brandNote = ''
  },
  { immediate: true },
)

function parsePriceInput(raw: string | number | null | undefined): number | null {
  const digits = String(raw ?? '').replace(/[^0-9]/g, '')
  if (!digits) return null
  return Number.parseInt(digits, 10)
}

const previewFeed = computed(() => parsePriceInput(form.feedReelsPriceStr))
const previewStory = computed(() => parsePriceInput(form.instastoryPriceStr))

async function handleSubmit() {
  if (isSubmitting.value) return
  errorMessage.value = ''
  isSubmitting.value = true
  try {
    const regionLabel =
      ADMIN_REGION_OPTIONS.find((r) => r.code === form.regionCode)?.label ?? form.regionCode
    const res = await saveManagedAccount(
      {
        name: form.name,
        handle: form.handle,
        profileUrl: form.profileUrl,
        regionCode: form.regionCode,
        regionLabel,
        monogram: form.monogram,
        isActive: form.isActive,
        isSellable: form.isSellable,
        feedReelsPriceIdr: parsePriceInput(form.feedReelsPriceStr),
        instastoryPriceIdr: parsePriceInput(form.instastoryPriceStr),
        brandNote: form.brandNote,
      },
      props.account?.id ?? null,
    )
    if (!res.ok) {
      errorMessage.value = res.error
      toastError(res.error)
      return
    }
    const verb = props.forceSellable
      ? `Akun ${res.account.handle} resmi diaktifkan ke daftar jual katalog Storefront.`
      : props.account
        ? `Perubahan akun ${res.account.handle} disimpan dan tersinkron ke Storefront.`
        : `Akun baru ${res.account.handle} berhasil ditambahkan ke katalog.`
    emit('saved', verb)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      :data-admin-theme="adminTheme"
      class="admin-theme-root fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-account-modal-title"
      @click.self="emit('close')"
    >
      <div
        ref="panelRef"
        data-lenis-prevent
        class="admin-card editorial-scrollbar overscroll-contain max-h-[90vh] w-full max-w-[600px] overflow-y-auto rounded-2xl p-5 sm:p-6"
      >
        <header class="flex items-start justify-between gap-3 border-b border-[var(--adm-border)] pb-4">
          <div>
            <div class="text-[10px] font-bold tracking-[1.4px] text-[var(--adm-accent-text)] uppercase">
              {{ forceSellable ? 'AKTIVASI AKUN HUB KE KATALOG' : account ? 'EDIT AKUN MEDIA' : 'TAMBAH AKUN MEDIA BARU' }}
            </div>
            <h2 id="admin-account-modal-title" class="mt-1 mb-0 text-[19px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
              {{ account ? `${account.name} (${account.handle})` : 'Daftarkan Akun Jaringan Hallopedia' }}
            </h2>
          </div>
          <button
            ref="closeBtnRef"
            type="button"
            aria-label="Tutup editor akun media"
            class="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)]"
            @click="emit('close')"
          >
            <X class="h-4 w-4" :stroke-width="2.1" aria-hidden="true" />
          </button>
        </header>

        <div
          v-if="errorMessage"
          role="alert"
          class="adm-badge-crimson mt-4 rounded-xl border border-l-4 border-l-[#c81e2b] px-3.5 py-2.5 text-[12px] font-semibold"
        >
          {{ errorMessage }}
        </div>

        <form novalidate class="mt-4 space-y-4" @submit.prevent="handleSubmit">
          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label for="acc-name" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Nama Media *
              </label>
              <input
                id="acc-name"
                v-model="form.name"
                type="text"
                placeholder="Contoh: HalloSamarinda"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              />
            </div>

            <div>
              <label for="acc-handle" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Handle Instagram *
              </label>
              <input
                id="acc-handle"
                v-model="form.handle"
                type="text"
                placeholder="@hallopedia.id"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              />
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-[1fr_140px]">
            <div>
              <label for="acc-url" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Tautan Profil Instagram (HTTPS) *
              </label>
              <input
                id="acc-url"
                v-model="form.profileUrl"
                type="url"
                placeholder="https://www.instagram.com/hallopedia.id/"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              />
            </div>
            <div>
              <label for="acc-monogram" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Monogram (2 Huruf)
              </label>
              <input
                id="acc-monogram"
                v-model="form.monogram"
                type="text"
                maxlength="2"
                placeholder="HP"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] font-bold text-[var(--adm-text)] uppercase focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
              />
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label for="acc-region" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Wilayah Cakupan *
              </label>
              <select
                id="acc-region"
                v-model="form.regionCode"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[13px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none"
              >
                <option v-for="reg in ADMIN_REGION_OPTIONS" :key="reg.code" :value="reg.code">
                  {{ reg.label }}
                </option>
              </select>
            </div>

            <div class="flex flex-col justify-end gap-2 pt-1">
              <label class="inline-flex min-h-[34px] cursor-pointer items-center gap-2.5 text-[12px] font-bold text-[var(--adm-text)]">
                <input v-model="form.isSellable" type="checkbox" class="h-4 w-4 accent-[#c81e2b]" />
                <span>Jual di Katalog Satuan &amp; All In</span>
              </label>
              <label class="inline-flex min-h-[34px] cursor-pointer items-center gap-2.5 text-[12px] font-semibold text-[var(--adm-text-muted)]">
                <input v-model="form.isActive" type="checkbox" class="h-4 w-4 accent-[#c81e2b]" />
                <span>Tampilkan Akun di Jaringan Publik</span>
              </label>
            </div>
          </div>

          <div
            v-if="form.isSellable"
            class="grid grid-cols-1 gap-3.5 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-4 sm:grid-cols-2"
          >
            <div>
              <label for="acc-feed-price" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Tarif Satuan Feed / Reels (IDR)
              </label>
              <input
                id="acc-feed-price"
                v-model="form.feedReelsPriceStr"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                placeholder="500000"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[13px] font-bold text-[var(--adm-text)] tabular-nums focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
              />
              <div class="mt-1 text-[11px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
                {{ previewFeed ? formatIdr(previewFeed) : 'Tidak dijual (kosong)' }}
              </div>
            </div>

            <div>
              <label for="acc-story-price" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
                Tarif Satuan Instastory (IDR)
              </label>
              <input
                id="acc-story-price"
                v-model="form.instastoryPriceStr"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                placeholder="250000"
                class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[13px] font-bold text-[var(--adm-text)] tabular-nums focus:border-[#ed3541] focus:outline-none max-[700px]:text-[16px]"
              />
              <div class="mt-1 text-[11px] font-semibold text-[var(--adm-text-muted)] tabular-nums">
                {{ previewStory ? formatIdr(previewStory) : 'Tidak dijual (kosong)' }}
              </div>
            </div>
          </div>

          <div>
            <label for="acc-note" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">
              Catatan Akun (Opsional)
            </label>
            <input
              id="acc-note"
              v-model="form.brandNote"
              type="text"
              placeholder="Contoh: Kanal berita utama Samarinda & mirroring TikTok"
              class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]"
            />
          </div>

          <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--adm-border)] pt-4">
            <button
              type="button"
              class="min-h-[44px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]"
              @click="emit('close')"
            >
              Batal
            </button>
            <button
              type="submit"
              :disabled="isSubmitting"
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CheckCircle2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <span>{{ isSubmitting ? 'Menyimpan...' : forceSellable ? 'Aktifkan ke Katalog Jual' : 'Simpan Perubahan Akun' }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>

