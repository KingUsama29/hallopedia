import { computed } from 'vue'
import { isValidEmail } from '~/data/orders'
import { ApiClientError, hasSessionHintCookie, useApiClient } from './useApiClient'
import { disconnectRealtimeEvents } from './useRealtimeEvents'
import { useWebPush } from './useWebPush'

interface ServerAuthProfile {
  id: string
  email: string
  fullName: string
  whatsappNumber: string
  brandName: string
  role: 'CUSTOMER' | 'ADMIN'
  createdAt: string
}

export interface AdminProfile {
  id: string
  role: 'ADMIN'
  fullName: string
  email: string
  title: string
  loggedInAt: string
}

export type AdminAuthResult =
  | { ok: true; admin: AdminProfile }
  | { ok: false; error: string }

let adminHydrationInFlight: Promise<AdminProfile | null> | null = null

function toAdminProfile(dto: ServerAuthProfile): AdminProfile {
  return {
    id: dto.id,
    role: 'ADMIN',
    fullName: dto.fullName,
    email: dto.email,
    title: 'Admin Operasional & Keuangan',
    loggedInAt: new Date().toISOString(),
  }
}

export function useAdminAuth() {
  const { apiFetch } = useApiClient()
  const { unsubscribeWebPush } = useWebPush()
  const currentAdmin = useState<AdminProfile | null>('hallopedia:admin:session', () => null)
  const isAdminAuthHydrated = useState<boolean>('hallopedia:admin:hydrated', () => false)
  const currentCustomer = useState<unknown>('hallopedia:auth:customer', () => null)

  const isAuthenticatedAdmin = computed(() => currentAdmin.value?.role === 'ADMIN')

  async function hydrateAdminAuth(forceReload = false): Promise<AdminProfile | null> {
    if (!import.meta.client) return null
    if (isAdminAuthHydrated.value && !forceReload) {
      return currentAdmin.value
    }
    if (!forceReload && !hasSessionHintCookie()) {
      currentAdmin.value = null
      isAdminAuthHydrated.value = true
      return null
    }
    if (adminHydrationInFlight && !forceReload) {
      return adminHydrationInFlight
    }

    adminHydrationInFlight = apiFetch<ServerAuthProfile>('/admin/session')
      .then((res) => {
        if (res.data.role === 'ADMIN') {
          currentAdmin.value = toAdminProfile(res.data)
        } else {
          currentAdmin.value = null
        }
        return currentAdmin.value
      })
      .catch(() => {
        currentAdmin.value = null
        return null
      })
      .finally(() => {
        isAdminAuthHydrated.value = true
        adminHydrationInFlight = null
      })

    return adminHydrationInFlight
  }

  async function loginAdmin(payload: {
    email: string
    secretInput: string
  }): Promise<AdminAuthResult> {
    const email = payload.email.trim().toLowerCase()
    if (!isValidEmail(email)) {
      return { ok: false, error: 'Masukkan alamat email resmi Admin yang valid.' }
    }
    if (payload.secretInput.length < 1) {
      return { ok: false, error: 'Kata sandi Admin wajib diisi.' }
    }

    try {
      const res = await apiFetch<ServerAuthProfile>('/admin/auth/login', {
        method: 'POST',
        body: {
          email,
          password: payload.secretInput,
        },
        retryOn401: false,
      })

      if (res.data.role !== 'ADMIN') {
        currentAdmin.value = null
        return { ok: false, error: 'Akun tidak memiliki hak akses Admin operasional.' }
      }

      const admin = toAdminProfile(res.data)
      currentCustomer.value = null
      currentAdmin.value = admin
      isAdminAuthHydrated.value = true
      return { ok: true, admin }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Gagal masuk ke portal Admin operasional.'
      return { ok: false, error: message }
    }
  }

  async function logoutAdmin(options?: { allDevices?: boolean }): Promise<void> {
    disconnectRealtimeEvents()
    await unsubscribeWebPush()
    try {
      await apiFetch<{ loggedOut: boolean }>('/auth/logout', {
        method: 'POST',
        body: { allDevices: options?.allDevices ?? true },
        retryOn401: false,
      })
    } catch {
      // Tetap bersihkan state lokal meskipun sesi server sudah kedaluwarsa
    } finally {
      currentAdmin.value = null
      isAdminAuthHydrated.value = true
    }
  }

  return {
    currentAdmin,
    isAuthenticatedAdmin,
    isAdminAuthHydrated,
    hydrateAdminAuth,
    loginAdmin,
    logoutAdmin,
  }
}
