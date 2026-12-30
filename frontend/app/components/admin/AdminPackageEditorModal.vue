<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { CheckCircle2, X } from '@lucide/vue'
import { useAdminPreferences } from '~/composables/useAdminPreferences'
import { useAppToast } from '~/composables/useAppToast'
import { useCatalogData } from '~/composables/useCatalogData'
import { useModalAccessibility } from '~/composables/useModalAccessibility'
import { ALL_PAYMENT_SCHEMES, formatIdr, getSellableAccounts, PAYMENT_SCHEME_LABELS, type CatalogPackage, type ContentFormat, type PaymentScheme } from '~/data/catalog'

const props = defineProps<{ isOpen: boolean; pkg: CatalogPackage | null }>()
const emit = defineEmits<{ close: []; saved: [message: string] }>()

const { adminTheme } = useAdminPreferences()
const { toastError } = useAppToast()
const { allManagedAccounts, saveManagedPackage } = useCatalogData()

const panelRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
useModalAccessibility({
  isOpen: computed(() => props.isOpen),
  panelRef,
  initialFocusRef: closeBtnRef,
  onClose: () => emit('close'),
})

const form = reactive({
  sku: '',
  badgeLabel: '',
  name: '',
  tagline: '',
  contentFormat: 'FEED_REELS' as ContentFormat,
  priceStr: '1000000',
  priceNote: '',
  requiredAccountCount: 3,
  includedAccountIds: [] as string[],
  paymentSchemes: ['FULL', 'DP', 'INVOICE'] as PaymentScheme[],
  deliverablesText: '',
  reachHeadline: '',
  bonusMirroringNote: '',
  featured: false,
  isActive: true,
})
const errorMessage = ref('')
const isSubmitting = ref(false)

const isVisitFormat = computed(() => form.contentFormat === 'VISIT_BUNDLE')
const eligibleAccountChoices = computed(() =>
  isVisitFormat.value
    ? allManagedAccounts.value.filter((a) => a.isActive)
    : getSellableAccounts(
        allManagedAccounts.value,
        form.contentFormat === 'INSTASTORY' ? 'INSTASTORY' : 'FEED_REELS',
      ),
)
const previewPrice = computed(() => {
  const digits = String(form.priceStr ?? '').replace(/[^0-9]/g, '')
  return digits ? Number.parseInt(digits, 10) : 0
})

watch(
  () => form.contentFormat,
  () => {
    const validIds = new Set(eligibleAccountChoices.value.map((a) => a.id))
    form.includedAccountIds = form.includedAccountIds.filter((id) => validIds.has(id))
  },
)

watch(
  () => [props.isOpen, props.pkg?.id] as const,
  ([open]) => {
    if (!open) return
    errorMessage.value = ''
    if (props.pkg) {
      Object.assign(form, {
        sku: props.pkg.sku,
        badgeLabel: props.pkg.badgeLabel,
        name: props.pkg.name,
        tagline: props.pkg.tagline,
        contentFormat: props.pkg.contentFormat,
        priceStr: String(props.pkg.priceIdr),
        priceNote: props.pkg.priceNote,
        requiredAccountCount: props.pkg.requiredAccountCount,
        includedAccountIds: [...props.pkg.includedAccountIds],
        paymentSchemes: [...props.pkg.paymentSchemes],
        deliverablesText: props.pkg.deliverables.join('\n'),
        reachHeadline: props.pkg.reachHeadline ?? '',
        bonusMirroringNote: props.pkg.bonusMirroringNote ?? '',
        featured: Boolean(props.pkg.featured),
        isActive: props.pkg.isActive !== false,
      })
      return
    }
    Object.assign(form, {
      sku: `HLP-PKG-${String(Date.now()).slice(-3)}`,
      badgeLabel: 'PAKET PROMO',
      name: '',
      tagline: '',
      contentFormat: 'VISIT_BUNDLE' as ContentFormat,
      priceStr: '2500000',
      priceNote: '',
      requiredAccountCount: 5,
      includedAccountIds: eligibleAccountChoices.value.slice(0, 5).map((a) => a.id),
      paymentSchemes: ['FULL', 'DP', 'INVOICE'] as PaymentScheme[],
      deliverablesText: 'Produksi video konten bersama tim Hallopedia\nPublikasi Reels & Instastory di akun terpilih',
      reachHeadline: '',
      bonusMirroringNote: 'Mirroring ke TikTok @hallopedia.id',
      featured: false,
      isActive: true,
    })
  },
  { immediate: true },
)

const toggleAccount = (id: string) => {
  form.includedAccountIds = form.includedAccountIds.includes(id)
    ? form.includedAccountIds.filter((x) => x !== id)
    : [...form.includedAccountIds, id]
}

const toggleScheme = (scheme: PaymentScheme) => {
  form.paymentSchemes = form.paymentSchemes.includes(scheme)
    ? form.paymentSchemes.filter((s) => s !== scheme)
    : [...form.paymentSchemes, scheme]
}

async function handleSubmit() {
  if (isSubmitting.value) return
  errorMessage.value = ''
  isSubmitting.value = true
  try {
    const res = await saveManagedPackage(
      {
        sku: form.sku,
        badgeLabel: form.badgeLabel,
        name: form.name,
        tagline: form.tagline,
        contentFormat: form.contentFormat,
        priceIdr: previewPrice.value,
        priceNote: form.priceNote,
        requiredAccountCount: isVisitFormat.value ? form.includedAccountIds.length : form.requiredAccountCount,
        includedAccountIds: form.includedAccountIds,
        paymentSchemes: form.paymentSchemes,
        deliverables: form.deliverablesText.split('\n').map((l) => l.trim()).filter(Boolean),
        reachHeadline: form.reachHeadline,
        bonusMirroringNote: form.bonusMirroringNote,
        featured: form.featured,
        isActive: form.isActive,
      },
      props.pkg?.id ?? null,
    )
    if (!res.ok) { errorMessage.value = res.error; toastError(res.error); return }
    emit('saved', props.pkg ? `Paket ${res.pkg.sku} berhasil diperbarui dan tersinkron ke Storefront.` : `Paket baru ${res.pkg.sku} berhasil ditambahkan ke katalog Storefront.`)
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
      aria-labelledby="admin-package-modal-title"
      @click.self="emit('close')"
    >
      <div ref="panelRef" data-lenis-prevent class="admin-card editorial-scrollbar overscroll-contain max-h-[90vh] w-full max-w-[680px] overflow-y-auto rounded-2xl p-5 sm:p-6">
        <header class="flex items-start justify-between gap-3 border-b border-[var(--adm-border)] pb-4">
          <div>
            <div class="text-[10px] font-bold tracking-[1.4px] text-[var(--adm-accent-text)] uppercase">
              {{ pkg ? `EDIT PAKET · ${pkg.sku}` : 'TAMBAH PAKET LAYANAN BARU' }}
            </div>
            <h2 id="admin-package-modal-title" class="mt-1 mb-0 text-[19px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
              {{ pkg ? pkg.name : 'Buat Paket All In atau Visit Baru' }}
            </h2>
          </div>
          <button
            ref="closeBtnRef"
            type="button"
            aria-label="Tutup editor paket layanan"
            class="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] text-[var(--adm-text)] hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)]"
            @click="emit('close')"
          >
            <X class="h-4 w-4" :stroke-width="2.1" aria-hidden="true" />
          </button>
        </header>

        <div v-if="errorMessage" role="alert" class="adm-badge-crimson mt-4 rounded-xl border border-l-4 border-l-[#c81e2b] px-3.5 py-2.5 text-[12px] font-semibold">
          {{ errorMessage }}
        </div>

        <form novalidate class="mt-4 space-y-4" @submit.prevent="handleSubmit">
          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label for="pkg-sku" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Kode SKU *</label>
              <input id="pkg-sku" v-model="form.sku" type="text" placeholder="HLP-VS-02" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[13px] font-bold text-[var(--adm-text)] uppercase focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
            </div>
            <div>
              <label for="pkg-format" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Kategori Paket *</label>
              <select id="pkg-format" v-model="form.contentFormat" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] font-semibold text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none">
                <option value="FEED_REELS">All In Feed / Reels</option>
                <option value="INSTASTORY">All In Instastory</option>
                <option value="VISIT_BUNDLE">Paket Visit + Talent</option>
              </select>
            </div>
            <div>
              <label for="pkg-price" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Harga Resmi (IDR) *</label>
              <input id="pkg-price" v-model="form.priceStr" type="text" inputmode="numeric" autocomplete="off" placeholder="2500000" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[13px] font-bold text-[var(--adm-text)] tabular-nums focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
              <div class="mt-0.5 text-[10px] font-semibold text-[var(--adm-text-muted)] tabular-nums">{{ previewPrice > 0 ? formatIdr(previewPrice) : 'Rp 0' }}</div>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-[1fr_180px]">
            <div>
              <label for="pkg-name" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Nama Paket *</label>
              <input id="pkg-name" v-model="form.name" type="text" placeholder="Paket Visit Balikpapan + Talent / Model" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3.5 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
            </div>
            <div v-if="!isVisitFormat">
              <label for="pkg-req-count" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Kuota Akun Wajib *</label>
              <input id="pkg-req-count" v-model.number="form.requiredAccountCount" type="number" min="1" :max="Math.max(1, eligibleAccountChoices.length)" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[13px] font-bold text-[var(--adm-text)] tabular-nums focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
            </div>
            <div v-else>
              <label for="pkg-reach" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Headline Reach</label>
              <input id="pkg-reach" v-model="form.reachHeadline" type="text" placeholder="1,3jt++ Followers" class="min-h-[44px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
            </div>
          </div>

          <div>
            <label for="pkg-tagline" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Deskripsi Singkat (Tagline) *</label>
            <textarea id="pkg-tagline" v-model="form.tagline" rows="2" placeholder="Ringkasan nilai utama paket yang tampil pada kartu katalog..." class="w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] p-3 text-[13px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
          </div>

          <div class="rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold tracking-[1.1px] text-[var(--adm-text-muted)] uppercase">
              <span>{{ isVisitFormat ? 'Akun Tayang Paket Visit *' : `Akun Rekomendasi Awal (Minimal ${form.requiredAccountCount}) *` }}</span>
              <div class="flex items-center gap-2">
                <button
                  v-if="form.includedAccountIds.length > 0"
                  type="button"
                  class="cursor-pointer border-0 bg-transparent p-0 text-[10px] font-bold text-[var(--adm-accent-text)] hover:underline"
                  @click="form.includedAccountIds = []"
                >
                  Kosongkan
                </button>
                <span class="text-[var(--adm-text)] tabular-nums">{{ form.includedAccountIds.length }} dipilih</span>
              </div>
            </div>
            <div class="mt-2.5 flex flex-wrap gap-1.5">
              <button
                v-for="acc in eligibleAccountChoices"
                :key="acc.id"
                type="button"
                :aria-pressed="form.includedAccountIds.includes(acc.id)"
                class="min-h-[34px] cursor-pointer rounded-full border px-3 text-[11px] font-bold transition-colors"
                :class="form.includedAccountIds.includes(acc.id) ? 'border-transparent bg-[var(--adm-pill-active-bg)] text-[var(--adm-pill-active-text)]' : 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)] hover:border-[#ed3541]'"
                @click="toggleAccount(acc.id)"
              >
                {{ acc.handle }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label for="pkg-deliverables" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Deliverables (1 Baris = 1 Poin) *</label>
              <textarea id="pkg-deliverables" v-model="form.deliverablesText" rows="4" class="w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] p-3 text-[12px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
            </div>
            <div class="space-y-3">
              <div>
                <div class="mb-1.5 text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Skema Pembayaran Didukung *</div>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="scheme in ALL_PAYMENT_SCHEMES"
                    :key="scheme"
                    type="button"
                    :aria-pressed="form.paymentSchemes.includes(scheme)"
                    class="min-h-[36px] cursor-pointer rounded-full border px-3 text-[11px] font-bold transition-colors"
                    :class="form.paymentSchemes.includes(scheme) ? 'border-transparent bg-[#c81e2b] text-white' : 'border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-text)]'"
                    @click="toggleScheme(scheme)"
                  >
                    {{ PAYMENT_SCHEME_LABELS[scheme] }}
                  </button>
                </div>
              </div>
              <div>
                <label for="pkg-bonus" class="mb-1 block text-[10px] font-bold tracking-[1.2px] text-[var(--adm-text-muted)] uppercase">Bonus Mirroring (Opsional)</label>
                <input id="pkg-bonus" v-model="form.bonusMirroringNote" type="text" placeholder="Mirroring ke TikTok @hallopedia.id" class="min-h-[42px] w-full rounded-xl border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[12px] text-[var(--adm-text)] focus:border-[#ed3541] focus:bg-[var(--adm-surface)] focus:outline-none max-[700px]:text-[16px]" />
              </div>
              <div class="flex flex-wrap gap-4 pt-1">
                <label class="inline-flex cursor-pointer items-center gap-2 text-[12px] font-bold text-[var(--adm-text)]">
                  <input v-model="form.featured" type="checkbox" class="h-4 w-4 accent-[#c81e2b]" />
                  <span>Tandai Unggulan</span>
                </label>
                <label class="inline-flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-[var(--adm-text-muted)]">
                  <input v-model="form.isActive" type="checkbox" class="h-4 w-4 accent-[#c81e2b]" />
                  <span>Paket Aktif</span>
                </label>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--adm-border)] pt-4">
            <button type="button" class="min-h-[44px] cursor-pointer rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-4 text-[12px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-surface-muted)]" @click="emit('close')">Batal</button>
            <button type="submit" :disabled="isSubmitting" class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border-0 bg-[#c81e2b] px-5 text-[12px] font-extrabold text-white transition-colors hover:bg-[#ed3541] disabled:cursor-not-allowed disabled:opacity-60">
              <CheckCircle2 class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <span>{{ isSubmitting ? 'Menyimpan...' : 'Simpan Paket ke Katalog' }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
