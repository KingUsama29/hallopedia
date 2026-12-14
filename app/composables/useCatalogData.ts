import { computed } from 'vue'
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

function buildPayloadFromLists(
  rawAccounts: readonly MediaAccount[],
  rawPackages: readonly CatalogPackage[],
): CatalogPayload {
  const activeAccounts = rawAccounts.filter((account) => account.isActive)
  const sellableAccounts = getSellableAccounts(activeAccounts)
  const activeIds = new Set(activeAccounts.map((account) => account.id))

  const packages = rawPackages.map((pkg) => ({
    ...pkg,
    includedAccountIds: pkg.includedAccountIds.filter((id) => activeIds.has(id)),
  }))

  return {
    accounts: activeAccounts,
    sellableAccounts,
    packages,
    regionGroups: buildRegionGroups(activeAccounts),
    sellableRegionGroups: buildRegionGroups(activeAccounts, { sellableOnly: true }),
  }
}

function createLocalCatalogPayload(): CatalogPayload {
  return buildPayloadFromLists(MEDIA_ACCOUNTS, CATALOG_PACKAGES)
}

let clientInFlightLoad: Promise<void> | null = null

export function useCatalogData() {
  const catalogState = useState<AsyncViewState<CatalogPayload>>(
    'hallopedia:catalog-data',
    () => ({
      status: 'success',
      data: createLocalCatalogPayload(),
    }),
  )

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

  async function loadCatalog(
    fetcher?: CatalogFetcher,
    options: { force?: boolean } = {},
  ) {
    if (import.meta.client && clientInFlightLoad && !options.force) {
      return clientInFlightLoad
    }

    const run = async () => {
      catalogState.value = { status: 'loading' }
      try {
        const source = fetcher
          ? await fetcher()
          : { accounts: MEDIA_ACCOUNTS, packages: CATALOG_PACKAGES }
        catalogState.value = {
          status: 'success',
          data: buildPayloadFromLists(source.accounts, source.packages),
        }
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Gagal memuat katalog layanan Hallopedia. Silakan coba lagi.'
        catalogState.value = { status: 'error', message }
      }
    }

    if (!import.meta.client) {
      return run()
    }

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
    loadCatalog,
  }
}
