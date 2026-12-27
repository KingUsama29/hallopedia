import { asyncHandler, sendSuccess } from '../domain/errors.js'
import type { CatalogService } from '../services/catalog.service.js'
import type {
  CreateMediaAccountInput,
  UpdateMediaAccountInput,
  UpdateMediaAccountStatusInput,
  UpdatePackageStatusInput,
  UpsertPackageInput,
  UuidParamInput,
} from '../validators/catalog.validator.js'

export function createCatalogController(catalogService: CatalogService) {
  return {
    getPublicCatalog: asyncHandler(async (_req, res) => {
      const catalog = await catalogService.getPublicCatalog()
      res.setHeader('Cache-Control', 'public, max-age=60')
      sendSuccess(res, 200, 'Katalog resmi Hallopedia berhasil dimuat.', catalog)
    }),

    listAdminMediaAccounts: asyncHandler(async (_req, res) => {
      const accounts = await catalogService.listAdminMediaAccounts()
      sendSuccess(res, 200, 'Daftar seluruh akun media berhasil dimuat.', accounts)
    }),

    createMediaAccount: asyncHandler(async (req, res) => {
      const input = req.body as CreateMediaAccountInput
      const account = await catalogService.createMediaAccount(input)
      sendSuccess(res, 201, 'Akun media baru berhasil ditambahkan ke katalog.', account)
    }),

    updateMediaAccount: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const input = req.body as UpdateMediaAccountInput
      const account = await catalogService.updateMediaAccount(id, input)
      sendSuccess(res, 200, 'Perubahan akun media berhasil disimpan.', account)
    }),

    updateMediaAccountStatus: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const input = req.body as UpdateMediaAccountStatusInput
      const account = await catalogService.updateMediaAccountStatus(id, input)
      sendSuccess(res, 200, 'Status akun media berhasil diperbarui.', account)
    }),

    deleteMediaAccount: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const result = await catalogService.deleteMediaAccount(id)
      sendSuccess(res, 200, 'Akun media kustom berhasil dihapus permanen.', result)
    }),

    listAdminPackages: asyncHandler(async (_req, res) => {
      const packages = await catalogService.listAdminPackages()
      sendSuccess(res, 200, 'Daftar seluruh paket layanan berhasil dimuat.', packages)
    }),

    createPackage: asyncHandler(async (req, res) => {
      const input = req.body as UpsertPackageInput
      const pkg = await catalogService.createPackage(input)
      sendSuccess(res, 201, 'Paket layanan baru berhasil ditambahkan ke katalog.', pkg)
    }),

    updatePackage: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const input = req.body as UpsertPackageInput
      const pkg = await catalogService.updatePackage(id, input)
      sendSuccess(res, 200, 'Perubahan paket layanan berhasil disimpan.', pkg)
    }),

    updatePackageStatus: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const input = req.body as UpdatePackageStatusInput
      const pkg = await catalogService.updatePackageStatus(id, input)
      sendSuccess(res, 200, 'Status paket layanan berhasil diperbarui.', pkg)
    }),

    deletePackage: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const result = await catalogService.deletePackage(id)
      sendSuccess(res, 200, 'Paket layanan kustom berhasil dihapus permanen.', result)
    }),
  }
}
