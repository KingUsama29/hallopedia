import { randomUUID } from 'node:crypto'
import type {
  ActorRole,
  ConversationStatus,
  InquiryStatus,
  OrderStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client'
import type { MinimalPushPayload, WebPushAdapter } from '../adapters/web-push.adapter.js'
import { AppError } from '../domain/errors.js'
import type {
  AdminConversationsQueryInput,
  AdminInquiriesQueryInput,
  CreateInquiryInput,
  PushSubscriptionInput,
  ResolveInquiryInput,
  SendChatMessageInput,
} from '../validators/communication.validator.js'
import type { EventHub } from './event-hub.service.js'
import { PUBLISHED_CHAT_GRACE_HOURS, resolveOrderChatWindow } from './order-mapper.js'

const LOCKED_CHAT_ORDER_STATUSES = new Set<OrderStatus>(['CANCELLED', 'EXPIRED'])
const DEFAULT_INQUIRY_REPLY = 'Sudah ditindaklanjuti oleh Admin Hallopedia.'
const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10

export interface ChatMessageDto {
  id: string
  senderRole: ActorRole
  senderName: string
  text: string
  sentAt: string
  readByCustomer: boolean
  readByAdmin: boolean
}

export interface CustomerConversationDto {
  conversationId: string
  orderId: string
  orderCode: string
  orderStatus: OrderStatus
  status: ConversationStatus
  publishedAt: string | null
  chatClosesAt: string | null
  chatLocked: boolean
  unreadByCustomerCount: number
  messages: ChatMessageDto[]
}

export interface SendMessageResultDto {
  conversationId: string
  orderId: string
  orderCode: string
  message: ChatMessageDto
}

export interface MarkReadResultDto {
  conversationId: string
  orderId: string
  markedCount: number
  readAt: string
}

export interface AdminConversationSummaryDto {
  conversationId: string
  orderId: string
  orderCode: string
  brandName: string
  customerName: string
  customerWhatsapp: string
  orderStatus: OrderStatus
  conversationStatus: ConversationStatus
  unreadByAdminCount: number
  messageCount: number
  lastMessageAt: string
  lastMessage: ChatMessageDto | null
}

export interface PreTransactionInquiryDto {
  id: string
  contact: string
  packageContext: string | null
  message: string
  adminReply: string | null
  status: InquiryStatus
  createdAt: string
  resolvedAt: string | null
  createdAtLabel: string
  resolvedAtLabel: string | null
}

export interface StarterPromptDto {
  id: string
  label: string
  promptText: string
  category: string
}

export interface PublicFaqDto {
  id: string
  category: string
  question: string
  answer: string
}

function formatWitaClock(date: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function resolveSenderName(
  senderRole: ActorRole,
  senderFullName: string | null | undefined,
  fallbackCustomerName: string,
): string {
  if (senderFullName && senderFullName.trim().length > 0) {
    return senderFullName
  }
  if (senderRole === 'SYSTEM') return 'Sistem Pesanan Hallopedia'
  if (senderRole === 'ADMIN') return 'Admin Hallopedia'
  return fallbackCustomerName
}

function mapMessageRow(
  row: {
    id: string
    senderRole: ActorRole
    content: string
    createdAt: Date
    readByCustomer: boolean
    readByAdmin: boolean
    sender?: { fullName: string } | null
  },
  fallbackCustomerName: string,
): ChatMessageDto {
  return {
    id: row.id,
    senderRole: row.senderRole,
    senderName: resolveSenderName(row.senderRole, row.sender?.fullName, fallbackCustomerName),
    text: row.content,
    sentAt: row.createdAt.toISOString(),
    readByCustomer: row.readByCustomer,
    readByAdmin: row.readByAdmin,
  }
}

function mapInquiryRow(row: {
  id: string
  contact: string
  packageContext: string | null
  message: string
  adminReply: string | null
  status: InquiryStatus
  createdAt: Date
  resolvedAt: Date | null
}): PreTransactionInquiryDto {
  return {
    id: row.id,
    contact: row.contact,
    packageContext: row.packageContext,
    message: row.message,
    adminReply: row.adminReply,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAtLabel: formatWitaClock(row.createdAt),
    resolvedAtLabel: row.resolvedAt ? formatWitaClock(row.resolvedAt) : null,
  }
}

export class CommunicationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly eventHub: EventHub,
    private readonly webPushAdapter: WebPushAdapter,
  ) {}

  async getCustomerConversation(
    customerId: string,
    orderId: string,
  ): Promise<CustomerConversationDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: {
        id: true,
        orderCode: true,
        status: true,
        updatedAt: true,
        customer: { select: { fullName: true } },
        statusLogs: {
          where: { newStatus: 'PUBLISHED' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
        conversation: {
          include: {
            messages: {
              orderBy: { createdAt: 'asc' },
              include: { sender: { select: { fullName: true } } },
            },
          },
        },
      },
    })

    if (!order || !order.conversation) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }

    const messages = order.conversation.messages.map((m) =>
      mapMessageRow(m, order.customer.fullName),
    )
    const unreadByCustomerCount = messages.filter(
      (m) => m.senderRole === 'ADMIN' && !m.readByCustomer,
    ).length
    const chatWindow = resolveOrderChatWindow({
      status: order.status,
      conversationStatus: order.conversation.status,
      publishedAt: order.statusLogs[0]?.createdAt ?? null,
      updatedAt: order.updatedAt,
    })

    return {
      conversationId: order.conversation.id,
      orderId: order.id,
      orderCode: order.orderCode,
      orderStatus: order.status,
      status: chatWindow.chatLocked && order.status === 'PUBLISHED' ? 'CLOSED' : order.conversation.status,
      publishedAt: chatWindow.publishedAt,
      chatClosesAt: chatWindow.chatClosesAt,
      chatLocked: chatWindow.chatLocked,
      unreadByCustomerCount,
      messages,
    }
  }

  async sendCustomerMessage(
    customerId: string,
    orderId: string,
    input: SendChatMessageInput,
  ): Promise<SendMessageResultDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: {
        id: true,
        orderCode: true,
        status: true,
        updatedAt: true,
        customerId: true,
        customer: { select: { fullName: true } },
        statusLogs: {
          where: { newStatus: 'PUBLISHED' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
        conversation: { select: { id: true, status: true } },
      },
    })

    if (!order || !order.conversation) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }

    if (LOCKED_CHAT_ORDER_STATUSES.has(order.status) || order.conversation.status === 'CLOSED') {
      throw new AppError(
        409,
        'CHAT_LOCKED',
        'Percakapan dikunci karena pesanan sudah dibatalkan, kedaluwarsa, atau ditutup.',
      )
    }

    const sentAt = new Date()
    const chatWindow = resolveOrderChatWindow({
      status: order.status,
      conversationStatus: order.conversation.status,
      publishedAt: order.statusLogs[0]?.createdAt ?? null,
      updatedAt: order.updatedAt,
      nowMs: sentAt.getTime(),
    })
    if (chatWindow.chatLocked) {
      await this.prisma.conversation.updateMany({
        where: { id: order.conversation.id, status: 'OPEN' },
        data: { status: 'CLOSED' },
      })
      throw new AppError(
        409,
        'CHAT_LOCKED',
        `Percakapan dikunci otomatis karena telah melewati masa tenggang ${PUBLISHED_CHAT_GRACE_HOURS} jam setelah pesanan ditandai Sudah Tayang.`,
      )
    }

    const conversationId = order.conversation.id

    const createdMessage = await this.prisma.$transaction(async (tx) => {
      // Atomic optimistic lock prevents TOCTOU race with concurrent order cancellation/expiry or thread closure
      const unlocked = await tx.order.updateMany({
        where: {
          id: order.id,
          status: { notIn: ['CANCELLED', 'EXPIRED'] },
          conversation: { is: { id: conversationId, status: 'OPEN' } },
        },
        data: { updatedAt: sentAt },
      })
      if (unlocked.count === 0) {
        throw new AppError(
          409,
          'CHAT_LOCKED',
          'Percakapan dikunci karena pesanan sudah dibatalkan atau kedaluwarsa.',
        )
      }

      // Sending a message also implies the customer has read prior Admin messages
      await tx.message.updateMany({
        where: {
          conversationId,
          senderRole: 'ADMIN',
          readByCustomer: false,
        },
        data: {
          readByCustomer: true,
          readAt: sentAt,
        },
      })

      const msg = await tx.message.create({
        data: {
          conversationId,
          senderId: customerId,
          senderRole: 'CUSTOMER',
          content: input.content,
          readByCustomer: true,
          readByAdmin: false,
          createdAt: sentAt,
        },
        include: { sender: { select: { fullName: true } } },
      })

      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: sentAt },
      })

      return msg
    })

    const dto = mapMessageRow(createdMessage, order.customer.fullName)
    const eventPayload = {
      conversationId,
      orderId: order.id,
      orderCode: order.orderCode,
      message: dto,
    }

    this.eventHub.publishToAdmins('chat.message', eventPayload)
    this.eventHub.publishToUser(customerId, 'chat.message', eventPayload)

    // Minimal non-PII push notification to all Admins
    await this.dispatchPushToAdmins({
      title: 'Pesan Pelanggan Baru · Hallopedia',
      body: `Ada pesan baru dari pelanggan pada pesanan ${order.orderCode}.`,
      orderId: order.id,
      targetPath: `/admin/conversations?orderId=${encodeURIComponent(order.id)}`,
      tag: `hallopedia-admin-chat-${order.id}`,
    })

    return {
      conversationId,
      orderId: order.id,
      orderCode: order.orderCode,
      message: dto,
    }
  }

  async markCustomerMessagesRead(
    customerId: string,
    orderId: string,
  ): Promise<MarkReadResultDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      select: {
        id: true,
        conversation: { select: { id: true } },
      },
    })

    if (!order || !order.conversation) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Pesanan tidak ditemukan.')
    }

    const readAt = new Date()
    const conversationId = order.conversation.id
    const updated = await this.prisma.message.updateMany({
      where: {
        conversationId,
        senderRole: 'ADMIN',
        readByCustomer: false,
      },
      data: {
        readByCustomer: true,
        readAt,
      },
    })

    if (updated.count > 0) {
      const payload = {
        conversationId,
        orderId: order.id,
        readerRole: 'CUSTOMER' as const,
        readAt: readAt.toISOString(),
      }
      this.eventHub.publishToAdmins('chat.read', payload)
      this.eventHub.publishToUser(customerId, 'chat.read', payload)
    }

    return {
      conversationId,
      orderId: order.id,
      markedCount: updated.count,
      readAt: readAt.toISOString(),
    }
  }

  async listAdminConversations(query: AdminConversationsQueryInput): Promise<{
    conversations: AdminConversationSummaryDto[]
    meta: { page: number; limit: number; total: number }
  }> {
    const where: Prisma.ConversationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.unreadOnly
        ? { messages: { some: { senderRole: 'CUSTOMER', readByAdmin: false } } }
        : {}),
    }

    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        orderBy: { lastMessageAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          order: {
            select: {
              id: true,
              orderCode: true,
              brandName: true,
              contactWhatsapp: true,
              status: true,
              customer: { select: { fullName: true } },
            },
          },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { sender: { select: { fullName: true } } },
          },
          _count: {
            select: { messages: true },
          },
        },
      }),
      this.prisma.conversation.count({ where }),
    ])

    const convIds = rows.map((row) => row.id)
    const unreadGroups =
      convIds.length > 0
        ? await this.prisma.message.groupBy({
            by: ['conversationId'],
            where: {
              conversationId: { in: convIds },
              senderRole: 'CUSTOMER',
              readByAdmin: false,
            },
            _count: { _all: true },
          })
        : []

    const unreadByConvId = new Map<string, number>()
    for (const group of unreadGroups) {
      unreadByConvId.set(group.conversationId, group._count._all)
    }

    const conversations: AdminConversationSummaryDto[] = rows.map((row) => {
      const latest = row.messages[0]
      return {
        conversationId: row.id,
        orderId: row.order.id,
        orderCode: row.order.orderCode,
        brandName: row.order.brandName,
        customerName: row.order.customer.fullName,
        customerWhatsapp: row.order.contactWhatsapp,
        orderStatus: row.order.status,
        conversationStatus: row.status,
        unreadByAdminCount: unreadByConvId.get(row.id) ?? 0,
        messageCount: row._count.messages,
        lastMessageAt: row.lastMessageAt.toISOString(),
        lastMessage: latest ? mapMessageRow(latest, row.order.customer.fullName) : null,
      }
    })

    // Prioritize unread customer messages on top within the fetched page
    conversations.sort((a, b) => {
      if ((a.unreadByAdminCount > 0) !== (b.unreadByAdminCount > 0)) {
        return a.unreadByAdminCount > 0 ? -1 : 1
      }
      return Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt)
    })

    return {
      conversations,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
      },
    }
  }

  async sendAdminMessage(
    adminId: string,
    conversationId: string,
    input: SendChatMessageInput,
  ): Promise<SendMessageResultDto> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        status: true,
        order: {
          select: {
            id: true,
            orderCode: true,
            status: true,
            updatedAt: true,
            customerId: true,
            customer: { select: { fullName: true } },
            statusLogs: {
              where: { newStatus: 'PUBLISHED' },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { createdAt: true },
            },
          },
        },
      },
    })

    if (!conversation) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Utas percakapan tidak ditemukan.')
    }

    if (
      LOCKED_CHAT_ORDER_STATUSES.has(conversation.order.status) ||
      conversation.status === 'CLOSED'
    ) {
      throw new AppError(
        409,
        'CHAT_LOCKED',
        'Percakapan dikunci karena pesanan sudah dibatalkan, kedaluwarsa, atau ditutup.',
      )
    }

    const sentAt = new Date()
    const chatWindow = resolveOrderChatWindow({
      status: conversation.order.status,
      conversationStatus: conversation.status,
      publishedAt: conversation.order.statusLogs[0]?.createdAt ?? null,
      updatedAt: conversation.order.updatedAt,
      nowMs: sentAt.getTime(),
    })
    if (chatWindow.chatLocked) {
      await this.prisma.conversation.updateMany({
        where: { id: conversationId, status: 'OPEN' },
        data: { status: 'CLOSED' },
      })
      throw new AppError(
        409,
        'CHAT_LOCKED',
        `Percakapan dikunci otomatis karena telah melewati masa tenggang ${PUBLISHED_CHAT_GRACE_HOURS} jam setelah pesanan ditandai Sudah Tayang.`,
      )
    }
    const createdMessage = await this.prisma.$transaction(async (tx) => {
      // Atomic optimistic lock prevents TOCTOU race with concurrent order cancellation/expiry or thread closure
      const unlocked = await tx.order.updateMany({
        where: {
          id: conversation.order.id,
          status: { notIn: ['CANCELLED', 'EXPIRED'] },
          conversation: { is: { id: conversationId, status: 'OPEN' } },
        },
        data: { updatedAt: sentAt },
      })
      if (unlocked.count === 0) {
        throw new AppError(
          409,
          'CHAT_LOCKED',
          'Percakapan dikunci karena pesanan sudah dibatalkan atau kedaluwarsa.',
        )
      }

      await tx.message.updateMany({
        where: {
          conversationId,
          senderRole: 'CUSTOMER',
          readByAdmin: false,
        },
        data: {
          readByAdmin: true,
          readAt: sentAt,
        },
      })

      const msg = await tx.message.create({
        data: {
          conversationId,
          senderId: adminId,
          senderRole: 'ADMIN',
          content: input.content,
          readByCustomer: false,
          readByAdmin: true,
          createdAt: sentAt,
        },
        include: { sender: { select: { fullName: true } } },
      })

      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: sentAt },
      })

      return msg
    })

    const dto = mapMessageRow(createdMessage, conversation.order.customer.fullName)
    const eventPayload = {
      conversationId,
      orderId: conversation.order.id,
      orderCode: conversation.order.orderCode,
      message: dto,
    }

    this.eventHub.publishToUser(conversation.order.customerId, 'chat.message', eventPayload)
    this.eventHub.publishToAdmins('chat.message', eventPayload)

    const unreadCount = await this.prisma.message.count({
      where: {
        senderRole: 'ADMIN',
        readByCustomer: false,
        conversation: {
          order: { customerId: conversation.order.customerId },
        },
      },
    })

    // Minimal non-PII push notification to the owning Customer
    await this.dispatchPushToUserIds([conversation.order.customerId], {
      title: 'Balasan Admin · Hallopedia',
      body: `Admin Operasional mengirim balasan baru pada pesanan ${conversation.order.orderCode}.`,
      orderId: conversation.order.id,
      targetPath: `/dashboard/orders/${encodeURIComponent(conversation.order.id)}`,
      tag: `hallopedia-chat-${conversation.order.id}`,
      unreadCount,
    })

    return {
      conversationId,
      orderId: conversation.order.id,
      orderCode: conversation.order.orderCode,
      message: dto,
    }
  }

  async markAdminConversationRead(conversationId: string): Promise<MarkReadResultDto> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        order: {
          select: {
            id: true,
            customerId: true,
          },
        },
      },
    })

    if (!conversation) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Utas percakapan tidak ditemukan.')
    }

    const readAt = new Date()
    const updated = await this.prisma.message.updateMany({
      where: {
        conversationId,
        senderRole: 'CUSTOMER',
        readByAdmin: false,
      },
      data: {
        readByAdmin: true,
        readAt,
      },
    })

    if (updated.count > 0) {
      const payload = {
        conversationId,
        orderId: conversation.order.id,
        readerRole: 'ADMIN' as const,
        readAt: readAt.toISOString(),
      }
      this.eventHub.publishToUser(conversation.order.customerId, 'chat.read', payload)
      this.eventHub.publishToAdmins('chat.read', payload)
    }

    return {
      conversationId,
      orderId: conversation.order.id,
      markedCount: updated.count,
      readAt: readAt.toISOString(),
    }
  }

  async createPublicInquiry(
    input: CreateInquiryInput,
    customerId?: string | null,
  ): Promise<PreTransactionInquiryDto> {
    // Anti-bot honeypot: silently accept without writing to DB or notifying Admin
    if (input.website && input.website.trim().length > 0) {
      const now = new Date()
      return {
        id: randomUUID(),
        contact: input.contact,
        packageContext: input.packageContext ?? null,
        message: input.message,
        adminReply: null,
        status: 'WAITING_ADMIN',
        createdAt: now.toISOString(),
        resolvedAt: null,
        createdAtLabel: formatWitaClock(now),
        resolvedAtLabel: null,
      }
    }

    const created = await this.prisma.preTransactionInquiry.create({
      data: {
        customerId: customerId ?? null,
        contact: input.contact,
        packageContext: input.packageContext?.trim() || null,
        message: input.message,
        status: 'WAITING_ADMIN',
      },
    })

    const dto = mapInquiryRow(created)
    this.eventHub.publishToAdmins('inquiry.created', { inquiry: dto })

    await this.dispatchPushToAdmins({
      title: 'Pertanyaan Katalog Baru · Hallopedia',
      body: 'Ada pertanyaan pra-transaksi baru menunggu tanggapan Admin.',
      targetPath: '/admin/conversations?channel=PRE_INQUIRIES',
      tag: 'hallopedia-pre-inquiry',
    })

    return dto
  }

  async listMyInquiries(params: {
    customerId: string | null
    signedInquiryIds: readonly string[]
  }): Promise<PreTransactionInquiryDto[]> {
    const orClauses: Prisma.PreTransactionInquiryWhereInput[] = []
    if (params.customerId) {
      orClauses.push({ customerId: params.customerId })
    }
    if (params.signedInquiryIds.length > 0) {
      // Only expose anonymous (customerId: null) inquiries via signed cookie to prevent shared-device cross-user leakage
      orClauses.push({
        id: { in: [...params.signedInquiryIds] },
        customerId: null,
      })
    }
    if (orClauses.length === 0) {
      return []
    }

    const rows = await this.prisma.preTransactionInquiry.findMany({
      where: { OR: orClauses },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })

    return rows.map(mapInquiryRow)
  }

  async listAdminInquiries(query: AdminInquiriesQueryInput): Promise<{
    inquiries: PreTransactionInquiryDto[]
    meta: { page: number; limit: number; total: number }
  }> {
    const where: Prisma.PreTransactionInquiryWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    }

    const [rows, total] = await Promise.all([
      this.prisma.preTransactionInquiry.findMany({
        where,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.preTransactionInquiry.count({ where }),
    ])

    return {
      inquiries: rows.map(mapInquiryRow),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
      },
    }
  }

  async resolveAdminInquiry(
    inquiryId: string,
    input: ResolveInquiryInput,
  ): Promise<PreTransactionInquiryDto> {
    const existing = await this.prisma.preTransactionInquiry.findUnique({
      where: { id: inquiryId },
    })

    if (!existing) {
      throw new AppError(404, 'INQUIRY_NOT_FOUND', 'Pertanyaan pra-transaksi tidak ditemukan.')
    }

    const replyText =
      input.adminReply && input.adminReply.length > 0
        ? input.adminReply
        : existing.adminReply || DEFAULT_INQUIRY_REPLY

    const updated = await this.prisma.preTransactionInquiry.update({
      where: { id: inquiryId },
      data: {
        status: 'RESOLVED',
        adminReply: replyText,
        resolvedAt: new Date(),
      },
    })

    const dto = mapInquiryRow(updated)
    this.eventHub.publishToAdmins('inquiry.resolved', { inquiry: dto })
    if (updated.customerId) {
      this.eventHub.publishToUser(updated.customerId, 'inquiry.resolved', { inquiry: dto })
      await this.dispatchPushToUserIds([updated.customerId], {
        title: 'Balasan Admin · Hallopedia',
        body: 'Pertanyaan Anda pada widget Tanya Admin telah ditanggapi.',
        targetPath: '/?openAssistant=admin',
        tag: `hallopedia-inquiry-${updated.id}`,
      })
    }
    return dto
  }

  getVapidPublicKey(): { enabled: boolean; publicKey: string | null } {
    return {
      enabled: this.webPushAdapter.enabled,
      publicKey: this.webPushAdapter.publicKey,
    }
  }

  async upsertPushSubscription(
    userId: string,
    input: PushSubscriptionInput,
  ): Promise<{ id: string; endpoint: string; active: boolean }> {
    const saved = await this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: {
        userId,
        endpoint: input.endpoint,
        p256dhKey: input.keys.p256dh,
        authKey: input.keys.auth,
        userAgent: input.userAgent ?? null,
      },
      update: {
        userId,
        p256dhKey: input.keys.p256dh,
        authKey: input.keys.auth,
        userAgent: input.userAgent ?? null,
      },
      select: { id: true, endpoint: true },
    })

    // Prune oldest excess device subscriptions beyond per-user cap (DR-7A-02)
    const userSubs = await this.prisma.pushSubscription.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    })
    if (userSubs.length > MAX_PUSH_SUBSCRIPTIONS_PER_USER) {
      const excessIds = userSubs.slice(MAX_PUSH_SUBSCRIPTIONS_PER_USER).map((row) => row.id)
      await this.prisma.pushSubscription.deleteMany({
        where: { id: { in: excessIds }, userId },
      })
    }

    return {
      id: saved.id,
      endpoint: saved.endpoint,
      active: true,
    }
  }

  async deletePushSubscription(
    userId: string,
    endpoint: string,
  ): Promise<{ deleted: boolean }> {
    const result = await this.prisma.pushSubscription.deleteMany({
      where: {
        userId,
        endpoint,
      },
    })

    return { deleted: result.count > 0 }
  }

  async getPublicStarterPromptsAndFaqs(): Promise<{
    starterPrompts: StarterPromptDto[]
    faqs: PublicFaqDto[]
  }> {
    const rows = await this.prisma.chatbotFaq.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: {
        slug: true,
        category: true,
        question: true,
        answer: true,
        isStarterPrompt: true,
        starterLabel: true,
      },
    })

    const starterPrompts: StarterPromptDto[] = rows
      .filter((row) => row.isStarterPrompt)
      .map((row) => ({
        id: row.slug,
        label: row.starterLabel ?? row.question,
        promptText: row.question,
        category: row.category,
      }))

    const faqs: PublicFaqDto[] = rows.map((row) => ({
      id: row.slug,
      category: row.category,
      question: row.question,
      answer: row.answer,
    }))

    return { starterPrompts, faqs }
  }

  private async dispatchPushToAdmins(payload: MinimalPushPayload): Promise<void> {
    if (!this.webPushAdapter.enabled) return
    const admins = await this.prisma.profile.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    })
    if (admins.length === 0) return
    await this.dispatchPushToUserIds(
      admins.map((admin) => admin.id),
      payload,
    )
  }

  private async dispatchPushToUserIds(
    userIds: string[],
    payload: MinimalPushPayload,
  ): Promise<void> {
    if (!this.webPushAdapter.enabled || userIds.length === 0) return

    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId: { in: userIds } },
      select: {
        id: true,
        endpoint: true,
        p256dhKey: true,
        authKey: true,
      },
    })

    if (subscriptions.length === 0) return

    const goneIds: string[] = []
    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          const result = await this.webPushAdapter.send(sub, payload)
          if (!result.ok && result.gone) {
            goneIds.push(sub.id)
          }
        } catch {
          // Best-effort delivery; never fail primary chat/inquiry operation
        }
      }),
    )

    if (goneIds.length > 0) {
      await this.prisma.pushSubscription
        .deleteMany({ where: { id: { in: goneIds } } })
        .catch(() => {})
    }
  }
}
