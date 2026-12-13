export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export type PwaDevicePlatform = 'IOS' | 'ANDROID' | 'DESKTOP'
export type PwaGuideViewMode = 'SUMMARY' | 'STEPS'

export interface PwaSpotlightBox {
  visible: boolean
  top: number
  left: number
  width: number
  height: number
  label: string
  cardTop: number
  cardRight: number
  arrowLeftOffset: number
}

export function measurePwaSpotlightBox(activeStep: 1 | 2): PwaSpotlightBox {
  const fallback: PwaSpotlightBox = {
    visible: false, top: 16, left: 16, width: 120, height: 44,
    label: 'AREA AKSI & MENU', cardTop: 92, cardRight: 24, arrowLeftOffset: 300,
  }
  if (!import.meta.client) return fallback

  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardWidth = Math.min(416, vw - 32)
  const selectors = activeStep === 1
    ? ['[data-pwa-spotlight="install-cta"]|TOMBOL PASANG APLIKASI', '[data-pwa-spotlight="nav-actions"]|MENU & AKSES PORTAL']
    : ['[data-pwa-spotlight="notif-bell"]|IKON LONCENG NOTIFIKASI', '[data-pwa-spotlight="nav-actions"]|AREA NOTIFIKASI & MENU']

  let foundEl: HTMLElement | null = null
  let foundLabel = 'ELEMEN FITUR'
  for (const entry of selectors) {
    const [selector, label] = entry.split('|')
    for (const node of Array.from(document.querySelectorAll<HTMLElement>(selector!))) {
      const r = node.getBoundingClientRect()
      if (r.width > 16 && r.height > 16 && r.bottom > 8 && r.top < vh - 24) {
        foundEl = node
        foundLabel = label || 'ELEMEN FITUR'
        break
      }
    }
    if (foundEl) break
  }

  if (!foundEl) {
    return {
      ...fallback,
      cardTop: Math.max(76, Math.round(vh * 0.14)),
      cardRight: Math.max(16, Math.round((vw - cardWidth) / 2)),
      arrowLeftOffset: Math.round(cardWidth - 64),
    }
  }

  const rect = foundEl.getBoundingClientRect()
  const pad = 6
  const top = Math.max(6, Math.round(rect.top - pad))
  const left = Math.max(6, Math.round(rect.left - pad))
  const width = Math.min(vw - 12, Math.round(rect.width + pad * 2))
  const height = Math.round(rect.height + pad * 2)
  const rawRight = Math.round(vw - (left + width))
  const cardRight = Math.min(Math.max(16, rawRight), Math.max(16, vw - cardWidth - 16))
  const cardLeft = vw - cardRight - cardWidth
  const arrowLeftOffset = Math.min(cardWidth - 34, Math.max(28, Math.round(left + width / 2 - cardLeft)))
  const preferredTop = top + height + 22
  const cardTop = preferredTop + 380 < vh ? preferredTop : Math.max(20, Math.round(vh - 410))

  return { visible: true, top, left, width, height, label: foundLabel, cardTop, cardRight, arrowLeftOffset }
}

export interface PwaPlatformGuideSpec {
  id: PwaDevicePlatform
  tabLabel: string
  badge: string
  note: string
  steps: [string, string, string]
}

export const PWA_PLATFORM_GUIDES: PwaPlatformGuideSpec[] = [
  {
    id: 'IOS',
    tabLabel: '01 / IPHONE & IPAD',
    badge: 'SAFARI IOS',
    note: 'Apple mewajibkan konfirmasi lewat menu Share Safari untuk memasang aplikasi ke Layar Utama iPhone.',
    steps: [
      'Buka Hallopedia menggunakan browser Safari di iPhone atau iPad Anda.',
      'Ketuk ikon Bagikan (Share) di bilah bawah Safari, lalu pilih "Tambah ke Layar Utama" (Add to Home Screen).',
      'Buka aplikasi Hallopedia dari ikon di Layar Utama, lalu ketuk "Aktifkan Notifikasi Browser".',
    ],
  },
  {
    id: 'ANDROID',
    tabLabel: '02 / ANDROID',
    badge: 'CHROME ANDROID',
    note: 'Mendukung pemasangan 1-klik langsung dari tombol di halaman ini atau melalui menu Chrome.',
    steps: [
      'Ketuk tombol "Pasang Aplikasi Sekarang" di bawah (atau menu titik tiga Chrome → "Instal aplikasi").',
      'Ketuk tombol "Aktifkan Notifikasi" lalu pilih Izinkan (Allow) saat pop-up muncul.',
      'Aplikasi Hallopedia siap dibuka 1-ketuk dari Layar Utama HP lengkap dengan notifikasi Admin.',
    ],
  },
  {
    id: 'DESKTOP',
    tabLabel: '03 / LAPTOP & DESKTOP',
    badge: 'CHROME · EDGE',
    note: 'Tampil sebagai jendela aplikasi mandiri di taskbar Windows atau Dock macOS.',
    steps: [
      'Klik tombol "Pasang Aplikasi Sekarang" di bawah (atau ikon Install di sisi kanan address bar browser).',
      'Klik "Aktifkan Notifikasi" dan pilih Allow agar balasan Admin muncul di sudut layar laptop Anda.',
      'Gunakan tombol "Tes Pratinjau Notifikasi" untuk memastikan notifikasi sistem berjalan lancar.',
    ],
  },
]

/**
 * Kunci localStorage agar pop-up onboarding instalasi & notifikasi
 * hanya muncul 1 kali saja saat pengguna pertama kali masuk aplikasi.
 */
export const PWA_ONBOARDING_STORAGE_KEY = 'hallopedia:pwa:onboarding-seen:v1'

/**
 * Slot gambar pratinjau tampilan aplikasi Hallopedia saat sudah terpasang.
 * Isi dengan path di `public/` (mis. '/images/pwa-install-preview.webp') ketika gambar sudah siap.
 */
export const PWA_INSTALL_PREVIEW_IMAGE_URL: string | null = null

type BadgeNavigator = Navigator & {
  standalone?: boolean
  setAppBadge?: (contents?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null

export function detectDevicePlatform(): PwaDevicePlatform {
  if (!import.meta.client) return 'DESKTOP'
  const ua = window.navigator.userAgent || ''
  const platform = window.navigator.platform || ''
  const maxTouchPoints = window.navigator.maxTouchPoints || 0

  if (/iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)) {
    return 'IOS'
  }
  if (/Android/i.test(ua)) {
    return 'ANDROID'
  }
  return 'DESKTOP'
}

export function syncAppBadgeCount(unreadCount: number) {
  if (!import.meta.client) return
  const nav = window.navigator as BadgeNavigator
  const safeCount = Math.max(0, Math.floor(unreadCount))
  try {
    if (safeCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(safeCount).catch(() => {})
    } else if (safeCount === 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {})
    }
  } catch {
    // Abaikan jika browser membatasi App Badging API di konteks non-PWA
  }
}

export function usePwaStatus() {
  const isPwaInitialized = useState<boolean>('hallopedia:pwa:init', () => false)
  const swReady = useState<boolean>('hallopedia:pwa:sw-ready', () => false)
  const isStandalone = useState<boolean>('hallopedia:pwa:standalone', () => false)
  const canInstallPrompt = useState<boolean>('hallopedia:pwa:can-install', () => false)
  const supportsBadgeApi = useState<boolean>('hallopedia:pwa:badge-api', () => false)
  const detectedPlatform = useState<PwaDevicePlatform>('hallopedia:pwa:platform', () => 'DESKTOP')
  const isInstallGuideOpen = useState<boolean>('hallopedia:pwa:guide-open', () => false)
  const guideViewMode = useState<PwaGuideViewMode>('hallopedia:pwa:guide-mode', () => 'SUMMARY')
  const previewImageUrl = useState<string | null>(
    'hallopedia:pwa:preview-img',
    () => PWA_INSTALL_PREVIEW_IMAGE_URL,
  )
  const notificationPermission = useState<NotificationPermission | 'unsupported'>(
    'hallopedia:pwa:notif-perm',
    () => 'default',
  )

  function refreshNotificationPermission() {
    if (!import.meta.client) return
    notificationPermission.value =
      'Notification' in window ? window.Notification.permission : 'unsupported'
  }

  function hasSeenOnboarding(): boolean {
    if (!import.meta.client) return true
    try {
      return window.localStorage.getItem(PWA_ONBOARDING_STORAGE_KEY) === '1'
    } catch {
      return true
    }
  }

  function markOnboardingSeen() {
    if (!import.meta.client) return
    try {
      window.localStorage.setItem(PWA_ONBOARDING_STORAGE_KEY, '1')
    } catch {
      // Abaikan jika mode penyimpanan privat membatasi localStorage
    }
  }

  function openInstallGuide(initialMode: PwaGuideViewMode = 'SUMMARY') {
    if (import.meta.client) {
      detectedPlatform.value = detectDevicePlatform()
      refreshNotificationPermission()
    }
    guideViewMode.value = initialMode
    isInstallGuideOpen.value = true
  }

  function closeInstallGuide() {
    markOnboardingSeen()
    isInstallGuideOpen.value = false
  }

  function maybeShowFirstVisitOnboarding(): boolean {
    if (!import.meta.client) return false
    if (isStandalone.value || isInstallGuideOpen.value || hasSeenOnboarding()) {
      return false
    }
    detectedPlatform.value = detectDevicePlatform()
    refreshNotificationPermission()
    guideViewMode.value = 'SUMMARY'
    isInstallGuideOpen.value = true
    return true
  }

  function initPwaClient() {
    if (!import.meta.client || isPwaInitialized.value) return
    isPwaInitialized.value = true

    const nav = window.navigator as BadgeNavigator
    detectedPlatform.value = detectDevicePlatform()
    isStandalone.value =
      window.matchMedia('(display-mode: standalone)').matches || Boolean(nav.standalone)
    supportsBadgeApi.value = typeof nav.setAppBadge === 'function'
    refreshNotificationPermission()

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault()
      deferredInstallPrompt = event as BeforeInstallPromptEvent
      canInstallPrompt.value = true
    })

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null
      canInstallPrompt.value = false
      isStandalone.value = true
      markOnboardingSeen()
      isInstallGuideOpen.value = false
    })

    if ('serviceWorker' in window.navigator) {
      void window.navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then(() => {
          swReady.value = true
        })
        .catch(() => {
          swReady.value = false
        })
    }
  }

  async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!import.meta.client || !deferredInstallPrompt) return 'unavailable'
    try {
      await deferredInstallPrompt.prompt()
      const choice = await deferredInstallPrompt.userChoice
      if (choice.outcome === 'accepted') {
        deferredInstallPrompt = null
        canInstallPrompt.value = false
        markOnboardingSeen()
      }
      return choice.outcome
    } catch {
      return 'unavailable'
    }
  }

  async function triggerSmartInstall(): Promise<'accepted' | 'dismissed' | 'guide_opened'> {
    markOnboardingSeen()
    if (canInstallPrompt.value && deferredInstallPrompt) {
      const outcome = await promptInstall()
      if (outcome === 'accepted' || outcome === 'dismissed') {
        return outcome
      }
    }
    openInstallGuide('STEPS')
    return 'guide_opened'
  }

  async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (!import.meta.client || !('Notification' in window)) {
      notificationPermission.value = 'unsupported'
      return 'unsupported'
    }
    try {
      const result = await window.Notification.requestPermission()
      notificationPermission.value = result
      return result
    } catch {
      refreshNotificationPermission()
      return notificationPermission.value
    }
  }

  async function sendPreviewBrowserNotification(payload: {
    title: string
    body: string
    orderId?: string
    unreadCount?: number
  }): Promise<boolean> {
    if (!import.meta.client || !('Notification' in window)) return false
    if (window.Notification.permission !== 'granted') return false

    try {
      if ('serviceWorker' in window.navigator && swReady.value) {
        const reg = await window.navigator.serviceWorker.ready
        if (reg.active) {
          reg.active.postMessage({
            type: 'SHOW_PREVIEW_NOTIFICATION',
            payload,
          })
          return true
        }
      }
      const instance = new window.Notification(payload.title, {
        body: payload.body,
        icon: '/icons/icon-192.png',
      })
      instance.onclick = () => {
        window.focus()
        instance.close()
      }
      return true
    } catch {
      return false
    }
  }

  return {
    swReady,
    isStandalone,
    canInstallPrompt,
    supportsBadgeApi,
    detectedPlatform,
    isInstallGuideOpen,
    guideViewMode,
    previewImageUrl,
    notificationPermission,
    initPwaClient,
    refreshNotificationPermission,
    hasSeenOnboarding,
    markOnboardingSeen,
    openInstallGuide,
    closeInstallGuide,
    maybeShowFirstVisitOnboarding,
    promptInstall,
    triggerSmartInstall,
    requestNotificationPermission,
    sendPreviewBrowserNotification,
  }
}
