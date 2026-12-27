<script setup lang="ts">
import { ExternalLink, Pencil, Power, Trash2 } from '@lucide/vue'
import { isBuiltInAccountId } from '~/data/admin-catalog'
import { formatIdr, sanitizeExternalProfileUrl, type MediaAccount } from '~/data/catalog'

defineProps<{
  accounts: readonly MediaAccount[]
  hasActiveFilters: boolean
}>()

const emit = defineEmits<{
  edit: [account: MediaAccount]
  toggleActive: [account: MediaAccount]
  deleteCustom: [account: MediaAccount]
  resetFilters: []
}>()

const safeProfileUrl = (raw: string) => sanitizeExternalProfileUrl(raw)
</script>

<template>
  <section v-if="accounts.length === 0" class="admin-card rounded-2xl p-8 text-center">
    <h2 class="m-0 text-[18px] font-extrabold text-[var(--adm-text)]">Tidak Ada Akun Media pada Filter Ini</h2>
    <p class="mt-2 mb-0 text-[13px] text-[var(--adm-text-muted)]">
      Coba reset filter pencarian atau wilayah untuk melihat seluruh jaringan media Hallopedia.
    </p>
    <div v-if="hasActiveFilters" class="mt-4">
      <button
        type="button"
        class="min-h-[44px] cursor-pointer rounded-full border-0 bg-[var(--adm-pill-active-bg)] px-5 text-[12px] font-bold text-[var(--adm-pill-active-text)] hover:bg-[#c81e2b] hover:text-white"
        @click="emit('resetFilters')"
      >
        Tampilkan Semua Akun
      </button>
    </div>
  </section>

  <ul v-else class="m-0 grid list-none grid-cols-1 gap-3.5 p-0 md:grid-cols-2 xl:grid-cols-3">
    <li
      v-for="acc in accounts"
      :key="acc.id"
      class="admin-card flex min-w-0 flex-col justify-between rounded-2xl p-4 transition-colors hover:border-[var(--adm-border-strong)]"
      :class="!acc.isActive ? 'opacity-65' : ''"
    >
      <div>
        <div class="flex items-start justify-between gap-2">
          <div class="flex min-w-0 items-center gap-3">
            <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--adm-code-border)] bg-[var(--adm-code-bg)] text-[12px] font-black text-[var(--adm-code-text)]">
              {{ acc.monogram }}
            </span>
            <div class="min-w-0">
              <h2 class="m-0 truncate text-[15px] font-extrabold text-[var(--adm-text)]">{{ acc.name }}</h2>
              <a
                v-if="safeProfileUrl(acc.profileUrl)"
                :href="safeProfileUrl(acc.profileUrl)!"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--adm-text-muted)] no-underline hover:text-[var(--adm-accent-text)] hover:underline"
              >
                <span class="truncate">{{ acc.handle }}</span>
                <ExternalLink class="h-3 w-3 shrink-0" :stroke-width="2" aria-hidden="true" />
              </a>
            </div>
          </div>

          <span
            class="shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase"
            :class="!acc.isActive ? 'adm-badge-neutral' : acc.isSellable ? 'adm-badge-emerald' : 'adm-badge-amber'"
          >
            {{ !acc.isActive ? 'Nonaktif' : acc.isSellable ? 'Siap Jual' : 'Hub Induk' }}
          </span>
        </div>

        <div class="mt-3 text-[11px] font-semibold text-[var(--adm-text-muted)]">
          Wilayah: <strong class="text-[var(--adm-text)]">{{ acc.regionLabel }}</strong>
        </div>

        <div class="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[var(--adm-border)] bg-[var(--adm-surface-muted)] p-3 text-[11px]">
          <div>
            <div class="text-[9px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase">Feed / Reels</div>
            <div class="mt-0.5 font-black text-[var(--adm-text)] tabular-nums">
              {{ acc.pricing.feedReelsPriceIdr ? formatIdr(acc.pricing.feedReelsPriceIdr) : '—' }}
            </div>
          </div>
          <div>
            <div class="text-[9px] font-bold tracking-[0.8px] text-[var(--adm-text-muted)] uppercase">Instastory</div>
            <div class="mt-0.5 font-black text-[var(--adm-text)] tabular-nums">
              {{ acc.pricing.instastoryPriceIdr ? formatIdr(acc.pricing.instastoryPriceIdr) : '—' }}
            </div>
          </div>
        </div>
      </div>

      <div class="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[var(--adm-border)] pt-3">
        <button
          type="button"
          :aria-label="`Edit tarif ${acc.handle}`"
          class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] px-3.5 text-[11px] font-bold text-[var(--adm-text)] hover:bg-[var(--adm-pill-active-bg)] hover:text-[var(--adm-pill-active-text)] max-lg:min-h-[44px]"
          @click="emit('edit', acc)"
        >
          <Pencil class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>Edit Tarif</span>
        </button>
        <button
          type="button"
          :aria-label="`${acc.isActive ? 'Nonaktifkan' : 'Aktifkan'} akun ${acc.handle}`"
          class="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface-muted)] px-3 text-[11px] font-bold text-[var(--adm-text-muted)] hover:text-[var(--adm-text)] max-lg:min-h-[44px]"
          @click="emit('toggleActive', acc)"
        >
          <Power class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          <span>{{ acc.isActive ? 'Nonaktifkan' : 'Aktifkan' }}</span>
        </button>
        <button
          v-if="!(acc.isBuiltIn ?? isBuiltInAccountId(acc.slug ?? acc.id))"
          type="button"
          :aria-label="`Hapus akun kustom ${acc.handle}`"
          class="ml-auto inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--adm-border-strong)] bg-[var(--adm-surface)] text-[var(--adm-accent-text)] hover:bg-[#c81e2b] hover:text-white max-lg:h-11 max-lg:w-11"
          @click="emit('deleteCustom', acc)"
        >
          <Trash2 class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
        </button>
      </div>
    </li>
  </ul>
</template>

