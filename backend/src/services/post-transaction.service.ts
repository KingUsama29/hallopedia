import { randomUUID } from 'node:crypto'
import type { OrderStatus, Prisma, PrismaClient } from '@prisma/client'
import type {
  ContentDispositionMode,
  StorageAccessResult,
  StorageAdapter,
} from '../adapters/storage.adapter.js'
import { AppError } from '../domain/errors.js'
import {
  detectAllowedFileMagic,
  MAX_MATERIAL_FILES_PER_UPLOAD,
  MAX_MATERIALS_PER_ORDER,
  sanitizeDisplayFilename,
} from '../domain/file-magic.js'
import { transitionOrder } from '../domain/order-state-machine.js'
import type {
  CreateDriveMaterialInput,
  SubmitOrderBriefInput,
} from '../validators/post-transaction.validator.js'
import { FULL_ORDER_INCLUDE, mapOrderRowToDto, type FullOrderRow, type OrderRecordDto } from './order-mapper.js'

const BRIEF_MUTABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'DP_PAID',
  'PAID',
  'INVOICE_APPROVED',
  'BRIEF_SUBMITTED',
  'SCHEDULED',
])

const MATERIAL_DELETABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'DP_PAID',
  'PAID',
  'INVOICE_APPROVED',
  'BRIEF_SUBMITTED',
])

// Strictly allow inline display only for magic-byte-verified raster images (never PDF/SVG/HTML)
const INLINE_SAFE_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

export interface MaterialUploadResultDto {
  materials: OrderRecordDto['materials']
  order: OrderRecordDto
}

export type MaterialAccessLookupResult =
  | {
      kind: 'GOOGLE_DRIVE'
      url: string
      filename: string
      mimeType: null
      expiresInSeconds: null
      driver: 'external'
    }
  | {
      kind: 'UPLOADED_FILE'
      access: StorageAccessResult
      filename: string
      mimeType: string
      disposition: ContentDispositionMode
      driver: StorageAdapter['driver']
    }

function toUtcDateOrNull(isoDate: string | null | undefined): Date | null {
  if (!isoDate) return null
  return new Date(`${isoDate}T00:00:00.000Z`)
}

function toIsoDateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null
}

function formatReadableBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function buildDesiredScheduleSlots(order: FullOrderRow): Array<{
  mediaAccountId: string
  contentFormat: FullOrderRow['items'][number]['contentFormat']
}> {
  return order.items.flatMap((item) =>
    item.accounts.map((acc) => ({
      mediaAccountId: acc.mediaAccountId,
      contentFormat: item.contentFormat,
    })),
  )
}

export class PostTransactionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageAdapter,
  ) {}

  async submitCustomerBrief(
    customerId: string,
    orderId: string,
    input: SubmitOrderBriefInput,
  ): Promise<OrderRecordDto> {
    const order = await this.loadOwnedOrderOr404(customerId, orderId)
    this.assertOrderOpenForBrief(order.status)

    if (input.serviceType !== order.serviceType) {
      throw new AppError(
        422,
        'SERVICE_TYPE_MISMATCH',
        `Format brief harus sesuai tipe layanan pesanan (${order.serviceType}).`,
      )
    }

    const prevDate = toIsoDateOnly(order.brief?.preferredDate ?? order.targetPublishDate) ?? ''
    const prevTime = (order.brief?.preferredTimeWita ?? order.targetPublishTimeWita ?? '').trim()
    const prevLocation = (order.brief?.locationAddress ?? order.visitMeetingLocation ?? '').trim()

    const nextDateIso =
      input.serviceType === 'VISIT_PRODUCTION'
        ? input.preferredVisitDate
        : (input.preferredPublishDate ?? null)
    const nextTimeWita =
      input.serviceType === 'VISIT_PRODUCTION'
        ? input.preferredVisitTimeWita
        : (input.preferredPublishTimeWita ?? null)
    const nextLocation =
      input.serviceType === 'VISIT_PRODUCTION' ? input.locationAddress : null
    const nextMapsUrl =
      input.serviceType === 'VISIT_PRODUCTION' ? (input.meetingMapsUrl ?? null) : null
    const nextVisitSlot =
      input.serviceType === 'VISIT_PRODUCTION'
        ? `${input.preferredVisitDate} · ${input.preferredVisitTimeWita} WITA`
        : null

    const scheduleChanged =
      (nextDateIso ?? '') !== prevDate ||
      (nextTimeWita ?? '') !== prevTime ||
      (input.serviceType === 'VISIT_PRODUCTION' && (nextLocation ?? '') !== prevLocation)

    const preserveConfirmed = order.status === 'SCHEDULED' && !scheduleChanged
    const nextStatus: OrderStatus = preserveConfirmed ? 'SCHEDULED' : 'BRIEF_SUBMITTED'

    const baseLogNote =
      input.serviceType === 'VISIT_PRODUCTION'
        ? `Brief Visit & janji pertemuan tim produksi tersimpan untuk ${nextVisitSlot} di ${input.locationAddress}.`
        : nextDateIso
          ? `Brief publikasi langsung tersimpan untuk target ${nextDateIso}${nextTimeWita ? ` · ${nextTimeWita} WITA` : ''}.`
          : 'Brief publikasi langsung tersimpan; menunggu konfirmasi slot tayang WITA dari Admin.'

    const finalNote =
      order.status === 'SCHEDULED' && scheduleChanged
        ? `${baseLogNote} Perubahan jadwal oleh pelanggan — menunggu konfirmasi ulang Admin.`
        : baseLogNote

    const nextUtcDate = toUtcDateOrNull(nextDateIso)

    await this.prisma.$transaction(async (tx) => {
      const briefData =
        input.serviceType === 'VISIT_PRODUCTION'
          ? {
              serviceType: 'VISIT_PRODUCTION' as const,
              caption: null,
              mentionHandles: null,
              ctaLink: null,
              preferredDate: nextUtcDate,
              preferredTimeWita: nextTimeWita,
              preferredVisitSlot: nextVisitSlot,
              locationAddress: input.locationAddress,
              meetingMapsUrl: nextMapsUrl,
              picName: input.picName,
              picPhone: input.picPhone,
              notes: input.keyHighlights,
            }
          : {
              serviceType: 'DIRECT_POST' as const,
              caption: input.caption,
              mentionHandles: input.mentionHandles,
              ctaLink: input.ctaLink ?? null,
              preferredDate: nextUtcDate,
              preferredTimeWita: nextTimeWita,
              preferredVisitSlot: null,
              locationAddress: null,
              meetingMapsUrl: null,
              picName: null,
              picPhone: null,
              notes: input.notes,
            }

      await tx.orderBrief.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          ...briefData,
        },
        update: briefData,
      })

      await this.syncPlannedSchedulesInTx(tx, order, {
        scheduledDate: nextUtcDate,
        scheduledTimeWita: nextTimeWita,
        meetingLocation: nextLocation,
        preserveConfirmed,
      })

      const orderScheduleSyncData: Prisma.OrderUpdateManyMutationInput = {
        targetPublishDate: nextUtcDate,
        targetPublishTimeWita: nextTimeWita,
        ...(input.serviceType === 'VISIT_PRODUCTION'
          ? {
              visitMeetingLocation: nextLocation,
              visitMeetingMapsUrl: nextMapsUrl,
            }
          : {}),
      }

      if (order.status !== nextStatus) {
        await transitionOrder(tx, {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: nextStatus,
          actorId: customerId,
          actorRole: 'CUSTOMER',
          note: finalNote,
          extraWhere: { customerId },
          extraData: orderScheduleSyncData,
          systemMessage: {
            text: finalNote,
            readByCustomer: true,
            readByAdmin: false,
          },
        })
      } else {
        const updated = await tx.order.updateMany({
          where: { id: order.id, customerId, status: order.status },
          data: orderScheduleSyncData,
        })
        if (updated.count !== 1) {
          throw new AppError(
            409,
            'CONCURRENT_STATE_CONFLICT',
            'Status pesanan berubah secara bersamaan. Muat ulang halaman.',
          )
        }
        await tx.orderStatusLog.create({
          data: {
            orderId: order.id,
            actorId: customerId,
            actorRole: 'CUSTOMER',
            previousStatus: order.status,
            newStatus: nextStatus,
            note: finalNote,
          },
        })
        const conv = await tx.conversation.findUnique({
          where: { orderId: order.id },
          select: { id: true },
        })
        if (conv) {
          const sentAt = new Date()
          await tx.message.create({
            data: {
              conversationId: conv.id,
              senderId: null,
              senderRole: 'SYSTEM',
              content: finalNote,
              readByCustomer: true,
              readByAdmin: false,
              createdAt: sentAt,
            },
          })
          await tx.conversation.update({
            where: { id: conv.id },
            data: { lastMessageAt: sentAt },
          })
        }
      }
    })

    const updatedOrder = await this.loadOwnedOrderOr404(customerId, orderId)
    return mapOrderRowToDto(updatedOrder)
  }

  async addDriveMaterial(
    customerId: string,
    orderId: string,
    input: CreateDriveMaterialInput,
  ): Promise<MaterialUploadResultDto> {
    const order = await this.loadOwnedOrderOr404(customerId, orderId)
    this.assertOrderOpenForBrief(order.status)

    if (order.materials.length >= MAX_MATERIALS_PER_ORDER) {
      throw new AppError(
        422,
        'MATERIAL_LIMIT_EXCEEDED',
        `Maksimal ${MAX_MATERIALS_PER_ORDER} lampiran materi per pesanan.`,
      )
    }

    const created = await this.prisma.orderMaterial.create({
      data: {
        orderId: order.id,
        kind: 'GOOGLE_DRIVE',
        label: input.label,
        urlOrFileName: input.url,
        storagePath: null,
        mimeType: null,
        fileSize: null,
      },
    })

    const updatedOrder = await this.loadOwnedOrderOr404(customerId, orderId)
    const dto = mapOrderRowToDto(updatedOrder)
    const createdDto = dto.materials.filter((m) => m.id === created.id)
    return { materials: createdDto, order: dto }
  }

  async uploadFileMaterials(
    customerId: string,
    orderId: string,
    files: Express.Multer.File[],
    customLabel?: string,
  ): Promise<MaterialUploadResultDto> {
    if (files.length === 0) {
      throw new AppError(400, 'NO_FILES_UPLOADED', 'Pilih minimal 1 berkas (JPG, PNG, WEBP, atau PDF) untuk diunggah.')
    }
    if (files.length > MAX_MATERIAL_FILES_PER_UPLOAD) {
      throw new AppError(
        400,
        'TOO_MANY_FILES',
        `Maksimal ${MAX_MATERIAL_FILES_PER_UPLOAD} berkas dalam satu kali unggahan.`,
      )
    }

    const order = await this.loadOwnedOrderOr404(customerId, orderId)
    this.assertOrderOpenForBrief(order.status)

    if (order.materials.length + files.length > MAX_MATERIALS_PER_ORDER) {
      throw new AppError(
        422,
        'MATERIAL_LIMIT_EXCEEDED',
        `Total lampiran materi melebihi batas maksimal ${MAX_MATERIALS_PER_ORDER} berkas per pesanan.`,
      )
    }

    // Step 1: Validate magic bytes for ALL files BEFORE writing a single byte to storage (fail-fast 415)
    const validatedFiles = files.map((file) => {
      const detected = detectAllowedFileMagic(file.buffer)
      if (!detected) {
        throw new AppError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          `Format berkas "${sanitizeDisplayFilename(file.originalname || 'file', '')}" tidak diizinkan. Hanya file JPG, PNG, WEBP, dan PDF asli yang diperbolehkan.`,
        )
      }
      const displayFilename = sanitizeDisplayFilename(file.originalname || '', detected.extension)
      const labelBase = customLabel?.trim()
      const label =
        labelBase && files.length === 1
          ? labelBase.slice(0, 120)
          : `Berkas Aset (${formatReadableBytes(file.buffer.length)})`
      const storageKey = `orders/${order.id}/${randomUUID()}${detected.extension}`
      return {
        buffer: file.buffer,
        detected,
        displayFilename,
        label,
        storageKey,
      }
    })

    // Step 2: Upload verified blobs to StorageAdapter (B2 private bucket or local fallback)
    const uploadedKeys: string[] = []
    try {
      for (const item of validatedFiles) {
        await this.storage.uploadObject({
          key: item.storageKey,
          body: item.buffer,
          contentType: item.detected.mimeType,
        })
        uploadedKeys.push(item.storageKey)
      }

      // Step 3: Persist DB rows atomically
      const createdIds = await this.prisma.$transaction(async (tx) => {
        const ids: string[] = []
        for (const item of validatedFiles) {
          const row = await tx.orderMaterial.create({
            data: {
              orderId: order.id,
              kind: 'UPLOADED_FILE',
              label: item.label,
              urlOrFileName: item.displayFilename,
              storagePath: item.storageKey,
              mimeType: item.detected.mimeType,
              fileSize: item.buffer.length,
            },
            select: { id: true },
          })
          ids.push(row.id)
        }
        return ids
      })

      const updatedOrder = await this.loadOwnedOrderOr404(customerId, orderId)
      const dto = mapOrderRowToDto(updatedOrder)
      const createdSet = new Set(createdIds)
      return {
        materials: dto.materials.filter((m) => createdSet.has(m.id)),
        order: dto,
      }
    } catch (error) {
      // Best-effort cleanup of already uploaded blobs if a subsequent upload or DB write failed
      await Promise.allSettled(uploadedKeys.map((key) => this.storage.deleteObject(key)))
      throw error
    }
  }

  async deleteCustomerMaterial(
    customerId: string,
    orderId: string,
    materialId: string,
  ): Promise<OrderRecordDto> {
    const order = await this.loadOwnedOrderOr404(customerId, orderId)

    if (!MATERIAL_DELETABLE_STATUSES.has(order.status)) {
      throw new AppError(
        409,
        'MATERIAL_DELETE_LOCKED',
        'Materi tidak dapat dihapus setelah jadwal dikonfirmasi atau pesanan ditutup.',
      )
    }

    const material = order.materials.find((m) => m.id === materialId)
    if (!material) {
      throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Lampiran materi tidak ditemukan pada pesanan ini.')
    }

    const deleted = await this.prisma.orderMaterial.deleteMany({
      where: {
        id: material.id,
        orderId: order.id,
        order: {
          customerId,
          status: { in: Array.from(MATERIAL_DELETABLE_STATUSES) },
        },
      },
    })

    if (deleted.count !== 1) {
      throw new AppError(
        409,
        'MATERIAL_DELETE_LOCKED',
        'Materi tidak dapat dihapus karena status pesanan berubah secara bersamaan.',
      )
    }

    if (material.storagePath) {
      await this.storage.deleteObject(material.storagePath)
    }

    const updatedOrder = await this.loadOwnedOrderOr404(customerId, orderId)
    return mapOrderRowToDto(updatedOrder)
  }

  async getMaterialAccess(
    actor: { id: string; role: 'CUSTOMER' | 'ADMIN' },
    orderId: string,
    materialId: string,
    requestedDisposition: ContentDispositionMode = 'attachment',
  ): Promise<MaterialAccessLookupResult> {
    const material = await this.prisma.orderMaterial.findFirst({
      where: {
        id: materialId,
        orderId,
        ...(actor.role === 'CUSTOMER' ? { order: { customerId: actor.id } } : {}),
      },
    })

    if (!material) {
      throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Lampiran materi tidak ditemukan.')
    }

    if (material.kind === 'GOOGLE_DRIVE') {
      return {
        kind: 'GOOGLE_DRIVE',
        url: material.urlOrFileName,
        filename: material.label,
        mimeType: null,
        expiresInSeconds: null,
        driver: 'external',
      }
    }

    if (!material.storagePath) {
      throw new AppError(
        404,
        'MATERIAL_FILE_NOT_FOUND',
        'Berkas fisik materi belum tersimpan di penyimpanan server.',
      )
    }

    const contentType = material.mimeType ?? 'application/octet-stream'
    const effectiveDisposition: ContentDispositionMode =
      requestedDisposition === 'inline' && INLINE_SAFE_IMAGE_MIME_TYPES.has(contentType)
        ? 'inline'
        : 'attachment'
    const access = await this.storage.getAccessUrlOrStream({
      key: material.storagePath,
      downloadFilename: material.urlOrFileName,
      contentType,
      disposition: effectiveDisposition,
      expiresInSeconds: 300,
    })

    return {
      kind: 'UPLOADED_FILE',
      access,
      filename: material.urlOrFileName,
      mimeType: contentType,
      disposition: effectiveDisposition,
      driver: this.storage.driver,
    }
  }

  private assertOrderOpenForBrief(status: OrderStatus): void {
    if (status === 'PENDING_PAYMENT' || status === 'WAITING_INVOICE_APPROVAL') {
      throw new AppError(
        409,
        'BRIEF_PAYMENT_REQUIRED',
        'Selesaikan pembayaran awal (DP 50% / Penuh) atau tunggu persetujuan Invoice sebelum mengisi brief dan mengunggah materi.',
      )
    }
    if (!BRIEF_MUTABLE_STATUSES.has(status)) {
      throw new AppError(
        409,
        'BRIEF_LOCKED',
        'Pesanan yang sudah tayang, dibatalkan, atau kedaluwarsa tidak dapat diubah brief atau materinya.',
      )
    }
  }

  private async loadOwnedOrderOr404(customerId: string, orderId: string): Promise<FullOrderRow> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: FULL_ORDER_INCLUDE,
    })
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }
    return order
  }

  private async syncPlannedSchedulesInTx(
    tx: Prisma.TransactionClient,
    order: FullOrderRow,
    params: {
      scheduledDate: Date | null
      scheduledTimeWita: string | null
      meetingLocation: string | null
      preserveConfirmed: boolean
    },
  ): Promise<void> {
    const desiredSlots = buildDesiredScheduleSlots(order)
    if (desiredSlots.length === 0) return

    if (order.publicationSchedules.length === 0) {
      await tx.publicationSchedule.createMany({
        data: desiredSlots.map((slot) => ({
          orderId: order.id,
          mediaAccountId: slot.mediaAccountId,
          contentFormat: slot.contentFormat,
          scheduledDate: params.scheduledDate,
          scheduledTimeWita: params.scheduledTimeWita,
          meetingLocation: params.meetingLocation,
          status: 'PLANNED',
        })),
      })
      return
    }

    await tx.publicationSchedule.updateMany({
      where: {
        orderId: order.id,
        status: { not: 'PUBLISHED' },
      },
      data: {
        scheduledDate: params.scheduledDate,
        scheduledTimeWita: params.scheduledTimeWita,
        meetingLocation: params.meetingLocation,
        ...(params.preserveConfirmed ? {} : { status: 'PLANNED' }),
      },
    })
  }
}

