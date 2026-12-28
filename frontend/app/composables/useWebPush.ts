import { useApiClient } from '~/composables/useApiClient'

interface VapidPublicKeyResponse {
  enabled: boolean
  publicKey: string | null
}

export interface WebPushSyncResult {
  ok: boolean
  status: 'SUBSCRIBED' | 'VAPID_DISABLED' | 'UNSUPPORTED' | 'DENIED' | 'FAILED'
  message: string
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const output = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i)
  }
  return output
}

function hasSameServerKey(existingKey: ArrayBuffer | null, expectedKey: Uint8Array): boolean {
  if (!existingKey || existingKey.byteLength !== expectedKey.byteLength) return false
  const current = new Uint8Array(existingKey)
  for (let i = 0; i < current.length; i += 1) {
    if (current[i] !== expectedKey[i]) return false
  }
  return true
}

export function useWebPush() {
  const { apiFetch } = useApiClient()

  async function syncWebPushSubscription(): Promise<WebPushSyncResult> {
    if (!import.meta.client) {
      return { ok: false, status: 'UNSUPPORTED', message: 'Browser tidak mendukung Web Push.' }
    }
    if (
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      typeof Notification === 'undefined'
    ) {
      return {
        ok: false,
        status: 'UNSUPPORTED',
        message: 'Perangkat ini belum mendukung Web Push background.',
      }
    }
    if (Notification.permission !== 'granted') {
      return {
        ok: false,
        status: 'DENIED',
        message: 'Izin notifikasi browser belum diberikan.',
      }
    }

    try {
      const keyRes = await apiFetch<VapidPublicKeyResponse>('/push/public-key')
      if (!keyRes.data.enabled || !keyRes.data.publicKey) {
        return {
          ok: false,
          status: 'VAPID_DISABLED',
          message: 'Notifikasi browser aktif (Web Push latar belakang aktif saat VAPID server diisi).',
        }
      }

      const expectedKey = urlBase64ToUint8Array(keyRes.data.publicKey)
      const registration = await navigator.serviceWorker.ready
      let subscription = await registration.pushManager.getSubscription()
      if (subscription && !hasSameServerKey(subscription.options?.applicationServerKey ?? null, expectedKey)) {
        await subscription.unsubscribe().catch(() => {})
        subscription = null
      }
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        })
      }

      const json = subscription.toJSON()
      const endpoint = json.endpoint
      const p256dh = json.keys?.p256dh
      const auth = json.keys?.auth
      if (!endpoint || !p256dh || !auth) {
        return {
          ok: false,
          status: 'FAILED',
          message: 'Data langganan push perangkat tidak lengkap.',
        }
      }

      await apiFetch<{ id: string; endpoint: string; active: boolean }>('/push/subscriptions', {
        method: 'POST',
        body: {
          endpoint,
          keys: { p256dh, auth },
          userAgent: navigator.userAgent.slice(0, 255),
        },
      })

      return {
        ok: true,
        status: 'SUBSCRIBED',
        message: 'Notifikasi Web Push perangkat tersinkron dengan server Hallopedia.',
      }
    } catch {
      return {
        ok: false,
        status: 'FAILED',
        message: 'Gagal menyinkronkan langganan Web Push saat ini.',
      }
    }
  }

  async function unsubscribeWebPush(): Promise<void> {
    if (!import.meta.client || !('serviceWorker' in navigator)) return
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (!subscription) return
      const endpoint = subscription.endpoint
      await apiFetch<{ deleted: boolean }>('/push/subscriptions', {
        method: 'DELETE',
        body: { endpoint },
        retryOn401: false,
      }).catch(() => {})
      await subscription.unsubscribe().catch(() => {})
    } catch {
      // Abaikan jika browser membatasi akses service worker saat keluar
    }
  }

  return {
    syncWebPushSubscription,
    unsubscribeWebPush,
  }
}
