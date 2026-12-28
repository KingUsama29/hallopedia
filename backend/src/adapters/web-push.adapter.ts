import * as webpush from 'web-push'
import type { AppEnv } from '../config/env.js'

export interface PushTarget {
  id: string
  endpoint: string
  p256dhKey: string
  authKey: string
}

/**
 * Minimal Web Push payload contract.
 * SECURITY: Never include raw chat message bodies, customer phone numbers, emails,
 * or confidential inquiry text — push relays (FCM/Mozilla/Apple) handle this envelope.
 */
export interface MinimalPushPayload {
  title: string
  body: string
  orderId?: string
  targetPath: string
  tag: string
  unreadCount?: number
}

export type PushSendResult =
  | { ok: true }
  | { ok: false; gone: boolean; statusCode?: number; reason: string }

export interface WebPushAdapter {
  readonly enabled: boolean
  readonly publicKey: string | null
  send(target: PushTarget, payload: MinimalPushPayload): Promise<PushSendResult>
}

interface WebPushErrorLike {
  statusCode?: number
  message?: string
}

const PUSH_SOCKET_TIMEOUT_MS = 5_000

export class VapidWebPushAdapter implements WebPushAdapter {
  public readonly enabled: boolean
  public readonly publicKey: string | null
  private readonly privateKey: string | null
  private readonly subject: string | null

  constructor(config: {
    publicKey?: string
    privateKey?: string
    subject?: string
  }) {
    const pub = config.publicKey?.trim() || null
    const priv = config.privateKey?.trim() || null
    const sub = config.subject?.trim() || null
    this.enabled = Boolean(pub && priv && sub)
    this.publicKey = this.enabled ? pub : null
    this.privateKey = this.enabled ? priv : null
    this.subject = this.enabled ? sub : null
  }

  async send(target: PushTarget, payload: MinimalPushPayload): Promise<PushSendResult> {
    if (!this.enabled || !this.publicKey || !this.privateKey || !this.subject) {
      return { ok: false, gone: false, reason: 'VAPID_NOT_CONFIGURED' }
    }

    try {
      await webpush.sendNotification(
        {
          endpoint: target.endpoint,
          keys: {
            p256dh: target.p256dhKey,
            auth: target.authKey,
          },
        },
        JSON.stringify(payload),
        {
          TTL: 3600,
          timeout: PUSH_SOCKET_TIMEOUT_MS,
          vapidDetails: {
            subject: this.subject,
            publicKey: this.publicKey,
            privateKey: this.privateKey,
          },
        },
      )
      return { ok: true }
    } catch (error) {
      const err = error as WebPushErrorLike
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : undefined
      const gone = statusCode === 404 || statusCode === 410
      const reason = typeof err?.message === 'string' ? err.message : 'PUSH_DELIVERY_FAILED'
      return statusCode !== undefined
        ? { ok: false, gone, statusCode, reason }
        : { ok: false, gone, reason }
    }
  }
}

export class MemoryWebPushAdapter implements WebPushAdapter {
  public readonly enabled: boolean
  public readonly publicKey: string | null
  public readonly deliveries: Array<{ target: PushTarget; payload: MinimalPushPayload }> = []
  public readonly goneEndpoints = new Set<string>()

  constructor(options?: { enabled?: boolean; publicKey?: string }) {
    this.enabled = options?.enabled ?? true
    this.publicKey = this.enabled
      ? (options?.publicKey ?? 'BTestVapidPublicKeyHallopediaStage7ADeterministic0123456789ABCDEF')
      : null
  }

  async send(target: PushTarget, payload: MinimalPushPayload): Promise<PushSendResult> {
    if (!this.enabled) {
      return { ok: false, gone: false, reason: 'VAPID_NOT_CONFIGURED' }
    }
    if (this.goneEndpoints.has(target.endpoint)) {
      return { ok: false, gone: true, statusCode: 410, reason: 'Subscription expired (410 Gone)' }
    }
    this.deliveries.push({ target, payload })
    return { ok: true }
  }

  reset(): void {
    this.deliveries.length = 0
    this.goneEndpoints.clear()
  }
}

export function createWebPushAdapter(
  env: Pick<AppEnv, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>,
): WebPushAdapter {
  return new VapidWebPushAdapter({
    ...(env.VAPID_PUBLIC_KEY ? { publicKey: env.VAPID_PUBLIC_KEY } : {}),
    ...(env.VAPID_PRIVATE_KEY ? { privateKey: env.VAPID_PRIVATE_KEY } : {}),
    ...(env.VAPID_SUBJECT ? { subject: env.VAPID_SUBJECT } : {}),
  })
}
