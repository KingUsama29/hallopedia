import type { CookieOptions, Response } from 'express'
import type { AppEnv } from '../config/env.js'
import { AppError, asyncHandler, sendSuccess } from '../domain/errors.js'
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  SESSION_HINT_COOKIE_NAME,
} from '../middlewares/auth.middleware.js'
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  type AuthService,
  type AuthTokenPair,
} from '../services/auth.service.js'
import type {
  ChangePasswordInput,
  LoginInput,
  LogoutInput,
  RegisterCustomerInput,
  UpdateMeInput,
} from '../validators/auth.validator.js'

function buildBaseCookieOptions(env: Pick<AppEnv, 'NODE_ENV'>): CookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
  }
}

function setAuthCookies(
  res: Response,
  env: Pick<AppEnv, 'NODE_ENV'>,
  tokens: AuthTokenPair,
): void {
  const base = buildBaseCookieOptions(env)
  res.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
    ...base,
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  })
  res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...base,
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  })
  // Non-secret UI hint only (never trusted by backend auth guards) to prevent anonymous 401 refresh bursts
  res.cookie(SESSION_HINT_COOKIE_NAME, '1', {
    httpOnly: false,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  })
}

function clearAuthCookies(res: Response, env: Pick<AppEnv, 'NODE_ENV'>): void {
  const base = buildBaseCookieOptions(env)
  res.clearCookie(ACCESS_COOKIE_NAME, { ...base, path: '/' })
  res.clearCookie(REFRESH_COOKIE_NAME, { ...base, path: '/api/auth' })
  res.clearCookie(SESSION_HINT_COOKIE_NAME, {
    httpOnly: false,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  })
}

export function createAuthController(authService: AuthService, env: Pick<AppEnv, 'NODE_ENV'>) {
  return {
    registerCustomer: asyncHandler(async (req, res) => {
      const input = req.body as RegisterCustomerInput
      const result = await authService.registerCustomer(input)
      setAuthCookies(res, env, result.tokens)
      sendSuccess(res, 201, 'Pendaftaran akun pelanggan berhasil.', result.profile)
    }),

    loginCustomer: asyncHandler(async (req, res) => {
      const input = req.body as LoginInput
      const result = await authService.loginByRole(input, 'CUSTOMER')
      setAuthCookies(res, env, result.tokens)
      sendSuccess(res, 200, 'Berhasil masuk ke akun pelanggan.', result.profile)
    }),

    loginAdmin: asyncHandler(async (req, res) => {
      const input = req.body as LoginInput
      const result = await authService.loginByRole(input, 'ADMIN')
      setAuthCookies(res, env, result.tokens)
      sendSuccess(res, 200, 'Berhasil masuk ke portal Admin operasional.', result.profile)
    }),

    refreshSession: asyncHandler(async (req, res) => {
      const cookies = req.cookies as Record<string, unknown> | undefined
      const refreshToken = cookies?.[REFRESH_COOKIE_NAME]
      if (typeof refreshToken !== 'string' || refreshToken.trim().length === 0) {
        clearAuthCookies(res, env)
        throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Sesi pembaruan tidak ditemukan.')
      }

      try {
        const result = await authService.refreshSession(refreshToken.trim())
        setAuthCookies(res, env, result.tokens)
        sendSuccess(res, 200, 'Sesi autentikasi berhasil diperbarui.', result.profile)
      } catch (error) {
        clearAuthCookies(res, env)
        throw error
      }
    }),

    logout: asyncHandler(async (req, res) => {
      const input = req.body as LogoutInput
      const cookies = req.cookies as Record<string, unknown> | undefined
      const authHeader = req.get('authorization')
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined
      const accessToken =
        typeof cookies?.[ACCESS_COOKIE_NAME] === 'string'
          ? cookies[ACCESS_COOKIE_NAME]
          : bearerToken
      const refreshToken =
        typeof cookies?.[REFRESH_COOKIE_NAME] === 'string'
          ? cookies[REFRESH_COOKIE_NAME]
          : undefined

      const actor = authService.resolveActorFromTokens({ accessToken, refreshToken })
      if (actor) {
        await authService.logout(actor, input.allDevices)
      }
      clearAuthCookies(res, env)
      sendSuccess(res, 200, 'Berhasil keluar dari sesi.', { loggedOut: true })
    }),

    getMe: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const profile = await authService.getMe(req.user.id)
      sendSuccess(res, 200, 'Profil pengguna berhasil dimuat.', profile)
    }),

    updateMe: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const input = req.body as UpdateMeInput
      const profile = await authService.updateMe(req.user.id, input)
      sendSuccess(res, 200, 'Profil pengguna berhasil diperbarui.', profile)
    }),

    changePassword: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const input = req.body as ChangePasswordInput
      const result = await authService.changePassword(req.user.id, input)
      setAuthCookies(res, env, result.tokens)
      sendSuccess(
        res,
        200,
        'Kata sandi berhasil diperbarui. Sesi pada perangkat lain telah dicabut.',
        result.profile,
      )
    }),

    getAdminSession: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const profile = await authService.getMe(req.user.id)
      sendSuccess(res, 200, 'Sesi Admin operasional terverifikasi.', profile)
    }),
  }
}

