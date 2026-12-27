import { computed, nextTick } from 'vue'

export type AdminThemeMode = 'light' | 'dark'

interface StoredAdminPreferences {
  theme: AdminThemeMode
  sidebarCollapsed: boolean
}

const ADMIN_PREFS_STORAGE_KEY = 'hallopedia:admin-prefs:v1'

export function useAdminPreferences() {
  const adminTheme = useState<AdminThemeMode>('hallopedia:admin:theme', () => 'light')
  const isSidebarCollapsed = useState<boolean>('hallopedia:admin:sidebar-collapsed', () => false)
  const isPrefsHydrated = useState<boolean>('hallopedia:admin:prefs-hydrated', () => false)

  const isDark = computed(() => adminTheme.value === 'dark')

  function persistPreferences() {
    if (!import.meta.client) return
    try {
      const payload: StoredAdminPreferences = {
        theme: adminTheme.value,
        sidebarCollapsed: isSidebarCollapsed.value,
      }
      window.localStorage.setItem(ADMIN_PREFS_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Abaikan jika browser membatasi localStorage
    }
  }

  function hydrateAdminPreferences() {
    if (!import.meta.client || isPrefsHydrated.value) return
    try {
      const raw = window.localStorage.getItem(ADMIN_PREFS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredAdminPreferences>
        if (parsed.theme === 'light' || parsed.theme === 'dark') {
          adminTheme.value = parsed.theme
        }
        if (typeof parsed.sidebarCollapsed === 'boolean') {
          isSidebarCollapsed.value = parsed.sidebarCollapsed
        }
      }
    } catch {
      adminTheme.value = 'light'
      isSidebarCollapsed.value = false
    } finally {
      isPrefsHydrated.value = true
    }
  }

  function setAdminTheme(next: AdminThemeMode) {
    adminTheme.value = next
    persistPreferences()
  }

  function toggleAdminTheme(event?: MouseEvent) {
    const nextTheme: AdminThemeMode = adminTheme.value === 'dark' ? 'light' : 'dark'
    if (!import.meta.client) {
      setAdminTheme(nextTheme)
      return
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const doc = document as Document & {
      startViewTransition?: (callback: () => void | Promise<void>) => { ready: Promise<void> }
    }

    if (prefersReducedMotion || typeof doc.startViewTransition !== 'function') {
      setAdminTheme(nextTheme)
      return
    }

    const x = event?.clientX ?? window.innerWidth - 96
    const y = event?.clientY ?? 36
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    )

    try {
      const transition = doc.startViewTransition(async () => {
        setAdminTheme(nextTheme)
        await nextTick()
      })
      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${Math.ceil(endRadius)}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 520,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            },
          )
        })
        .catch(() => {
          // Fallback bila browser membatalkan animasi view transition
        })
    } catch {
      setAdminTheme(nextTheme)
    }
  }

  function toggleSidebarCollapsed() {
    isSidebarCollapsed.value = !isSidebarCollapsed.value
    persistPreferences()
  }

  return {
    adminTheme,
    isDark,
    isSidebarCollapsed,
    isPrefsHydrated,
    hydrateAdminPreferences,
    setAdminTheme,
    toggleAdminTheme,
    toggleSidebarCollapsed,
  }
}

