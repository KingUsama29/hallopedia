import type {
  ActorRole,
  ContentFormat,
  ConversationStatus,
  InvoiceApprovalStatus,
  MaterialKind,
  OrderItemKind,
  OrderStatus,
  PackagePricingStrategy,
  PaymentChannel,
  PaymentPurpose,
  PaymentScheme,
  PaymentStatus,
  Prisma,
  PublicationStyle,
  ScheduleStatus,
  ServiceType,
} from '@prisma/client'
import { calculatePayNowDecimal } from './order-pricing.service.js'

export const PUBLISHED_CHAT_GRACE_HOURS = 72
export const PUBLISHED_CHAT_GRACE_MS = PUBLISHED_CHAT_GRACE_HOURS * 60 * 60 * 1000

export function resolveOrderChatWindow(params: {
  status: OrderStatus
  conversationStatus?: ConversationStatus | null
  publishedAt?: Date | null
  updatedAt: Date
  nowMs?: number
}): {
  publishedAt: string | null
  chatClosesAt: string | null
  chatLocked: boolean
} {
  const nowMs = params.nowMs ?? Date.now()
  if (
    params.status === 'CANCELLED' ||
    params.status === 'EXPIRED' ||
    params.conversationStatus === 'CLOSED'
  ) {
    return {
      publishedAt: params.status === 'PUBLISHED' ? (params.publishedAt ?? params.updatedAt).toISOString() : null,
      chatClosesAt: null,
      chatLocked: true,
    }
  }
  if (params.status === 'PUBLISHED') {
    const pubDate = params.publishedAt ?? params.updatedAt
    const closesMs = pubDate.getTime() + PUBLISHED_CHAT_GRACE_MS
    return {
      publishedAt: pubDate.toISOString(),
      chatClosesAt: new Date(closesMs).toISOString(),
      chatLocked: nowMs >= closesMs,
    }
  }
  return {
    publishedAt: null,
    chatClosesAt: null,
    chatLocked: false,
  }
}

export const FULL_ORDER_INCLUDE = {
  customer: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
  items: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      package: {
        select: { id: true, sku: true },
      },
      accounts: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          mediaAccount: {
            select: { monogram: true, logoPath: true },
          },
        },
      },
    },
  },
  payments: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      paymentPurpose: true,
      status: true,
      channel: true,
      paidAt: true,
      reconciliationFlag: true,
    },
  },
  statusLogs: {
    orderBy: { createdAt: 'desc' as const },
  },
  brief: true,
  materials: {
    orderBy: { createdAt: 'asc' as const },
  },
  publicationSchedules: {
    orderBy: [{ scheduledDate: 'asc' as const }, { createdAt: 'asc' as const }],
    include: {
      mediaAccount: {
        select: { handle: true },
      },
    },
  },
  conversation: {
    include: {
      messages: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          sender: {
            select: { fullName: true },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderInclude

export const ORDER_LIST_INCLUDE = {
  customer: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
  items: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      package: {
        select: { id: true, sku: true },
      },
      accounts: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          mediaAccount: {
            select: { monogram: true, logoPath: true },
          },
        },
      },
    },
  },
  payments: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      paymentPurpose: true,
      status: true,
      channel: true,
      paidAt: true,
      reconciliationFlag: true,
    },
  },
  brief: true,
  statusLogs: {
    where: { newStatus: 'PUBLISHED' as const },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: {
      id: true,
      newStatus: true,
      note: true,
      createdAt: true,
    },
  },
  conversation: {
    include: {
      messages: {
        where: {
          senderRole: 'ADMIN' as const,
          readByCustomer: false,
        },
        orderBy: { createdAt: 'asc' as const },
        take: 50,
        include: {
          sender: {
            select: { fullName: true },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderInclude

export type FullOrderRow = Prisma.OrderGetPayload<{ include: typeof FULL_ORDER_INCLUDE }>
export type ListOrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_LIST_INCLUDE }>
export type MappableOrderRow = FullOrderRow | ListOrderRow

export type OrderPaymentSummaryDto =
  | {
      scheme: 'FULL'
      totalIdr: number
      paidIdr: number
      remainingIdr: number
      lastChannel: PaymentChannel | null
      paidAt: string | null
    }
  | {
      scheme: 'DP'
      totalIdr: number
      dpAmountIdr: number
      paidIdr: number
      remainingIdr: number
      lastChannel: PaymentChannel | null
      dpPaidAt: string | null
      settledAt: string | null
    }
  | {
      scheme: 'INVOICE'
      totalIdr: number
      companyName: string
      poNumber: string
      approvalStatus: InvoiceApprovalStatus
      invoiceDueAt: string | null
      lastChannel: PaymentChannel | null
      lastReminderDate: string | null
      reminderCount: number
      paidIdr: number
      remainingIdr: number
      paidAt: string | null
    }

export interface OrderAccountSnapshotDto {
  id: string
  name: string
  handle: string
  regionLabel: string
  monogram: string
  logoPath?: string
  contentFormat: ContentFormat
  appliedUnitPriceIdr: number | null
}

export interface OrderLineItemSnapshotDto {
  id: string
  itemKind: OrderItemKind
  contentFormat: ContentFormat
  publicationStyle: PublicationStyle | null
  packageId: string | null
  packageSku: string | null
  label: string
  sublabel: string
  bonusMirroringNote: string | null
  subtotalIdr: number
  accounts: OrderAccountSnapshotDto[]
}

export type OrderSchedulePreferenceDto =
  | {
      serviceType: 'DIRECT_POST'
      preferredDate: string | null
      preferredTimeWita: string | null
    }
  | {
      serviceType: 'VISIT_PRODUCTION'
      preferredDate: string | null
      preferredTimeWita: string | null
      meetingLocation: string
      meetingMapsUrl: string | null
    }

export type OrderBriefDto =
  | {
      serviceType: 'DIRECT_POST'
      caption: string
      mentionHandles: string
      ctaLink: string
      preferredPublishDate: string
      preferredPublishTimeWita: string | null
      notes: string
    }
  | {
      serviceType: 'VISIT_PRODUCTION'
      locationAddress: string
      meetingMapsUrl: string | null
      picName: string
      picPhone: string
      preferredVisitDate: string
      preferredVisitSlot: string
      preferredVisitTimeWita: string | null
      keyHighlights: string
    }

export interface OrderRecordDto {
  id: string
  conversationId: string | null
  orderCode: string
  customerId: string
  customerName: string
  customerEmail: string
  customerWhatsapp: string
  brandName: string
  sourcePackageId: string | null
  sourcePackageSku: string | null
  sourceName: string
  pricingStrategy: PackagePricingStrategy | 'CUSTOM_PER_ACCOUNT'
  serviceType: ServiceType
  distributionMode: 'SINGLE_ACCOUNT' | 'COLLAB_POST' | 'SEPARATE_POSTS'
  itemsSnapshot: OrderLineItemSnapshotDto[]
  accountsSnapshot: OrderAccountSnapshotDto[]
  visitBaseFeeIdr: number
  accountsSubtotalIdr: number
  schedulePreference: OrderSchedulePreferenceDto
  targetPublishDate: string | null
  initialNotes: string
  status: OrderStatus
  publishedAt: string | null
  chatClosesAt: string | null
  chatLocked: boolean
  hasReconciliationFlag: boolean
  paymentExpiresAt: string | null
  paymentSummary: OrderPaymentSummaryDto
  brief: OrderBriefDto | null
  materials: Array<{
    id: string
    kind: MaterialKind
    label: string
    urlOrFileName: string
    mimeType?: string | null
    fileSize?: number | null
    hasDownload?: boolean
    addedAt: string
  }>
  schedules: Array<{
    id: string
    accountId: string
    accountHandle: string
    contentFormat: ContentFormat
    scheduledAtLabel: string
    scheduledDate: string | null
    scheduledTimeWita: string | null
    meetingLocation: string | null
    status: ScheduleStatus
    publishedPermalink: string | null
  }>
  messages: Array<{
    id: string
    senderRole: ActorRole
    senderName: string
    text: string
    sentAt: string
    readByCustomer: boolean
    readByAdmin: boolean
  }>
  statusLogs: Array<{
    id: string
    status: OrderStatus
    note: string
    createdAt: string
  }>
  createdAt: string
  updatedAt: string
}

function toIdr(value: Prisma.Decimal): number {
  return Math.round(value.toNumber())
}

function toIsoDateOnly(value: Date | null): string | null {
  if (!value) return null
  return value.toISOString().slice(0, 10)
}

function findSettledPayment(
  payments: Array<{
    paymentPurpose: PaymentPurpose
    status: PaymentStatus
    channel: PaymentChannel
    paidAt: Date | null
  }>,
  purpose?: PaymentPurpose,
) {
  return payments.find(
    (p) => p.status === 'SETTLED' && (purpose === undefined || p.paymentPurpose === purpose),
  )
}

function buildPaymentSummary(row: MappableOrderRow): OrderPaymentSummaryDto {
  const totalIdr = toIdr(row.totalAmount)
  const paidIdr = toIdr(row.paidAmount)
  const remainingIdr = toIdr(row.remainingAmount)
  const lastChannel = row.payments[0]?.channel ?? null

  if (row.paymentScheme === 'FULL') {
    const settled = findSettledPayment(row.payments, 'FULL')
    return {
      scheme: 'FULL',
      totalIdr,
      paidIdr,
      remainingIdr,
      lastChannel,
      paidAt: settled?.paidAt ? settled.paidAt.toISOString() : null,
    }
  }

  if (row.paymentScheme === 'DP') {
    const dpAmountIdr = toIdr(calculatePayNowDecimal(row.totalAmount, 'DP'))
    const dpSettled = findSettledPayment(row.payments, 'DP_INITIAL')
    const finalSettled = findSettledPayment(row.payments, 'DP_SETTLEMENT')
    return {
      scheme: 'DP',
      totalIdr,
      dpAmountIdr,
      paidIdr,
      remainingIdr,
      lastChannel,
      dpPaidAt: dpSettled?.paidAt ? dpSettled.paidAt.toISOString() : null,
      settledAt: finalSettled?.paidAt ? finalSettled.paidAt.toISOString() : null,
    }
  }

  const settled = findSettledPayment(row.payments)
  return {
    scheme: 'INVOICE',
    totalIdr,
    companyName: row.invoiceCompanyName ?? row.brandName,
    poNumber: row.invoicePoNumber ?? '',
    approvalStatus: row.invoiceApprovalStatus ?? 'PENDING_REVIEW',
    invoiceDueAt: toIsoDateOnly(row.invoiceDueAt),
    lastChannel,
    lastReminderDate: toIsoDateOnly(row.invoiceLastReminderDate),
    reminderCount: row.invoiceReminderCount,
    paidIdr,
    remainingIdr,
    paidAt: settled?.paidAt ? settled.paidAt.toISOString() : null,
  }
}

function mapBrief(row: FullOrderRow['brief']): OrderBriefDto | null {
  if (!row) return null
  if (row.serviceType === 'VISIT_PRODUCTION') {
    return {
      serviceType: 'VISIT_PRODUCTION',
      locationAddress: row.locationAddress ?? '',
      meetingMapsUrl: row.meetingMapsUrl,
      picName: row.picName ?? '',
      picPhone: row.picPhone ?? '',
      preferredVisitDate: toIsoDateOnly(row.preferredDate) ?? '',
      preferredVisitSlot: row.preferredVisitSlot ?? '',
      preferredVisitTimeWita: row.preferredTimeWita,
      keyHighlights: row.notes ?? '',
    }
  }
  return {
    serviceType: 'DIRECT_POST',
    caption: row.caption ?? '',
    mentionHandles: row.mentionHandles ?? '',
    ctaLink: row.ctaLink ?? '',
    preferredPublishDate: toIsoDateOnly(row.preferredDate) ?? '',
    preferredPublishTimeWita: row.preferredTimeWita,
    notes: row.notes ?? '',
  }
}

export function mapOrderRowToDto(row: MappableOrderRow): OrderRecordDto {
  const itemsSnapshot: OrderLineItemSnapshotDto[] = row.items.map((item) => ({
    id: item.id,
    itemKind: item.itemKind,
    contentFormat: item.contentFormat,
    publicationStyle: item.publicationStyle,
    packageId: item.packageId,
    packageSku: item.package?.sku ?? null,
    label: item.labelSnapshot,
    sublabel: item.sublabelSnapshot,
    bonusMirroringNote: item.bonusMirroringSnapshot,
    subtotalIdr: toIdr(item.subtotalAmount),
    accounts: item.accounts.map((acc) => {
      const dto: OrderAccountSnapshotDto = {
        id: acc.mediaAccountId,
        name: acc.accountNameSnapshot,
        handle: acc.accountHandleSnapshot,
        regionLabel: acc.regionLabelSnapshot,
        monogram: acc.mediaAccount.monogram,
        contentFormat: item.contentFormat,
        appliedUnitPriceIdr:
          acc.appliedUnitPriceSnapshot !== null ? toIdr(acc.appliedUnitPriceSnapshot) : null,
      }
      if (acc.mediaAccount.logoPath) {
        dto.logoPath = acc.mediaAccount.logoPath
      }
      return dto
    }),
  }))

  const accountsSnapshot = itemsSnapshot.flatMap((item) => item.accounts)
  const singleLine = itemsSnapshot.length === 1 ? itemsSnapshot[0] : null
  const firstLabel = itemsSnapshot[0]?.label ?? 'Nota Pesanan Hallopedia'
  const sourceName =
    itemsSnapshot.length <= 1
      ? firstLabel
      : `${firstLabel} + ${itemsSnapshot.length - 1} Item Lainnya`

  const pricingStrategy: PackagePricingStrategy | 'CUSTOM_PER_ACCOUNT' =
    singleLine?.itemKind === 'VISIT_PACKAGE'
      ? 'FIXED_PACKAGE'
      : singleLine?.itemKind === 'ALL_IN_BUNDLE'
        ? 'PICK_N_BUNDLE'
        : 'CUSTOM_PER_ACCOUNT'

  const uniqueAccountCount = new Set(accountsSnapshot.map((a) => a.id)).size
  const distributionMode =
    singleLine?.publicationStyle === 'COLLAB'
      ? 'COLLAB_POST'
      : uniqueAccountCount === 1
        ? 'SINGLE_ACCOUNT'
        : 'SEPARATE_POSTS'

  const preferredDate = toIsoDateOnly(row.targetPublishDate)
  const schedulePreference: OrderSchedulePreferenceDto =
    row.serviceType === 'VISIT_PRODUCTION'
      ? {
          serviceType: 'VISIT_PRODUCTION',
          preferredDate,
          preferredTimeWita: row.targetPublishTimeWita,
          meetingLocation: row.visitMeetingLocation ?? '',
          meetingMapsUrl: row.visitMeetingMapsUrl,
        }
      : {
          serviceType: 'DIRECT_POST',
          preferredDate,
          preferredTimeWita: row.targetPublishTimeWita,
        }

  const totalIdr = toIdr(row.totalAmount)
  const publishedLog =
    'statusLogs' in row ? row.statusLogs.find((l) => l.newStatus === 'PUBLISHED') : undefined
  const chatWindow = resolveOrderChatWindow({
    status: row.status,
    conversationStatus: row.conversation?.status ?? null,
    publishedAt: publishedLog?.createdAt ?? null,
    updatedAt: row.updatedAt,
  })

  return {
    id: row.id,
    conversationId: row.conversation?.id ?? null,
    orderCode: row.orderCode,
    customerId: row.customerId,
    customerName: row.customer.fullName,
    customerEmail: row.customer.email,
    customerWhatsapp: row.contactWhatsapp,
    brandName: row.brandName,
    sourcePackageId: singleLine?.packageId ?? null,
    sourcePackageSku: singleLine?.packageSku ?? null,
    sourceName,
    pricingStrategy,
    serviceType: row.serviceType,
    distributionMode,
    itemsSnapshot,
    accountsSnapshot,
    visitBaseFeeIdr: 0,
    accountsSubtotalIdr: totalIdr,
    schedulePreference,
    targetPublishDate: preferredDate,
    initialNotes: row.initialNotes,
    status: row.status,
    publishedAt: chatWindow.publishedAt,
    chatClosesAt: chatWindow.chatClosesAt,
    chatLocked: chatWindow.chatLocked,
    hasReconciliationFlag: row.payments.some((payment) => payment.reconciliationFlag),
    paymentExpiresAt: row.paymentExpiresAt ? row.paymentExpiresAt.toISOString() : null,
    paymentSummary: buildPaymentSummary(row),
    brief: mapBrief(row.brief),
    materials: ('materials' in row ? row.materials : []).map((m) => ({
      id: m.id,
      kind: m.kind,
      label: m.label,
      urlOrFileName: m.urlOrFileName,
      mimeType: m.mimeType,
      fileSize: m.fileSize,
      hasDownload: m.kind === 'UPLOADED_FILE' && Boolean(m.storagePath),
      addedAt: m.createdAt.toISOString(),
    })),
    schedules: ('publicationSchedules' in row ? row.publicationSchedules : []).map((s) => {
      const dateIso = toIsoDateOnly(s.scheduledDate)
      return {
        id: s.id,
        accountId: s.mediaAccountId,
        accountHandle: s.mediaAccount.handle,
        contentFormat: s.contentFormat,
        scheduledAtLabel:
          dateIso && s.scheduledTimeWita
            ? `${dateIso} · ${s.scheduledTimeWita} WITA`
            : dateIso ?? 'Menunggu jadwal',
        scheduledDate: dateIso,
        scheduledTimeWita: s.scheduledTimeWita,
        meetingLocation: s.meetingLocation,
        status: s.status,
        publishedPermalink: s.publishedPermalink,
      }
    }),
    messages: (row.conversation?.messages ?? []).map((m) => ({
      id: m.id,
      senderRole: m.senderRole,
      senderName:
        m.sender?.fullName ??
        (m.senderRole === 'SYSTEM'
          ? 'Sistem Pesanan Hallopedia'
          : m.senderRole === 'ADMIN'
            ? 'Admin Hallopedia'
            : row.customer.fullName),
      text: m.content,
      sentAt: m.createdAt.toISOString(),
      readByCustomer: m.readByCustomer,
      readByAdmin: m.readByAdmin,
    })),
    statusLogs: ('statusLogs' in row ? row.statusLogs : []).map((l) => ({
      id: l.id,
      status: l.newStatus,
      note: l.note,
      createdAt: l.createdAt.toISOString(),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export interface OrderQuoteDto {
  sourceName: string
  serviceType: ServiceType
  paymentScheme: PaymentScheme
  allowedPaymentSchemes: PaymentScheme[]
  totalIdr: number
  payNowIdr: number
  remainingAfterPayNowIdr: number
  items: Array<{
    itemKind: OrderItemKind
    packageId: string | null
    packageSku: string | null
    contentFormat: ContentFormat
    publicationStyle: PublicationStyle | null
    label: string
    sublabel: string
    bonusMirroringNote: string | null
    subtotalIdr: number
    accounts: Array<{
      id: string
      name: string
      handle: string
      regionLabel: string
      monogram: string
      logoPath?: string
      appliedUnitPriceIdr: number | null
    }>
  }>
}
