import { computed } from 'vue'
import {
  filterEligiblePublicPackages,
  isBuiltInAccountId,
  isBuiltInPackageId,
  sanitizeStoredCatalogOverrides,
  validateManagedAccountInput,
  validateManagedPackageInput,
  type CatalogOverridesPayload,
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

const CATALOG_OVERRIDES_STORAGE_KEY = 'hallopedia:catalog-overrides:v1'

function cloneBaselineAccounts(): MediaAccount[] {
  return MEDIA_ACCOUNTS.map((a) => ({
    ...a,
    pricing: { ...a.pricing },
  }))
}

function cloneBaselinePackages(): CatalogPackage[] {
  return CATALOG_PACKAGES.map((p) => ({
    ...p,
    includedAccountIds: [...p.includedAccountIds],
    deliverables: [...p.deliverables],
    paymentSchemes: [...p.paymentSchemes],
    isActive: p.isActive !== false,
  }))
}

function isMatchingBaselineCatalog(
  accounts: readonly MediaAccount[],
  packages: readonly CatalogPackage[],
): boolean {
  const baseAccounts = cloneBaselineAccounts()
  const basePackages = cloneBaselinePackages()
  if (accounts.length !== baseAccounts.length || packages.length !== basePackages.length) return false
  const normalizePkg = (p: CatalogPackage) => ({ ...p, isActive: p.isActive !== false })
  return (
    JSON.stringify(accounts) === JSON.stringify(baseAccounts) &&
    JSON.stringify(packages.map(normalizePkg)) === JSON.stringify(basePackages.map(normalizePkg))
  )
}

function buildPayloadFromLists(
  rawAccounts: readonly MediaAccount[],
  rawPackages: readonly CatalogPackage[],
): CatalogPayload {
  const activeAccounts = rawAccounts.filter((account) => account.isActive)
  const sellableAccounts = getSellableAccounts(activeAccounts)
  const packages = filterEligiblePublicPackages(activeAccounts, rawPackages)

  return {
    accounts: activeAccounts,
    sellableAccounts,
    packages,
    regionGroups: buildRegionGroups(activeAccounts),
    sellableRegionGroups: buildRegionGroups(activeAccounts, { sellableOnly: true }),
  }
}

let clientInFlightLoad: Promise<void> | null = null

export function useCatalogData() {
  const managedAccounts = useState<MediaAccount[]>(
    'hallopedia:catalog:managed-accounts',
    () => cloneBaselineAccounts(),
  )
  const managedPackages = useState<CatalogPackage[]>(
    'hallopedia:catalog:managed-packages',
    () => cloneBaselinePackages(),
  )
  const hasCustomCatalogOverrides = useState<boolean>(
    'hallopedia:catalog:has-overrides',
    () => false,
  )
  const isCatalogOverridesHydrated = useState<boolean>(
    'hallopedia:catalog:overrides-hydrated',
    () => false,
  )
  const catalogState = useState<AsyncViewState<CatalogPayload>>(
    'hallopedia:catalog-data',
    () => ({
      status: 'success',
      data: buildPayloadFromLists(managedAccounts.value, managedPackages.value),
    }),
  )

  function syncPayloadFromManaged() {
    catalogState.value = {
      status: 'success',
      data: buildPayloadFromLists(managedAccounts.value, managedPackages.value),
    }
  }

  function persistOverrides() {
    if (!import.meta.client) return
    try {
      if (isMatchingBaselineCatalog(managedAccounts.value, managedPackages.value)) {
        window.localStorage.removeItem(CATALOG_OVERRIDES_STORAGE_KEY)
        hasCustomCatalogOverrides.value = false
        return
      }
      const payload: CatalogOverridesPayload = {
        accounts: managedAccounts.value,
        packages: managedPackages.value,
        updatedAt: new Date().toISOString(),
      }
      window.localStorage.setItem(CATALOG_OVERRIDES_STORAGE_KEY, JSON.stringify(payload))
      hasCustomCatalogOverrides.value = true
    } catch {
      // Abaikan bila browser membatasi localStorage
    }
  }

  function hydrateCatalogOverrides(forceReload: boolean = false) {
    if (!import.meta.client) return
    if (isCatalogOverridesHydrated.value && !forceReload) return
    try {
      const raw = window.localStorage.getItem(CATALOG_OVERRIDES_STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        const clean = sanitizeStoredCatalogOverrides(parsed)
        if (clean) {
          managedAccounts.value = clean.accounts
          managedPackages.value = clean.packages
          hasCustomCatalogOverrides.value = !isMatchingBaselineCatalog(clean.accounts, clean.packages)
          syncPayloadFromManaged()
        }
      }
    } catch {
      // Tetap gunakan baseline resmi bila storage korup
    } finally {
      isCatalogOverridesHydrated.value = true
    }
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

  function saveManagedAccount(
    input: ManagedAccountFormInput,
    editingAccountId?: string | null,
  ): { ok: true; account: MediaAccount } | { ok: false; error: string } {
    hydrateCatalogOverrides()
    const res = validateManagedAccountInput(input, managedAccounts.value, editingAccountId)
    if (!res.ok) return res

    const idx = managedAccounts.value.findIndex((a) => a.id === res.account.id)
    const nextList = [...managedAccounts.value]
    if (idx >= 0) nextList[idx] = res.account
    else nextList.push(res.account)

    managedAccounts.value = nextList
    syncPayloadFromManaged()
    persistOverrides()
    return res
  }

  function toggleAccountActive(accountId: string): boolean {
    hydrateCatalogOverrides()
    const idx = managedAccounts.value.findIndex((a) => a.id === accountId)
    if (idx === -1) return false
    const nextList = [...managedAccounts.value]
    const current = nextList[idx]!
    nextList[idx] = { ...current, isActive: !current.isActive }
    managedAccounts.value = nextList
    syncPayloadFromManaged()
    persistOverrides()
    return true
  }

  function deleteCustomAccount(accountId: string): { ok: true } | { ok: false; error: string } {
    hydrateCatalogOverrides()
    if (isBuiltInAccountId(accountId)) {
      return { ok: false, error: 'Akun resmi bawaan tidak dapat dihapus permanen; gunakan tombol Nonaktifkan.' }
    }
    const nextList = managedAccounts.value.filter((a) => a.id !== accountId)
    if (nextList.length === managedAccounts.value.length) {
      return { ok: false, error: 'Akun tidak ditemukan.' }
    }
    managedAccounts.value = nextList
    syncPayloadFromManaged()
    persistOverrides()
    return { ok: true }
  }

  function saveManagedPackage(
    input: ManagedPackageFormInput,
    editingPackageId?: string | null,
  ): { ok: true; pkg: CatalogPackage } | { ok: false; error: string } {
    hydrateCatalogOverrides()
    const res = validateManagedPackageInput(
      input,
      managedAccounts.value,
      managedPackages.value,
      editingPackageId,
    )
    if (!res.ok) return res

    const idx = managedPackages.value.findIndex((p) => p.id === res.pkg.id)
    const nextList = [...managedPackages.value]
    if (idx >= 0) nextList[idx] = res.pkg
    else nextList.push(res.pkg)

    managedPackages.value = nextList
    syncPayloadFromManaged()
    persistOverrides()
    return res
  }

  function togglePackageActive(packageId: string): boolean {
    hydrateCatalogOverrides()
    const idx = managedPackages.value.findIndex((p) => p.id === packageId)
    if (idx === -1) return false
    const nextList = [...managedPackages.value]
    const current = nextList[idx]!
    nextList[idx] = { ...current, isActive: current.isActive === false }
    managedPackages.value = nextList
    syncPayloadFromManaged()
    persistOverrides()
    return true
  }

  function deleteCustomPackage(packageId: string): { ok: true } | { ok: false; error: string } {
    hydrateCatalogOverrides()
    if (isBuiltInPackageId(packageId)) {
      return { ok: false, error: 'Paket resmi bawaan tidak dapat dihapus permanen; gunakan tombol Nonaktifkan.' }
    }
    const nextList = managedPackages.value.filter((p) => p.id !== packageId)
    if (nextList.length === managedPackages.value.length) {
      return { ok: false, error: 'Paket tidak ditemukan.' }
    }
    managedPackages.value = nextList
    syncPayloadFromManaged()
    persistOverrides()
    return { ok: true }
  }

  function resetCatalogToBaseline() {
    managedAccounts.value = cloneBaselineAccounts()
    managedPackages.value = cloneBaselinePackages()
    hasCustomCatalogOverrides.value = false
    syncPayloadFromManaged()
    if (!import.meta.client) return
    try {
      window.localStorage.removeItem(CATALOG_OVERRIDES_STORAGE_KEY)
    } catch {
      // Abaikan bila storage dibatasi
    }
  }

  async function loadCatalog(
    fetcher?: CatalogFetcher,
    options: { force?: boolean } = {},
  ) {
    if (import.meta.client && clientInFlightLoad && !options.force) {
      return clientInFlightLoad
    }

    const run = async () => {
      if (!fetcher) {
        hydrateCatalogOverrides(true)
        syncPayloadFromManaged()
        return
      }
      catalogState.value = { status: 'loading' }
      try {
        const source = await fetcher()
        managedAccounts.value = [...source.accounts]
        managedPackages.value = [...source.packages]
        syncPayloadFromManaged()
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Gagal memuat katalog layanan Hallopedia. Silakan coba lagi.'
        catalogState.value = { status: 'error', message }
      }
    }

    if (!import.meta.client) return run()

    const task = run().finally(() => {
      if (clientInFlightLoad === task) clientInFlightLoad = null
    })
    clientInFlightLoad = task
    return task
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
    hasCustomCatalogOverrides,
    isCatalogOverridesHydrated,
    hydrateCatalogOverrides,
    saveManagedAccount,
    toggleAccountActive,
    deleteCustomAccount,
    saveManagedPackage,
    togglePackageActive,
    deleteCustomPackage,
    resetCatalogToBaseline,
    loadCatalog,
  }
}
