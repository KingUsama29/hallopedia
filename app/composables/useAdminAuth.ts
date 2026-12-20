import { computed } from 'vue'
import { isValidEmail } from '~/data/orders'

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

const ADMIN_SESSION_STORAGE_KEY = 'hallopedia:admin-session:v1'

const DEFAULT_ADMIN_ACCOUNTS: readonly {
  id: string
  fullName: string
  email: string
  title: string
}[] = [
  {
    id: 'adm-hallopedia-ops',
    fullName: 'Tim Operasional Hallopedia',
    email: 'admin@hallopedia.id',
    title: 'Admin Operasional & Keuangan',
  },
]

function isValidAdminProfile(value: unknown): value is AdminProfile {
  if (!value || typeof value !== 'object') return false
  const c = value as Record<string, unknown>
  return (
    typeof c.id === 'string' &&
    c.role === 'ADMIN' &&
    typeof c.fullName === 'string' &&
    typeof c.email === 'string' &&
    typeof c.title === 'string' &&
    typeof c.loggedInAt === 'string'
  )
}

export function useAdminAuth() {
  const currentAdmin = useState<AdminProfile | null>('hallopedia:admin:session', () => null)
  const isAdminAuthHydrated = useState<boolean>('hallopedia:admin:hydrated', () => false)

  const isAuthenticatedAdmin = computed(() => currentAdmin.value?.role === 'ADMIN')

  function persistSession() {
    if (!import.meta.client) return
    try {
      if (currentAdmin.value) {
        window.localStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify(currentAdmin.value))
      } else {
        window.localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY)
      }
    } catch {
      // Abaikan jika browser membatasi localStorage
    }
  }

  function hydrateAdminAuth() {
    if (!import.meta.client || isAdminAuthHydrated.value) return
    try {
      const raw = window.localStorage.getItem(ADMIN_SESSION_STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (isValidAdminProfile(parsed)) {
          currentAdmin.value = parsed
        }
      }
    } catch {
      currentAdmin.value = null
    } finally {
      isAdminAuthHydrated.value = true
    }
  }

  function loginAdmin(payload: { email: string; secretInput: string }): AdminAuthResult {
    hydrateAdminAuth()
    const email = payload.email.trim().toLowerCase()
    if (!isValidEmail(email)) {
      return { ok: false, error: 'Masukkan alamat email resmi Admin yang valid.' }
    }
    if (payload.secretInput.trim().length < 6) {
      return { ok: false, error: 'Kata sandi Admin minimal 6 karakter.' }
    }
    const matched = DEFAULT_ADMIN_ACCOUNTS.find((a) => a.email === email)
    if (!matched) {
      return {
        ok: false,
        error: 'Email tidak terdaftar sebagai akun Admin operasional (gunakan admin@hallopedia.id untuk pratinjau lokal).',
      }
    }
    const session: AdminProfile = {
      id: matched.id,
      role: 'ADMIN',
      fullName: matched.fullName,
      email: matched.email,
      title: matched.title,
      loggedInAt: new Date().toISOString(),
    }
    currentAdmin.value = session
    persistSession()
    return { ok: true, admin: session }
  }

  function loginPreviewAdmin(): AdminProfile {
    hydrateAdminAuth()
    const base = DEFAULT_ADMIN_ACCOUNTS[0]!
    const session: AdminProfile = {
      id: base.id,
      role: 'ADMIN',
      fullName: base.fullName,
      email: base.email,
      title: base.title,
      loggedInAt: new Date().toISOString(),
    }
    currentAdmin.value = session
    persistSession()
    return session
  }

  function logoutAdmin() {
    currentAdmin.value = null
    persistSession()
  }

  return {
    currentAdmin,
    isAuthenticatedAdmin,
    isAdminAuthHydrated,
    hydrateAdminAuth,
    loginAdmin,
    loginPreviewAdmin,
    logoutAdmin,
  }
}

