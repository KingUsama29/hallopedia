export interface ApiFieldError {
  field: string
  message: string
}

export interface ApiSuccessEnvelope<T> {
  success: true
  message: string
  data: T
  meta?: {
    page?: number
    limit?: number
    total?: number
  }
}

export interface ApiErrorEnvelope {
  success: false
  message: string
  code: string
  errors?: ApiFieldError[]
}

export class ApiClientError extends Error {
  public readonly statusCode: number
  public readonly code: string
  public readonly errors?: ApiFieldError[]

  constructor(statusCode: number, code: string, message: string, errors?: ApiFieldError[]) {
    super(message)
    this.name = 'ApiClientError'
    this.statusCode = statusCode
    this.code = code
    if (errors !== undefined) {
      this.errors = errors
    }
  }
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: Record<string, unknown> | FormData
  query?: Record<string, string | number | boolean | undefined>
  headers?: Record<string, string>
  retryOn401?: boolean
}

const NO_REFRESH_RETRY_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/admin/auth/login',
])

let refreshInFlight: Promise<boolean> | null = null

function parseApiError(error: unknown): ApiClientError {
  if (error instanceof ApiClientError) {
    return error
  }

  const errObj = error as {
    statusCode?: number
    status?: number
    response?: { status?: number; _data?: unknown }
    data?: unknown
  } | null

  const statusCode = errObj?.statusCode ?? errObj?.status ?? errObj?.response?.status ?? 0
  const payload = (errObj?.data ?? errObj?.response?._data) as Partial<ApiErrorEnvelope> | undefined

  if (payload && typeof payload === 'object' && typeof payload.message === 'string') {
    const firstFieldError = Array.isArray(payload.errors) ? payload.errors[0]?.message : undefined
    return new ApiClientError(
      statusCode || 400,
      typeof payload.code === 'string' ? payload.code : 'API_ERROR',
      firstFieldError || payload.message,
      Array.isArray(payload.errors) ? payload.errors : undefined,
    )
  }

  if (statusCode === 0) {
    return new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server Hallopedia. Pastikan layanan backend sedang aktif.',
    )
  }

  return new ApiClientError(
    statusCode,
    'HTTP_ERROR',
    'Permintaan tidak dapat diproses saat ini. Silakan coba kembali.',
  )
}

export const SESSION_HINT_COOKIE_NAME = 'hp_session'

export function hasSessionHintCookie(): boolean {
  if (!import.meta.client || typeof document === 'undefined') {
    return false
  }
  return document.cookie
    .split(';')
    .some((entry) => entry.trim() === `${SESSION_HINT_COOKIE_NAME}=1`)
}

export function useApiClient() {
  const config = useRuntimeConfig()
  const baseUrl = String(config.public.apiBase || '/api').replace(/\/+$/, '')

  async function tryRefreshSession(): Promise<boolean> {
    if (refreshInFlight) {
      return refreshInFlight
    }

    refreshInFlight = $fetch<ApiSuccessEnvelope<unknown>>(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'HallopediaClient',
      },
    })
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null
      })

    return refreshInFlight
  }

  async function apiFetch<T>(
    path: string,
    options?: ApiFetchOptions,
  ): Promise<ApiSuccessEnvelope<T>> {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    const url = `${baseUrl}${normalizedPath}`

    const execute = () =>
      $fetch<ApiSuccessEnvelope<T>>(url, {
        method: options?.method ?? 'GET',
        body: options?.body,
        query: options?.query,
        credentials: 'include',
        headers: {
          'X-Requested-With': 'HallopediaClient',
          ...options?.headers,
        },
      })

    try {
      return await execute()
    } catch (error) {
      const parsed = parseApiError(error)
      const allowRetry =
        options?.retryOn401 !== false &&
        parsed.statusCode === 401 &&
        !NO_REFRESH_RETRY_PATHS.has(normalizedPath)

      if (allowRetry) {
        const refreshed = await tryRefreshSession()
        if (refreshed) {
          try {
            return await execute()
          } catch (retryError) {
            throw parseApiError(retryError)
          }
        }
      }

      throw parsed
    }
  }

  return {
    apiFetch,
  }
}

