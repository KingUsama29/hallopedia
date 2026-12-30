import { computed } from 'vue'
import { isValidEmail, isValidIndonesianWhatsapp, normalizeWhatsappNumber } from '~/data/orders'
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
  whatsappNumber: string
  brandName: string
  title: string
  createdAt: string
  loggedInAt: string
}

export type AdminAuthResult =
  | { ok: true; admin: AdminProfile }
  | { ok: false; error: string }

let adminHydrationInFlight: Promise<AdminProfile | null> | null = null

function toAdminProfile(dto: ServerAuthProfile, preserveLoggedInAt?: string): AdminProfile {
  return {
    id: dto.id,
    role: 'ADMIN',
    fullName: dto.fullName,
    email: dto.email,
    whatsappNumber: dto.whatsappNumber,
    brandName: dto.brandName,
    title: 'Admin Operasional & Keuangan',
    createdAt: dto.createdAt,
    loggedInAt: preserveLoggedInAt ?? new Date().toISOString(),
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

  async function updateAdminProfile(payload: {
    fullName: string
    whatsappNumber: string
    brandName: string
  }): Promise<AdminAuthResult> {
    const fullName = payload.fullName.trim()
    const brandName = payload.brandName.trim()

    if (fullName.length < 2 || fullName.length > 120) {
      return { ok: false, error: 'Nama tampil Admin harus antara 2 hingga 120 karakter.' }
    }
    if (brandName.length < 2 || brandName.length > 120) {
      return { ok: false, error: 'Nama unit / organisasi harus antara 2 hingga 120 karakter.' }
    }
    if (!isValidIndonesianWhatsapp(payload.whatsappNumber)) {
      return { ok: false, error: 'Nomor WhatsApp harus aktif di Indonesia (misal: 081234567890).' }
    }

    try {
      const res = await apiFetch<ServerAuthProfile>('/auth/me', {
        method: 'PATCH',
        body: {
          fullName,
          whatsappNumber: normalizeWhatsappNumber(payload.whatsappNumber),
          brandName,
        },
      })
      const admin = toAdminProfile(res.data, currentAdmin.value?.loggedInAt)
      currentAdmin.value = admin
      return { ok: true, admin }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Gagal memperbarui profil Admin. Silakan coba kembali.'
      return { ok: false, error: message }
    }
  }

  async function changeAdminPassword(payload: {
    currentPassword: string
    newPassword: string
  }): Promise<{ ok: true } | { ok: false; error: string }> {
    const encoder = new TextEncoder()
    if (!payload.currentPassword) {
      return { ok: false, error: 'Masukkan kata sandi Admin saat ini terlebih dahulu.' }
    }
    if (payload.newPassword.length < 8) {
      return { ok: false, error: 'Kata sandi baru minimal 8 karakter.' }
    }
    if (encoder.encode(payload.newPassword).length > 72) {
      return { ok: false, error: 'Kata sandi baru maksimal 72 byte UTF-8.' }
    }
    if (payload.currentPassword === payload.newPassword) {
      return { ok: false, error: 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.' }
    }

    try {
      const res = await apiFetch<ServerAuthProfile>('/auth/me/password', {
        method: 'PATCH',
        body: {
          currentPassword: payload.currentPassword,
          newPassword: payload.newPassword,
        },
      })
      if (res.data.role === 'ADMIN') {
        currentAdmin.value = toAdminProfile(res.data, currentAdmin.value?.loggedInAt)
      }
      return { ok: true }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Gagal memperbarui kata sandi Admin. Silakan coba kembali.'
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
    updateAdminProfile,
    changeAdminPassword,
    logoutAdmin,
  }
}
