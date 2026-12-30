import {
  Prisma,
  type ContentFormat,
  type OrderStatus,
  type PrismaClient,
  type ServiceType,
} from '@prisma/client'
import { AppError } from '../domain/errors.js'
import { transitionOrder } from '../domain/order-state-machine.js'
import type {
  AdminCancelOrderInput,
  AdminConfirmScheduleInput,
  AdminPublishOrderInput,
  AdminSchedulesQueryInput,
} from '../validators/post-transaction.validator.js'
import { FULL_ORDER_INCLUDE, mapOrderRowToDto, type FullOrderRow, type OrderRecordDto } from './order-mapper.js'
import { buildDesiredScheduleSlots } from './post-transaction.service.js'

const SCHEDULABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'DP_PAID',
  'PAID',
  'INVOICE_APPROVED',
  'BRIEF_SUBMITTED',
  'SCHEDULED',
])

const EXCLUDED_SCHEDULE_STATUSES: OrderStatus[] = [
  'CANCELLED',
  'EXPIRED',
  'PENDING_PAYMENT',
  'WAITING_INVOICE_APPROVAL',
]

export interface ScheduleConflictDto {
  kind: 'VISIT_TIME_CLASH' | 'ACCOUNT_SLOT_CLASH'
  label: string
  withOrderCodes: string[]
}

export interface AdminScheduleEntryDto {
  id: string
  orderId: string
  orderCode: string
  brandName: string
  customerName: string
  customerWhatsapp: string
  serviceType: ServiceType
  status: 'NEEDS_CONFIRMATION' | 'CONFIRMED' | 'PUBLISHED'
  dateIso: string | null
  timeWita: string | null
  accountHandles: string[]
  contentFormats: ContentFormat[]
  meetingLocation: string | null
  meetingMapsUrl: string | null
  publishedPermalink: string | null
  hasUnsettledDp: boolean
  remainingIdr: number
  totalIdr: number
  conflicts: ScheduleConflictDto[]
}

export interface AdminScheduleKpisDto {
  todayCount: number
  next7DaysCount: number
  unscheduledCount: number
  publishedCount: number
  conflictCount: number
}

function toUtcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`)
}

function toIsoDateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null
}

function getWitaIsoDate(nowMs: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs))
}

function addDaysToIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number)
  if (!y || !m || !d) return baseIso
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)).toISOString().slice(0, 10)
}

/**
 * Pure conflict detector with 1:1 parity to frontend/app/data/admin-schedules.ts (attachScheduleConflicts).
 * Detects VISIT_TIME_CLASH across Visit orders at the same (dateIso, timeWita) and
 * ACCOUNT_SLOT_CLASH across Direct Post orders sharing an account handle at the same (dateIso, timeWita).
 */
export function attachServerScheduleConflicts(
  entries: readonly AdminScheduleEntryDto[],
): AdminScheduleEntryDto[] {
  const active = entries.filter((e) => e.status !== 'PUBLISHED' && e.dateIso && e.timeWita)
  const visitBySlot = new Map<string, AdminScheduleEntryDto[]>()
  const accountBySlot = new Map<string, AdminScheduleEntryDto[]>()

  for (const entry of active) {
    const slotKey = `${entry.dateIso}|${entry.timeWita}`
    if (entry.serviceType === 'VISIT_PRODUCTION') {
      visitBySlot.set(slotKey, [...(visitBySlot.get(slotKey) ?? []), entry])
    } else {
      for (const handle of entry.accountHandles) {
        const key = `${handle.toLowerCase()}|${slotKey}`
        accountBySlot.set(key, [...(accountBySlot.get(key) ?? []), entry])
      }
    }
  }

  return entries.map((entry) => {
    if (entry.status === 'PUBLISHED' || !entry.dateIso || !entry.timeWita) {
      return { ...entry, conflicts: [] }
    }
    const conflicts: ScheduleConflictDto[] = []
    const slotKey = `${entry.dateIso}|${entry.timeWita}`

    if (entry.serviceType === 'VISIT_PRODUCTION') {
      const peers = (visitBySlot.get(slotKey) ?? []).filter((p) => p.orderId !== entry.orderId)
      if (peers.length > 0) {
        conflicts.push({
          kind: 'VISIT_TIME_CLASH',
          label: `Bentrok jadwal tim Visit (${entry.timeWita} WITA) dengan ${peers.map((p) => p.orderCode).join(', ')}`,
          withOrderCodes: peers.map((p) => p.orderCode),
        })
      }
    } else {
      const clashedHandles: string[] = []
      const peerCodes = new Set<string>()
      for (const handle of entry.accountHandles) {
        const peers = (accountBySlot.get(`${handle.toLowerCase()}|${slotKey}`) ?? []).filter(
          (p) => p.orderId !== entry.orderId,
        )
        if (peers.length > 0) {
          clashedHandles.push(handle)
          for (const p of peers) peerCodes.add(p.orderCode)
        }
      }
      if (clashedHandles.length > 0) {
        conflicts.push({
          kind: 'ACCOUNT_SLOT_CLASH',
          label: `Bentrok slot ${clashedHandles.slice(0, 2).join(', ')} (${entry.timeWita} WITA) dengan ${Array.from(peerCodes).join(', ')}`,
          withOrderCodes: Array.from(peerCodes),
        })
      }
    }
    return { ...entry, conflicts }
  })
}

function mapOrderRowToScheduleEntry(order: FullOrderRow): AdminScheduleEntryDto {
  const confirmedSlot =
    order.publicationSchedules.find(
      (s) => (s.status === 'CONFIRMED' || s.status === 'PUBLISHED') && s.scheduledDate,
    ) ?? order.publicationSchedules.find((s) => s.scheduledDate)

  const dateIso =
    toIsoDateOnly(confirmedSlot?.scheduledDate ?? null) ??
    toIsoDateOnly(order.brief?.preferredDate ?? null) ??
    toIsoDateOnly(order.targetPublishDate)
  const timeWita =
    confirmedSlot?.scheduledTimeWita ??
    order.brief?.preferredTimeWita ??
    order.targetPublishTimeWita ??
    null

  const accountHandles = Array.from(
    new Set(
      order.publicationSchedules.length > 0
        ? order.publicationSchedules.map((s) => s.mediaAccount.handle)
        : order.items.flatMap((i) => i.accounts.map((a) => a.accountHandleSnapshot)),
    ),
  )

  const formatSet = new Set<ContentFormat>()
  for (const s of order.publicationSchedules) formatSet.add(s.contentFormat)
  if (formatSet.size === 0) {
    for (const item of order.items) formatSet.add(item.contentFormat)
  }

  const meetingLocation =
    order.serviceType === 'VISIT_PRODUCTION'
      ? (order.brief?.locationAddress?.trim() ||
          order.visitMeetingLocation?.trim() ||
          order.publicationSchedules.find((s) => s.meetingLocation)?.meetingLocation ||
          null)
      : null
  const meetingMapsUrl =
    order.serviceType === 'VISIT_PRODUCTION'
      ? (order.brief?.meetingMapsUrl ?? order.visitMeetingMapsUrl ?? null)
      : null

  const status: AdminScheduleEntryDto['status'] =
    order.status === 'PUBLISHED'
      ? 'PUBLISHED'
      : order.status === 'SCHEDULED'
        ? 'CONFIRMED'
        : 'NEEDS_CONFIRMATION'

  const paidIdr = Math.round(order.paidAmount.toNumber())
  const remainingIdr = Math.round(order.remainingAmount.toNumber())
  const totalIdr = Math.round(order.totalAmount.toNumber())

  return {
    id: `sch-entry-${order.id}`,
    orderId: order.id,
    orderCode: order.orderCode,
    brandName: order.brandName,
    customerName: order.customer.fullName,
    customerWhatsapp: order.contactWhatsapp,
    serviceType: order.serviceType,
    status,
    dateIso,
    timeWita,
    accountHandles,
    contentFormats: Array.from(formatSet),
    meetingLocation,
    meetingMapsUrl,
    publishedPermalink:
      order.publicationSchedules.find((s) => s.publishedPermalink)?.publishedPermalink ?? null,
    hasUnsettledDp: order.paymentScheme === 'DP' && paidIdr > 0 && remainingIdr > 0,
    remainingIdr,
    totalIdr,
    conflicts: [],
  }
}

export class ScheduleService {
  constructor(private readonly prisma: PrismaClient) {}

  async confirmAdminSchedule(
    adminId: string,
    orderId: string,
    input: AdminConfirmScheduleInput,
  ): Promise<OrderRecordDto> {
    const order = await this.loadOrderOr404(orderId)

    if (!SCHEDULABLE_STATUSES.has(order.status)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Jadwal WITA hanya dapat dikunci setelah pembayaran awal (DP/Penuh) atau persetujuan Invoice aktif.',
      )
    }

    const desiredSlots = buildDesiredScheduleSlots(order)
    const targetAccountIds = Array.from(new Set(desiredSlots.map((s) => s.mediaAccountId)))
    const scheduledDate = toUtcDate(input.date)

    // Server-side WITA conflict detection against other active orders
    const conflicts = await this.findCandidateConflicts({
      excludeOrderId: order.id,
      serviceType: order.serviceType,
      accountIds: targetAccountIds,
      scheduledDate,
      timeWita: input.timeWita,
    })

    if (conflicts.length > 0 && !input.force) {
      throw new AppError(
        409,
        'SCHEDULE_CONFLICT',
        conflicts.map((c) => c.label).join(' · '),
        conflicts.map((c) => ({
          field: c.kind,
          message: c.label,
        })),
      )
    }

    const effectiveLocation =
      order.serviceType === 'VISIT_PRODUCTION'
        ? (input.meetingLocation?.trim() ||
            order.brief?.locationAddress?.trim() ||
            order.visitMeetingLocation?.trim() ||
            null)
        : null

    const forceSuffix =
      conflicts.length > 0 && input.force && input.forceReason
        ? ` [Override bentrok oleh Admin: ${input.forceReason}]`
        : ''
    const note = `Jadwal resmi WITA dikonfirmasi Admin untuk ${input.date} · ${input.timeWita} WITA.${forceSuffix}`

    await this.prisma.$transaction(async (tx) => {
      if (order.publicationSchedules.length === 0) {
        await tx.publicationSchedule.createMany({
          data: desiredSlots.map((slot) => ({
            orderId: order.id,
            mediaAccountId: slot.mediaAccountId,
            contentFormat: slot.contentFormat,
            scheduledDate,
            scheduledTimeWita: input.timeWita,
            meetingLocation: effectiveLocation,
            status: 'CONFIRMED',
          })),
        })
      } else {
        await tx.publicationSchedule.updateMany({
          where: {
            orderId: order.id,
            status: { not: 'PUBLISHED' },
          },
          data: {
            scheduledDate,
            scheduledTimeWita: input.timeWita,
            meetingLocation: effectiveLocation,
            status: 'CONFIRMED',
          },
        })
      }

      const orderUpdateData: Prisma.OrderUpdateManyMutationInput = {
        targetPublishDate: scheduledDate,
        targetPublishTimeWita: input.timeWita,
        ...(order.serviceType === 'VISIT_PRODUCTION' && effectiveLocation
          ? { visitMeetingLocation: effectiveLocation }
          : {}),
      }

      if (order.status !== 'SCHEDULED') {
        await transitionOrder(tx, {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'SCHEDULED',
          actorId: adminId,
          actorRole: 'ADMIN',
          note,
          extraData: orderUpdateData,
          systemMessage: {
            text: note,
            readByCustomer: false,
            readByAdmin: true,
          },
        })
      } else {
        const updated = await tx.order.updateMany({
          where: { id: order.id, status: 'SCHEDULED' },
          data: orderUpdateData,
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
            actorId: adminId,
            actorRole: 'ADMIN',
            previousStatus: 'SCHEDULED',
            newStatus: 'SCHEDULED',
            note,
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
              content: note,
              readByCustomer: false,
              readByAdmin: true,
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

    const refreshed = await this.loadOrderOr404(orderId)
    return mapOrderRowToDto(refreshed)
  }

  async publishAdminOrder(
    adminId: string,
    orderId: string,
    input: AdminPublishOrderInput,
  ): Promise<OrderRecordDto> {
    const order = await this.loadOrderOr404(orderId)

    if (!SCHEDULABLE_STATUSES.has(order.status)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Pesanan hanya dapat ditandai Sudah Tayang setelah pembayaran atau Invoice disetujui dan belum ditutup.',
      )
    }

    const desiredSlots = buildDesiredScheduleSlots(order)
    const slotPermalinkMap = new Map<string, string>()

    if (input.slotPermalinks && input.slotPermalinks.length > 0) {
      if (order.publicationSchedules.length === 0) {
        throw new AppError(
          422,
          'SCHEDULE_SLOTS_NOT_READY',
          'Slot jadwal belum terbentuk. Konfirmasi jadwal WITA terlebih dahulu atau kirim 1 tautan utama.',
        )
      }
      const ownedSlotIds = new Set(order.publicationSchedules.map((s) => s.id))
      for (const entry of input.slotPermalinks) {
        if (!ownedSlotIds.has(entry.scheduleId)) {
          throw new AppError(
            422,
            'INVALID_SCHEDULE_SLOT',
            'Terdapat ID slot jadwal yang tidak terdaftar pada pesanan ini.',
          )
        }
        slotPermalinkMap.set(entry.scheduleId, entry.instagramUrl)
      }
      const missingSlots = order.publicationSchedules.filter(
        (slot) => !slotPermalinkMap.has(slot.id) && !input.instagramUrl,
      )
      if (missingSlots.length > 0) {
        throw new AppError(
          422,
          'INCOMPLETE_SLOT_PERMALINKS',
          `Lengkapi tautan bukti tayang Instagram untuk semua akun media (${missingSlots.map((s) => s.mediaAccount.handle).join(', ')}).`,
        )
      }
    }

    const uniqueLinks = new Set<string>()
    if (slotPermalinkMap.size > 0) {
      for (const slot of order.publicationSchedules) {
        const resolved = slotPermalinkMap.get(slot.id) ?? input.instagramUrl
        if (resolved) uniqueLinks.add(resolved)
      }
    } else if (input.instagramUrl) {
      uniqueLinks.add(input.instagramUrl)
    }

    const note =
      uniqueLinks.size > 1
        ? `Kampanye ditandai SUDAH TAYANG oleh Admin pada ${order.publicationSchedules.length} slot akun media dengan bukti Instagram per akun.`
        : `Kampanye ditandai SUDAH TAYANG oleh Admin. Bukti Instagram: ${Array.from(uniqueLinks)[0] ?? input.instagramUrl ?? ''}`

    await this.prisma.$transaction(async (tx) => {
      if (slotPermalinkMap.size > 0) {
        for (const slot of order.publicationSchedules) {
          const url = slotPermalinkMap.get(slot.id) ?? input.instagramUrl!
          await tx.publicationSchedule.update({
            where: { id: slot.id },
            data: {
              status: 'PUBLISHED',
              publishedPermalink: url,
            },
          })
        }
      } else if (order.publicationSchedules.length === 0 && desiredSlots.length > 0) {
        await tx.publicationSchedule.createMany({
          data: desiredSlots.map((slot) => ({
            orderId: order.id,
            mediaAccountId: slot.mediaAccountId,
            contentFormat: slot.contentFormat,
            scheduledDate: order.targetPublishDate,
            scheduledTimeWita: order.targetPublishTimeWita,
            meetingLocation: order.visitMeetingLocation,
            status: 'PUBLISHED',
            publishedPermalink: input.instagramUrl!,
          })),
        })
      } else {
        await tx.publicationSchedule.updateMany({
          where: { orderId: order.id },
          data: {
            status: 'PUBLISHED',
            publishedPermalink: input.instagramUrl!,
          },
        })
      }

      await transitionOrder(tx, {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: 'PUBLISHED',
        actorId: adminId,
        actorRole: 'ADMIN',
        note,
        systemMessage: {
          text: note,
          readByCustomer: false,
          readByAdmin: true,
        },
      })
    })

    const refreshed = await this.loadOrderOr404(orderId)
    return mapOrderRowToDto(refreshed)
  }

  async cancelAdminOrder(
    adminId: string,
    orderId: string,
    input: AdminCancelOrderInput,
  ): Promise<OrderRecordDto> {
    const order = await this.loadOrderOr404(orderId)

    const isCancellable =
      (order.status === 'PENDING_PAYMENT' || order.status === 'WAITING_INVOICE_APPROVAL') &&
      order.paidAmount.equals(0)

    if (!isCancellable) {
      throw new AppError(
        409,
        'CANNOT_CANCEL_ORDER',
        'Admin hanya dapat membatalkan pesanan yang belum memiliki pembayaran terkonfirmasi.',
      )
    }

    const note = `Pesanan dibatalkan oleh Admin. Alasan: ${input.reason}`

    await this.prisma.$transaction(async (tx) => {
      await transitionOrder(tx, {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: 'CANCELLED',
        actorId: adminId,
        actorRole: 'ADMIN',
        note,
        extraWhere: {
          paidAmount: new Prisma.Decimal(0),
        },
        extraData: {
          paymentExpiresAt: null,
        },
        systemMessage: {
          text: note,
          readByCustomer: false,
          readByAdmin: true,
        },
      })

      await tx.payment.updateMany({
        where: { orderId: order.id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      })
    })

    const refreshed = await this.loadOrderOr404(orderId)
    return mapOrderRowToDto(refreshed)
  }

  async listAdminSchedules(
    query: AdminSchedulesQueryInput,
  ): Promise<{ entries: AdminScheduleEntryDto[]; kpis: AdminScheduleKpisDto }> {
    const orders = await this.prisma.order.findMany({
      where: {
        status: { notIn: EXCLUDED_SCHEDULE_STATUSES },
      },
      include: FULL_ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
    })

    const rawEntries = orders.map(mapOrderRowToScheduleEntry)
    const withConflicts = attachServerScheduleConflicts(rawEntries)

    const filtered = withConflicts
      .filter((entry) => {
        if (query.from && (!entry.dateIso || entry.dateIso < query.from)) return false
        if (query.to && (!entry.dateIso || entry.dateIso > query.to)) return false
        return true
      })
      .sort((a, b) => {
        const aKey = a.dateIso ? `${a.dateIso}T${a.timeWita ?? '23:59'}` : '9999-12-31T23:59'
        const bKey = b.dateIso ? `${b.dateIso}T${b.timeWita ?? '23:59'}` : '9999-12-31T23:59'
        return aKey.localeCompare(bKey)
      })

    const todayWita = getWitaIsoDate()
    const sevenDaysAhead = addDaysToIso(todayWita, 6)
    let todayCount = 0
    let next7DaysCount = 0
    let unscheduledCount = 0
    let publishedCount = 0
    let conflictCount = 0

    for (const entry of filtered) {
      if (entry.conflicts.length > 0) conflictCount += 1
      if (entry.status === 'PUBLISHED') {
        publishedCount += 1
        continue
      }
      if (entry.status === 'NEEDS_CONFIRMATION') unscheduledCount += 1
      if (entry.dateIso === todayWita) todayCount += 1
      if (entry.dateIso && entry.dateIso >= todayWita && entry.dateIso <= sevenDaysAhead) {
        next7DaysCount += 1
      }
    }

    return {
      entries: filtered,
      kpis: {
        todayCount,
        next7DaysCount,
        unscheduledCount,
        publishedCount,
        conflictCount,
      },
    }
  }

  private async findCandidateConflicts(params: {
    excludeOrderId: string
    serviceType: ServiceType
    accountIds: string[]
    scheduledDate: Date
    timeWita: string
  }): Promise<ScheduleConflictDto[]> {
    const peerOrders = await this.prisma.order.findMany({
      where: {
        id: { not: params.excludeOrderId },
        status: { in: ['DP_PAID', 'PAID', 'INVOICE_APPROVED', 'BRIEF_SUBMITTED', 'SCHEDULED'] },
        serviceType: params.serviceType,
        publicationSchedules: {
          some: {
            scheduledDate: params.scheduledDate,
            scheduledTimeWita: params.timeWita,
            status: { not: 'PUBLISHED' },
            ...(params.serviceType === 'DIRECT_POST' && params.accountIds.length > 0
              ? { mediaAccountId: { in: params.accountIds } }
              : {}),
          },
        },
      },
      select: {
        orderCode: true,
        publicationSchedules: {
          where: {
            scheduledDate: params.scheduledDate,
            scheduledTimeWita: params.timeWita,
            status: { not: 'PUBLISHED' },
          },
          select: {
            mediaAccountId: true,
            mediaAccount: { select: { handle: true } },
          },
        },
      },
    })

    if (peerOrders.length === 0) return []

    if (params.serviceType === 'VISIT_PRODUCTION') {
      const codes = peerOrders.map((p) => p.orderCode)
      return [
        {
          kind: 'VISIT_TIME_CLASH',
          label: `Bentrok jadwal tim Visit (${params.timeWita} WITA) dengan ${codes.join(', ')}`,
          withOrderCodes: codes,
        },
      ]
    }

    const targetAccountSet = new Set(params.accountIds)
    const clashedHandles = new Set<string>()
    const peerCodes = new Set<string>()

    for (const peer of peerOrders) {
      for (const slot of peer.publicationSchedules) {
        if (targetAccountSet.has(slot.mediaAccountId)) {
          clashedHandles.add(slot.mediaAccount.handle)
          peerCodes.add(peer.orderCode)
        }
      }
    }

    if (clashedHandles.size === 0) return []

    return [
      {
        kind: 'ACCOUNT_SLOT_CLASH',
        label: `Bentrok slot ${Array.from(clashedHandles).slice(0, 2).join(', ')} (${params.timeWita} WITA) dengan ${Array.from(peerCodes).join(', ')}`,
        withOrderCodes: Array.from(peerCodes),
      },
    ]
  }

  private async loadOrderOr404(orderId: string): Promise<FullOrderRow> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: FULL_ORDER_INCLUDE,
    })
    if (!order) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }
    return order
  }
}
