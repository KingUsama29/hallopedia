import {
  isValidEmail,
  isValidIndonesianWhatsapp,
  normalizeWhatsappNumber,
  type CustomerProfile,
} from '~/data/orders'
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

export type AuthActionResult =
  | { ok: true; customer: CustomerProfile }
  | { ok: false; error: string }

let customerHydrationInFlight: Promise<CustomerProfile | null> | null = null

function toCustomerProfile(dto: ServerAuthProfile): CustomerProfile {
  return {
    id: dto.id,
    fullName: dto.fullName,
    email: dto.email,
    whatsappNumber: dto.whatsappNumber,
    brandName: dto.brandName,
    createdAt: dto.createdAt,
  }
}

export function useCustomerAuth() {
  const { apiFetch } = useApiClient()
  const { unsubscribeWebPush } = useWebPush()
  const currentCustomer = useState<CustomerProfile | null>('hallopedia:auth:customer', () => null)
  const isAuthHydrated = useState<boolean>('hallopedia:auth:hydrated', () => false)
  const currentAdmin = useState<unknown>('hallopedia:admin:session', () => null)

  async function hydrateAuth(forceReload = false): Promise<CustomerProfile | null> {
    if (!import.meta.client) return null
    if (isAuthHydrated.value && !forceReload) {
      return currentCustomer.value
    }
    if (!forceReload && !hasSessionHintCookie()) {
      currentCustomer.value = null
      isAuthHydrated.value = true
      return null
    }
    if (customerHydrationInFlight && !forceReload) {
      return customerHydrationInFlight
    }

    customerHydrationInFlight = apiFetch<ServerAuthProfile>('/auth/me')
      .then((res) => {
        if (res.data.role === 'CUSTOMER') {
          currentCustomer.value = toCustomerProfile(res.data)
        } else {
          currentCustomer.value = null
        }
        return currentCustomer.value
      })
      .catch(() => {
        currentCustomer.value = null
        return null
      })
      .finally(() => {
        isAuthHydrated.value = true
        customerHydrationInFlight = null
      })

    return customerHydrationInFlight
  }

  async function registerCustomer(payload: {
    fullName: string
    email: string
    whatsappNumber: string
    brandName: string
    secretInput: string
  }): Promise<AuthActionResult> {
    const fullName = payload.fullName.trim()
    const email = payload.email.trim().toLowerCase()
    const brandName = payload.brandName.trim()

    if (fullName.length < 2) {
      return { ok: false, error: 'Nama lengkap minimal 2 karakter.' }
    }
    if (!isValidEmail(email)) {
      return { ok: false, error: 'Format alamat email tidak valid.' }
    }
    if (!isValidIndonesianWhatsapp(payload.whatsappNumber)) {
      return { ok: false, error: 'Nomor WhatsApp harus aktif di Indonesia (misal: 081234567890).' }
    }
    if (payload.secretInput.length < 8) {
      return { ok: false, error: 'Kata sandi minimal 8 karakter.' }
    }

    try {
      const res = await apiFetch<ServerAuthProfile>('/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          whatsappNumber: normalizeWhatsappNumber(payload.whatsappNumber),
          brandName,
          password: payload.secretInput,
        },
        retryOn401: false,
      })

      const customer = toCustomerProfile(res.data)
      currentAdmin.value = null
      currentCustomer.value = customer
      isAuthHydrated.value = true
      return { ok: true, customer }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Pendaftaran akun gagal. Silakan coba kembali.'
      return { ok: false, error: message }
    }
  }

  async function loginCustomer(payload: {
    email: string
    secretInput: string
  }): Promise<AuthActionResult> {
    const email = payload.email.trim().toLowerCase()
    if (!isValidEmail(email)) {
      return { ok: false, error: 'Masukkan alamat email yang valid.' }
    }
    if (payload.secretInput.length < 1) {
      return { ok: false, error: 'Kata sandi wajib diisi.' }
    }

    try {
      const res = await apiFetch<ServerAuthProfile>('/auth/login', {
        method: 'POST',
        body: {
          email,
          password: payload.secretInput,
        },
        retryOn401: false,
      })

      const customer = toCustomerProfile(res.data)
      currentAdmin.value = null
      currentCustomer.value = customer
      isAuthHydrated.value = true
      return { ok: true, customer }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Gagal masuk ke akun pelanggan. Silakan coba kembali.'
      return { ok: false, error: message }
    }
  }

  async function updateCustomerProfile(payload: {
    fullName: string
    whatsappNumber: string
    brandName: string
  }): Promise<AuthActionResult> {
    const fullName = payload.fullName.trim()
    const brandName = payload.brandName.trim()

    if (fullName.length < 2 || fullName.length > 120) {
      return { ok: false, error: 'Nama lengkap harus antara 2 hingga 120 karakter.' }
    }
    if (brandName.length < 2 || brandName.length > 120) {
      return { ok: false, error: 'Nama brand / usaha harus antara 2 hingga 120 karakter.' }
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

      const customer = toCustomerProfile(res.data)
      currentCustomer.value = customer
      return { ok: true, customer }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Gagal memperbarui profil akun. Silakan coba kembali.'
      return { ok: false, error: message }
    }
  }

  async function changeCustomerPassword(payload: {
    currentPassword: string
    newPassword: string
  }): Promise<{ ok: true } | { ok: false; error: string }> {
    const encoder = new TextEncoder()
    if (!payload.currentPassword) {
      return { ok: false, error: 'Masukkan kata sandi saat ini terlebih dahulu.' }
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
      if (res.data.role === 'CUSTOMER') {
        currentCustomer.value = toCustomerProfile(res.data)
      }
      return { ok: true }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Gagal mengganti kata sandi saat ini. Silakan coba kembali.'
      return { ok: false, error: message }
    }
  }

  async function logoutCustomer(options?: { allDevices?: boolean }): Promise<void> {
    disconnectRealtimeEvents()
    await unsubscribeWebPush()
    try {
      await apiFetch<{ loggedOut: boolean }>('/auth/logout', {
        method: 'POST',
        body: { allDevices: Boolean(options?.allDevices) },
        retryOn401: false,
      })
    } catch {
      // Tetap bersihkan state lokal meskipun sesi server sudah kedaluwarsa
    } finally {
      currentCustomer.value = null
      isAuthHydrated.value = true
    }
  }

  return {
    currentCustomer,
    isAuthHydrated,
    hydrateAuth,
    registerCustomer,
    loginCustomer,
    updateCustomerProfile,
    changeCustomerPassword,
    logoutCustomer,
  }
}
