import { buildContentDisposition } from '../adapters/storage.adapter.js'
import { AppError, asyncHandler, sendSuccess } from '../domain/errors.js'
import { extractUploadedFiles } from '../middlewares/upload.middleware.js'
import type { AdminAnalyticsService } from '../services/admin-analytics.service.js'
import type { PostTransactionService } from '../services/post-transaction.service.js'
import type { ScheduleService } from '../services/schedule.service.js'
import type { UuidParamInput } from '../validators/catalog.validator.js'
import {
  CreateDriveMaterialSchema,
  type AdminAnalyticsQueryInput,
  type AdminCancelOrderInput,
  type AdminConfirmScheduleInput,
  type AdminPublishOrderInput,
  type AdminSchedulesQueryInput,
  type MaterialUrlQueryInput,
  type OrderMaterialParamInput,
  type SubmitOrderBriefInput,
} from '../validators/post-transaction.validator.js'

export function createPostTransactionController(deps: {
  postTransactionService: PostTransactionService
  scheduleService: ScheduleService
  adminAnalyticsService: AdminAnalyticsService
}) {
  return {
    submitCustomerBrief: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as SubmitOrderBriefInput
      const updatedOrder = await deps.postTransactionService.submitCustomerBrief(
        req.user.id,
        id,
        input,
      )
      sendSuccess(res, 200, 'Brief dan jadwal pesanan berhasil disimpan.', updatedOrder)
    }),

    createCustomerMaterial: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput

      if (req.is('multipart/form-data')) {
        const uploadedFiles = extractUploadedFiles(req)
        const rawLabel =
          req.body && typeof (req.body as Record<string, unknown>).label === 'string'
            ? ((req.body as Record<string, unknown>).label as string)
            : undefined
        const result = await deps.postTransactionService.uploadFileMaterials(
          req.user.id,
          id,
          uploadedFiles,
          rawLabel,
        )
        sendSuccess(res, 201, 'Berkas materi kampanye berhasil diunggah.', result)
        return
      }

      const input = CreateDriveMaterialSchema.parse(req.body)
      const result = await deps.postTransactionService.addDriveMaterial(req.user.id, id, input)
      sendSuccess(res, 201, 'Tautan Google Drive materi berhasil ditambahkan.', result)
    }),

    deleteCustomerMaterial: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id, materialId } = req.params as OrderMaterialParamInput
      const updatedOrder = await deps.postTransactionService.deleteCustomerMaterial(
        req.user.id,
        id,
        materialId,
      )
      sendSuccess(res, 200, 'Lampiran materi berhasil dihapus.', updatedOrder)
    }),

    getMaterialUrl: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const { id, materialId } = req.params as OrderMaterialParamInput
      const query = req.query as unknown as MaterialUrlQueryInput
      const requestedDisposition = query.disposition ?? 'attachment'
      const result = await deps.postTransactionService.getMaterialAccess(
        { id: req.user.id, role: req.user.role },
        id,
        materialId,
        requestedDisposition,
      )

      if (result.kind === 'GOOGLE_DRIVE') {
        sendSuccess(res, 200, 'Tautan Google Drive materi berhasil diambil.', result)
        return
      }

      if (result.access.mode === 'redirect') {
        if (query.download === '1') {
          res.setHeader('Cache-Control', 'private, no-store')
          res.redirect(302, result.access.url)
          return
        }
        sendSuccess(res, 200, 'Tautan akses aman Backblaze B2 berhasil dibuat.', {
          kind: 'UPLOADED_FILE',
          url: result.access.url,
          expiresInSeconds: result.access.expiresInSeconds,
          filename: result.filename,
          mimeType: result.mimeType,
          disposition: result.disposition,
          driver: result.driver,
        })
        return
      }

      if (query.download === '1') {
        res.setHeader('Content-Type', result.access.contentType)
        res.setHeader(
          'Content-Disposition',
          buildContentDisposition(result.access.filename, result.disposition),
        )
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Cache-Control', 'private, no-store')
        res.status(200).send(result.access.buffer)
        return
      }

      sendSuccess(res, 200, 'Tautan akses berkas materi berhasil disiapkan.', {
        kind: 'UPLOADED_FILE',
        url: `/api/orders/${encodeURIComponent(id)}/materials/${encodeURIComponent(materialId)}/url?download=1&disposition=${result.disposition}`,
        expiresInSeconds: 300,
        filename: result.filename,
        mimeType: result.mimeType,
        disposition: result.disposition,
        driver: result.driver,
      })
    }),

    confirmAdminSchedule: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as AdminConfirmScheduleInput
      const updatedOrder = await deps.scheduleService.confirmAdminSchedule(req.user.id, id, input)
      sendSuccess(res, 200, 'Jadwal resmi WITA pesanan berhasil dikonfirmasi.', updatedOrder)
    }),

    publishAdminOrder: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as AdminPublishOrderInput
      const updatedOrder = await deps.scheduleService.publishAdminOrder(req.user.id, id, input)
      sendSuccess(res, 200, 'Pesanan berhasil ditandai Sudah Tayang.', updatedOrder)
    }),

    cancelAdminOrder: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as AdminCancelOrderInput
      const updatedOrder = await deps.scheduleService.cancelAdminOrder(req.user.id, id, input)
      sendSuccess(res, 200, 'Pesanan berhasil dibatalkan oleh Admin.', updatedOrder)
    }),

    listAdminSchedules: asyncHandler(async (req, res) => {
      const query = req.query as unknown as AdminSchedulesQueryInput
      const result = await deps.scheduleService.listAdminSchedules(query)
      sendSuccess(res, 200, 'Agenda jadwal WITA Admin berhasil dimuat.', result)
    }),

    getAdminAnalytics: asyncHandler(async (req, res) => {
      const query = req.query as unknown as AdminAnalyticsQueryInput
      const summary = await deps.adminAnalyticsService.getAnalytics(query)
      sendSuccess(res, 200, 'Ringkasan analitik operasional Admin berhasil dimuat.', summary)
    }),
  }
}
