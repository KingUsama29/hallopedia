<script setup lang="ts">
import { AlertTriangle, Pencil, Power, Trash2, Video } from '@lucide/vue'
import { getPackageAvailabilityIssue, isBuiltInPackageId } from '~/data/admin-catalog'
import { CONTENT_FORMAT_LABELS, formatIdr, formatPaymentSchemes, type CatalogPackage, type MediaAccount } from '~/data/catalog'

defineProps<{
  packages: readonly CatalogPackage[]
  allAccounts: readonly MediaAccount[]
  hasActiveFilters: boolean
}>()

const emit = defineEmits<{
  edit: [pkg: CatalogPackage]
  toggleActive: [pkg: CatalogPackage]
  deleteCustom: [pkg: CatalogPackage]
  resetFilters: []
}>()
</script>

<template>
  <section v-if="packages.length === 0" class="admin-card rounded-2xl p-8 text-center">
    <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Tidak Ada Paket pada Filter Ini</h2>
    <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
      Ubah filter kategori atau kata kunci pencarian untuk melihat daftar paket All In &amp; Visit.
    </p>
    <div v-if="hasActiveFilters" class="mt-4">
      <button
        type="button"
        class="min-h-[44px] cursor-pointer rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-bold text-[var(--adm-pill-active-text)] hover:bg-[#c81e2b] hover:text-white"
        @click="emit('resetFilters')"
      >
        Tampilkan Semua Paket
      </button>
    </div>
  </section>

  <ul v-else class="m-0 grid list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2">
    <li
      v-for="pkg in packages"
      :key="pkg.id"
      class="admin-card flex min-w-0 flex-col justify-between rounded-2xl p-5 transition-colors hover:border-[var(--adm-border-strong)]"
      :class="pkg.isActive === false ? 'opacity-65' : ''"
    >
      <div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="rounded-md border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--adm-code-text)] tabular-nums">
              {{ pkg.sku }}
            </span>
            <span class="rounded-full border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--adm-text)]">
              {{ CONTENT_FORMAT_LABELS[pkg.contentFormat] }}
            </span>
            <span v-if="pkg.featured" class="adm-badge-crimson rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase">
              Unggulan
            </span>
          </div>
          <span
            class="rounded-full border px-2.5 py-0.5 text-[9px] font-extrabold uppercase"
            :class="pkg.isActive === false ? 'adm-badge-neutral' : 'adm-badge-emerald'"
          >
            {{ pkg.isActive === false ? 'Arsip' : 'Aktif' }}
          </span>
        </div>

        <h2 class="mt-2.5 mb-0 text-[17px] font-extrabold tracking-[-0.02em] text-[var(--adm-text)]">
          {{ pkg.name }}
        </h2>
        <p class="mt-1 mb-0 text-[12px] leading-[1.55] text-[var(--adm-text-muted)]">
          {{ pkg.tagline }}
        </p>

        <div class="mt-3.5 flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] px-3.5 py-2.5">
          <span class="text-[20px] font-black text-[var(--adm-text)] tabular-nums">
            {{ formatIdr(pkg.priceIdr) }}
          </span>
          <span class="text-[11px] font-bold text-[var(--adm-text-muted)]">
            {{ pkg.requiredAccountCount }} Akun · {{ formatPaymentSchemes(pkg.paymentSchemes) }}
          </span>
        </div>

        <div
          v-if="pkg.bonusMirroringNote"
          class="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#c81e2b]/30 bg-[var(--adm-accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--adm-accent-text)]"
        >
          <Video class="h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
          <span>{{ pkg.bonusMirroringNote }}</span>
        </div>

        <div
          v-if="pkg.isActive !== false && getPackageAvailabilityIssue(pkg, allAccounts)"
          class="adm-badge-amber mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold"
        >
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" :stroke-width="2" aria-hidden="true" />
          <span>{{ getPackageAvailabilityIssue(pkg, allAccounts) }}</span>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--adm-border)] pt-3">
        <button
          type="button"
          :aria-label="`Edit paket ${pkg.sku}`"
          class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
          @click="emit('edit', pkg)"
        >
          <Pencil class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Edit Paket</span>
        </button>
        <button
          type="button"
          :aria-label="`${pkg.isActive === false ? 'Aktifkan' : 'Arsipkan'} paket ${pkg.sku}`"
          class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[11px] font-bold text-[var(--adm-text-muted)] hover:text-[var(--adm-text)] max-lg:min-h-[44px]"
          @click="emit('toggleActive', pkg)"
        >
          <Power class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>{{ pkg.isActive === false ? 'Aktifkan' : 'Arsipkan' }}</span>
        </button>
        <button
          v-if="!(pkg.isBuiltIn ?? isBuiltInPackageId(pkg.slug ?? pkg.id))"
          type="button"
          :aria-label="`Hapus paket kustom ${pkg.sku}`"
          class="ml-auto inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-accent-text)] hover:bg-[#c81e2b] hover:text-white max-lg:h-11 max-lg:w-11"
          @click="emit('deleteCustom', pkg)"
        >
          <Trash2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </button>
      </div>
    </li>
  </ul>
</template>

