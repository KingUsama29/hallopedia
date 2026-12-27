import type { ActorRole, OrderStatus, Prisma } from '@prisma/client'
import { AppError } from './errors.js'

export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['DP_PAID', 'PAID', 'EXPIRED', 'CANCELLED'],
  WAITING_INVOICE_APPROVAL: ['INVOICE_APPROVED', 'PAID', 'CANCELLED'],
  DP_PAID: ['PAID', 'BRIEF_SUBMITTED', 'SCHEDULED', 'PUBLISHED'],
  PAID: ['BRIEF_SUBMITTED', 'SCHEDULED', 'PUBLISHED'],
  INVOICE_APPROVED: ['PAID', 'BRIEF_SUBMITTED', 'SCHEDULED', 'PUBLISHED'],
  BRIEF_SUBMITTED: ['SCHEDULED', 'PUBLISHED', 'PAID'],
  SCHEDULED: ['PUBLISHED', 'BRIEF_SUBMITTED', 'PAID'],
  PUBLISHED: [],
  EXPIRED: [],
  CANCELLED: [],
}

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to)
}

export interface TransitionOrderParams {
  orderId: string
  fromStatus: OrderStatus
  toStatus: OrderStatus
  actorId?: string | null
  actorRole: ActorRole
  note: string
  extraWhere?: Prisma.OrderWhereInput
  extraData?: Prisma.OrderUpdateManyMutationInput
  systemMessage?: {
    senderRole?: ActorRole
    text: string
    readByCustomer?: boolean
    readByAdmin?: boolean
  }
}

export async function transitionOrder(
  tx: Prisma.TransactionClient,
  params: TransitionOrderParams,
): Promise<void> {
  if (!canTransitionOrderStatus(params.fromStatus, params.toStatus)) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Transisi status pesanan dari ${params.fromStatus} ke ${params.toStatus} tidak diizinkan.`,
    )
  }

  const updated = await tx.order.updateMany({
    where: {
      id: params.orderId,
      status: params.fromStatus,
      ...(params.extraWhere ?? {}),
    },
    data: {
      status: params.toStatus,
      ...(params.extraData ?? {}),
    },
  })

  if (updated.count !== 1) {
    throw new AppError(
      409,
      'CONCURRENT_STATE_CONFLICT',
      'Status pesanan telah berubah secara bersamaan atau tidak memenuhi syarat transisi. Muat ulang halaman.',
    )
  }

  await tx.orderStatusLog.create({
    data: {
      orderId: params.orderId,
      actorId: params.actorId ?? null,
      actorRole: params.actorRole,
      previousStatus: params.fromStatus,
      newStatus: params.toStatus,
      note: params.note,
    },
  })

  if (params.systemMessage) {
    const conversation = await tx.conversation.findUnique({
      where: { orderId: params.orderId },
      select: { id: true },
    })

    if (conversation) {
      const sentAt = new Date()
      const messageRole: ActorRole = params.systemMessage.senderRole ?? 'SYSTEM'
      await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderId: messageRole === 'SYSTEM' ? null : (params.actorId ?? null),
          senderRole: messageRole,
          content: params.systemMessage.text,
          readByCustomer: params.systemMessage.readByCustomer ?? true,
          readByAdmin: params.systemMessage.readByAdmin ?? true,
          createdAt: sentAt,
        },
      })
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: sentAt },
      })
    }
  }
}
