export type AppToastTone = 'success' | 'error' | 'info'

export interface AppToastItem {
  id: string
  tone: AppToastTone
  title: string
  message: string
}

const MAX_VISIBLE_TOASTS = 4
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()

function clearToastTimer(id: string) {
  const timer = toastTimers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    toastTimers.delete(id)
  }
}

export function useAppToast() {
  const toasts = useState<AppToastItem[]>('hallopedia:ui:toasts', () => [])

  function dismissToast(id: string) {
    clearToastTimer(id)
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }

  function showToast(options: {
    tone: AppToastTone
    message: string
    title?: string
    durationMs?: number
  }) {
    if (!import.meta.client) return
    const trimmed = options.message.trim()
    if (!trimmed) return

    // Deduplicate identical active message so rapid clicks don't flood the stack
    const existing = toasts.value.find(
      (item) => item.tone === options.tone && item.message === trimmed,
    )
    if (existing) {
      dismissToast(existing.id)
    }

    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const defaultTitle =
      options.tone === 'success'
        ? 'Berhasil'
        : options.tone === 'error'
          ? 'Perlu Perhatian'
          : 'Informasi'
    const nextItem: AppToastItem = {
      id,
      tone: options.tone,
      title: options.title ?? defaultTitle,
      message: trimmed,
    }

    const nextList = [nextItem, ...toasts.value]
    if (nextList.length > MAX_VISIBLE_TOASTS) {
      const removed = nextList.slice(MAX_VISIBLE_TOASTS)
      for (const old of removed) clearToastTimer(old.id)
    }
    toasts.value = nextList.slice(0, MAX_VISIBLE_TOASTS)

    const duration = options.durationMs ?? (options.tone === 'error' ? 6500 : 4500)
    if (duration > 0) {
      const timer = setTimeout(() => {
        dismissToast(id)
      }, duration)
      toastTimers.set(id, timer)
    }
  }

  function toastSuccess(message: string, title?: string) {
    showToast({ tone: 'success', message, title })
  }

  function toastError(message: string, title?: string) {
    showToast({ tone: 'error', message, title })
  }

  function toastInfo(message: string, title?: string) {
    showToast({ tone: 'info', message, title })
  }

  return {
    toasts,
    showToast,
    toastSuccess,
    toastError,
    toastInfo,
    dismissToast,
  }
}

