import { randomUUID } from 'node:crypto'
import type { UserRole } from '../middlewares/auth.middleware.js'

export type RealtimeEventName =
  | 'connected'
  | 'chat.message'
  | 'chat.read'
  | 'chat.typing'
  | 'inquiry.created'
  | 'inquiry.message'
  | 'inquiry.read'
  | 'inquiry.resolved'

export interface RealtimeSubscriber {
  readonly id: string
  readonly userId: string
  readonly role: UserRole
  send: (event: RealtimeEventName, payload: unknown) => void
  close: () => void
}

const MAX_CONNECTIONS_PER_USER = 8
const MAX_GLOBAL_CONNECTIONS = 1000

export class EventHub {
  private readonly subscribers = new Map<string, RealtimeSubscriber>()

  subscribe(params: {
    userId: string
    role: UserRole
    send: (event: RealtimeEventName, payload: unknown) => void
    close: () => void
  }): string {
    const id = randomUUID()
    const userConnections: RealtimeSubscriber[] = []
    for (const sub of this.subscribers.values()) {
      if (sub.userId === params.userId) {
        userConnections.push(sub)
      }
    }

    // Prevent file-descriptor exhaustion by evicting oldest connections beyond per-user cap
    while (userConnections.length >= MAX_CONNECTIONS_PER_USER) {
      const oldest = userConnections.shift()
      if (!oldest) break
      this.subscribers.delete(oldest.id)
      try {
        oldest.close()
      } catch {
        // Ignore already-closed transport during eviction
      }
    }

    // Enforce global connection cap to prevent multi-account FD exhaustion
    if (this.subscribers.size >= MAX_GLOBAL_CONNECTIONS) {
      const oldestGlobal = this.subscribers.values().next().value
      if (oldestGlobal) {
        this.subscribers.delete(oldestGlobal.id)
        try {
          oldestGlobal.close()
        } catch {
          // Ignore already-closed transport during eviction
        }
      }
    }

    this.subscribers.set(id, {
      id,
      userId: params.userId,
      role: params.role,
      send: params.send,
      close: params.close,
    })

    return id
  }

  unsubscribe(subscriberId: string): void {
    this.subscribers.delete(subscriberId)
  }

  disconnectUser(userId: string): number {
    let closed = 0
    for (const sub of [...this.subscribers.values()]) {
      if (sub.userId !== userId) continue
      this.subscribers.delete(sub.id)
      closed += 1
      try {
        sub.close()
      } catch {
        // Ignore already-closed transport during forced revocation
      }
    }
    return closed
  }

  publishToUser(userId: string, event: RealtimeEventName, payload: unknown): number {
    let delivered = 0
    for (const sub of this.subscribers.values()) {
      if (sub.userId !== userId) continue
      if (this.safeDeliver(sub, event, payload)) {
        delivered += 1
      }
    }
    return delivered
  }

  publishToAdmins(event: RealtimeEventName, payload: unknown): number {
    let delivered = 0
    for (const sub of this.subscribers.values()) {
      if (sub.role !== 'ADMIN') continue
      if (this.safeDeliver(sub, event, payload)) {
        delivered += 1
      }
    }
    return delivered
  }

  getActiveConnectionCount(): number {
    return this.subscribers.size
  }

  closeAll(): void {
    const active = [...this.subscribers.values()]
    this.subscribers.clear()
    for (const sub of active) {
      try {
        sub.close()
      } catch {
        // Ignore shutdown transport errors
      }
    }
  }

  private safeDeliver(
    sub: RealtimeSubscriber,
    event: RealtimeEventName,
    payload: unknown,
  ): boolean {
    try {
      sub.send(event, payload)
      return true
    } catch {
      this.subscribers.delete(sub.id)
      try {
        sub.close()
      } catch {
        // Ignore close error on dead socket
      }
      return false
    }
  }
}
