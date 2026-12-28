import type { OrderChatMessage, OrderRecord } from './orders.ts'

export function appendDedupedChatMessage(
  order: OrderRecord,
  incoming: OrderChatMessage,
): OrderRecord {
  const existingIdx = order.messages.findIndex((m) => m.id === incoming.id)
  let nextMessages: OrderChatMessage[]
  if (existingIdx !== -1) {
    nextMessages = [...order.messages]
    nextMessages[existingIdx] = incoming
  } else {
    nextMessages = order.messages.map((m) => {
      if (incoming.senderRole === 'CUSTOMER' && m.senderRole === 'ADMIN' && !m.readByCustomer) {
        return { ...m, readByCustomer: true }
      }
      if (incoming.senderRole === 'ADMIN' && m.senderRole === 'CUSTOMER' && !m.readByAdmin) {
        return { ...m, readByAdmin: true }
      }
      return m
    })
    nextMessages.push(incoming)
  }

  return {
    ...order,
    messages: nextMessages,
    updatedAt: incoming.sentAt || order.updatedAt,
  }
}

export function applyChatReadReceipt(
  order: OrderRecord,
  readerRole: 'CUSTOMER' | 'ADMIN',
): OrderRecord {
  return {
    ...order,
    messages: order.messages.map((m) => {
      if (readerRole === 'ADMIN' && m.senderRole === 'CUSTOMER') {
        return { ...m, readByAdmin: true }
      }
      if (readerRole === 'CUSTOMER' && m.senderRole === 'ADMIN') {
        return { ...m, readByCustomer: true }
      }
      return m
    }),
  }
}
