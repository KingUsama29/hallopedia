import { computed } from 'vue'
import {
  filterEligiblePublicPackages,
  validateManagedAccountInput,
  validateManagedPackageInput,
  type ManagedAccountFormInput,
  type ManagedPackageFormInput,
} from '~/data/admin-catalog'
import {
  CATALOG_PACKAGES,
  MEDIA_ACCOUNTS,
  buildRegionGroups,
  getSellableAccounts,
  type CatalogPackage,
  type MediaAccount,
  type RegionGroup,
} from '~/data/catalog'
import { ApiClientError, useApiClient } from './useApiClient'

export type AsyncViewState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; message: string }

export interface CatalogPayload {
  accounts: readonly MediaAccount[]
  sellableAccounts: readonly MediaAccount[]
  packages: readonly CatalogPackage[]
  regionGroups: readonly RegionGroup[]
  sellableRegionGroups: readonly RegionGroup[]
}

export type CatalogFetcher = () => Promise<{
  accounts: readonly MediaAccount[]
  packages: readonly CatalogPackage[]
}>

interface PublicCatalogApiResponse {
  accounts: MediaAccount[]
  sellableAccounts: MediaAccount[]
  packages: CatalogPackage[]
}

function cloneBaselineAccounts(): MediaAccount[] {
  return MEDIA_ACCOUNTS.map((a) => ({ ...a, slug: a.id, isBuiltIn: true, pricing: { ...a.pricing } }))
}

function cloneBaselinePackages(): CatalogPackage[] {
  return CATALOG_PACKAGES.map((p) => ({
    ...p,
    slug: p.id,
    isBuiltIn: true,
    includedAccountIds: [...p.includedAccountIds],
    deliverables: [...p.deliverables],
    paymentSchemes: [...p.paymentSchemes],
    isActive: p.isActive !== false,
  }))
}

function buildPayloadFromLists(
  rawAccounts: readonly MediaAccount[],
  rawPackages: readonly CatalogPackage[],
): CatalogPayload {
  const activeAccounts = rawAccounts.filter((account) => account.isActive)
  return {
    accounts: activeAccounts,
    sellableAccounts: getSellableAccounts(activeAccounts),
    packages: filterEligiblePublicPackages(activeAccounts, rawPackages),
    regionGroups: buildRegionGroups(activeAccounts),
    sellableRegionGroups: buildRegionGroups(activeAccounts, { sellableOnly: true }),
  }
}

function toAccountMutationBody(account: MediaAccount) {
  return {
    name: account.name,
    handle: account.handle,
    platform: account.platform ?? 'INSTAGRAM',
    profileUrl: account.profileUrl,
    regionCode: account.regionCode,
    regionLabel: account.regionLabel,
    monogram: account.monogram,
    isActive: account.isActive,
    isSellable: account.isSellable,
    feedReelsPriceIdr: account.pricing.feedReelsPriceIdr,
    instastoryPriceIdr: account.pricing.instastoryPriceIdr,
    brandNote: account.brandNote ?? null,
  }
}

function toPackageMutationBody(p: CatalogPackage) {
  return {
    sku: p.sku,
    badgeLabel: p.badgeLabel,
    name: p.name,
    tagline: p.tagline,
    pricingStrategy: p.pricingStrategy,
    serviceType: p.serviceType,
    contentFormat: p.contentFormat,
    regionalScope: p.regionalScope,
    regionalLabel: p.regionalLabel,
    requiredAccountCount: p.requiredAccountCount,
    allowCustomAccounts: p.allowCustomAccounts,
    includedAccountIds: p.includedAccountIds,
    priceIdr: p.priceIdr,
    priceNote: p.priceNote,
    reachHeadline: p.reachHeadline ?? null,
    bonusMirroringNote: p.bonusMirroringNote ?? null,
    deliverables: p.deliverables,
    paymentSchemes: p.paymentSchemes,
    featured: Boolean(p.featured),
    isActive: p.isActive !== false,
  }
}

function toApiError(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback
}

function upsertById<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id)
  const next = [...list]
  if (idx >= 0) next[idx] = item
  else next.push(item)
  return next
}

let clientInFlightLoad: Promise<void> | null = null
let adminInFlightLoad: Promise<{ ok: true } | { ok: false; error: string }> | null = null

export function useCatalogData() {
  const { apiFetch } = useApiClient()

  const managedAccounts = useState<MediaAccount[]>('hallopedia:catalog:managed-accounts', cloneBaselineAccounts)
  const managedPackages = useState<CatalogPackage[]>('hallopedia:catalog:managed-packages', cloneBaselinePackages)
  const isCatalogOverridesHydrated = useState<boolean>('hallopedia:catalog:overrides-hydrated', () => false)
  const isAdminCatalogHydrated = useState<boolean>('hallopedia:catalog:admin-hydrated', () => false)
  const catalogState = useState<AsyncViewState<CatalogPayload>>('hallopedia:catalog-data', () => ({
    status: 'success',
    data: buildPayloadFromLists(managedAccounts.value, managedPackages.value),
  }))

  function syncPayloadFromManaged() {
    catalogState.value = {
      status: 'success',
      data: buildPayloadFromLists(managedAccounts.value, managedPackages.value),
    }
  }

  async function loadCatalog(fetcher?: CatalogFetcher, options: { force?: boolean } = {}): Promise<void> {
    if (!import.meta.client && !fetcher) return
    if (import.meta.client && !fetcher && isCatalogOverridesHydrated.value && !options.force) return
    if (import.meta.client && clientInFlightLoad && !options.force) return clientInFlightLoad

    const run = async () => {
      try {
        if (fetcher) {
          catalogState.value = { status: 'loading' }
          const source = await fetcher()
          managedAccounts.value = [...source.accounts]
          managedPackages.value = [...source.packages]
          syncPayloadFromManaged()
          isCatalogOverridesHydrated.value = true
          return
        }
        const res = await apiFetch<PublicCatalogApiResponse>('/catalog', { retryOn401: false })
        if (!isAdminCatalogHydrated.value) {
          managedAccounts.value = [...res.data.accounts]
          managedPackages.value = [...res.data.packages]
        }
        catalogState.value = { status: 'success', data: buildPayloadFromLists(res.data.accounts, res.data.packages) }
        isCatalogOverridesHydrated.value = true
      } catch (error) {
        if (fetcher) {
          catalogState.value = {
            status: 'error',
            message: error instanceof Error && error.message ? error.message : 'Gagal memuat katalog layanan Hallopedia.',
          }
        }
      }
    }

    if (!import.meta.client) return run()
    const task = run().finally(() => {
      if (clientInFlightLoad === task) clientInFlightLoad = null
    })
    clientInFlightLoad = task
    return task
  }

  function hydrateCatalogOverrides(forceReload: boolean = false): Promise<void> {
    return loadCatalog(undefined, { force: forceReload })
  }

  async function loadAdminCatalog(force: boolean = false): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!import.meta.client) return { ok: true }
    if (isAdminCatalogHydrated.value && !force) return { ok: true }
    if (adminInFlightLoad && !force) return adminInFlightLoad

    const task = Promise.all([
      apiFetch<MediaAccount[]>('/admin/media-accounts'),
      apiFetch<CatalogPackage[]>('/admin/packages'),
    ])
      .then(([accountsRes, packagesRes]) => {
        managedAccounts.value = [...accountsRes.data]
        managedPackages.value = [...packagesRes.data]
        isAdminCatalogHydrated.value = true
        isCatalogOverridesHydrated.value = true
        syncPayloadFromManaged()
        return { ok: true as const }
      })
      .catch((error: unknown) => ({
        ok: false as const,
        error: toApiError(error, 'Gagal memuat data katalog Admin dari server.'),
      }))
      .finally(() => {
        if (adminInFlightLoad === task) adminInFlightLoad = null
      })

    adminInFlightLoad = task
    return task
  }

  const accounts = computed<readonly MediaAccount[]>(() =>
    catalogState.value.status === 'success' ? catalogState.value.data.accounts : [],
  )
  const sellableAccounts = computed<readonly MediaAccount[]>(() =>
    catalogState.value.status === 'success' ? catalogState.value.data.sellableAccounts : [],
  )
  const packages = computed<readonly CatalogPackage[]>(() =>
    catalogState.value.status === 'success' ? catalogState.value.data.packages : [],
  )
  const regionGroups = computed<readonly RegionGroup[]>(() =>
    catalogState.value.status === 'success' ? catalogState.value.data.regionGroups : [],
  )
  const sellableRegionGroups = computed<readonly RegionGroup[]>(() =>
    catalogState.value.status === 'success' ? catalogState.value.data.sellableRegionGroups : [],
  )
  const allManagedAccounts = computed<readonly MediaAccount[]>(() => managedAccounts.value)
  const allManagedPackages = computed<readonly CatalogPackage[]>(() => managedPackages.value)

  async function saveManagedAccount(
    input: ManagedAccountFormInput,
    editingAccountId?: string | null,
  ): Promise<{ ok: true; account: MediaAccount } | { ok: false; error: string }> {
    const preCheck = validateManagedAccountInput(input, managedAccounts.value, editingAccountId)
    if (!preCheck.ok) return preCheck
    try {
      const body = toAccountMutationBody(preCheck.account)
      const res = editingAccountId
        ? await apiFetch<MediaAccount>(`/admin/media-accounts/${editingAccountId}`, { method: 'PATCH', body })
        : await apiFetch<MediaAccount>('/admin/media-accounts', { method: 'POST', body })
      managedAccounts.value = upsertById(managedAccounts.value, res.data)
      syncPayloadFromManaged()
      return { ok: true, account: res.data }
    } catch (error) {
      return { ok: false, error: toApiError(error, 'Gagal menyimpan akun media ke server.') }
    }
  }

  async function toggleAccountActive(
    accountId: string,
  ): Promise<{ ok: true; account: MediaAccount } | { ok: false; error: string }> {
    const current = managedAccounts.value.find((a) => a.id === accountId)
    if (!current) return { ok: false, error: 'Akun media tidak ditemukan.' }
    try {
      const res = await apiFetch<MediaAccount>(`/admin/media-accounts/${accountId}/status`, {
        method: 'PATCH',
        body: { isActive: !current.isActive },
      })
      managedAccounts.value = upsertById(managedAccounts.value, res.data)
      syncPayloadFromManaged()
      return { ok: true, account: res.data }
    } catch (error) {
      return { ok: false, error: toApiError(error, 'Gagal memperbarui status akun media.') }
    }
  }

  async function deleteCustomAccount(accountId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await apiFetch<{ deletedId: string }>(`/admin/media-accounts/${accountId}`, { method: 'DELETE' })
      managedAccounts.value = managedAccounts.value.filter((a) => a.id !== accountId)
      syncPayloadFromManaged()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: toApiError(error, 'Gagal menghapus akun media dari server.') }
    }
  }

  async function saveManagedPackage(
    input: ManagedPackageFormInput,
    editingPackageId?: string | null,
  ): Promise<{ ok: true; pkg: CatalogPackage } | { ok: false; error: string }> {
    const preCheck = validateManagedPackageInput(input, managedAccounts.value, managedPackages.value, editingPackageId)
    if (!preCheck.ok) return preCheck
    try {
      const body = toPackageMutationBody(preCheck.pkg)
      const res = editingPackageId
        ? await apiFetch<CatalogPackage>(`/admin/packages/${editingPackageId}`, { method: 'PATCH', body })
        : await apiFetch<CatalogPackage>('/admin/packages', { method: 'POST', body })
      managedPackages.value = upsertById(managedPackages.value, res.data)
      syncPayloadFromManaged()
      return { ok: true, pkg: res.data }
    } catch (error) {
      return { ok: false, error: toApiError(error, 'Gagal menyimpan paket layanan ke server.') }
    }
  }

  async function togglePackageActive(
    packageId: string,
  ): Promise<{ ok: true; pkg: CatalogPackage } | { ok: false; error: string }> {
    const current = managedPackages.value.find((p) => p.id === packageId)
    if (!current) return { ok: false, error: 'Paket layanan tidak ditemukan.' }
    try {
      const res = await apiFetch<CatalogPackage>(`/admin/packages/${packageId}/status`, {
        method: 'PATCH',
        body: { isActive: current.isActive === false },
      })
      managedPackages.value = upsertById(managedPackages.value, res.data)
      syncPayloadFromManaged()
      return { ok: true, pkg: res.data }
    } catch (error) {
      return { ok: false, error: toApiError(error, 'Gagal memperbarui status paket layanan.') }
    }
  }

  async function deleteCustomPackage(packageId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await apiFetch<{ deletedId: string }>(`/admin/packages/${packageId}`, { method: 'DELETE' })
      managedPackages.value = managedPackages.value.filter((p) => p.id !== packageId)
      syncPayloadFromManaged()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: toApiError(error, 'Gagal menghapus paket layanan dari server.') }
    }
  }

  return {
    catalogState,
    accounts,
    sellableAccounts,
    packages,
    regionGroups,
    sellableRegionGroups,
    allManagedAccounts,
    allManagedPackages,
    isCatalogOverridesHydrated,
    isAdminCatalogHydrated,
    hydrateCatalogOverrides,
    loadAdminCatalog,
    saveManagedAccount,
    toggleAccountActive,
    deleteCustomAccount,
    saveManagedPackage,
    togglePackageActive,
    deleteCustomPackage,
    loadCatalog,
  }
}
