import { randomBytes } from 'node:crypto'
import type { PrismaClient, UserRole } from '@prisma/client'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'
import {
  AccessTokenPayloadSchema,
  JWT_AUDIENCE,
  type AuthUser,
} from '../middlewares/auth.middleware.js'
import type {
  ChangePasswordInput,
  LoginInput,
  RegisterCustomerInput,
  UpdateMeInput,
} from '../validators/auth.validator.js'

const BCRYPT_ROUNDS = 12
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60
const MAX_FAILED_LOGIN_ATTEMPTS = 5
const LOCKOUT_DURATION_MS = 15 * 60 * 1000

const RefreshTokenPayloadSchema = z.object({
  sub: z.string().uuid(),
  role: z.enum(['CUSTOMER', 'ADMIN']),
  tv: z.number().int().nonnegative(),
  typ: z.literal('refresh'),
})

export interface AuthProfileDto {
  id: string
  email: string
  fullName: string
  whatsappNumber: string
  brandName: string
  role: UserRole
  createdAt: string
}

export interface AuthTokenPair {
  accessToken: string
  refreshToken: string
}

export interface AuthSessionResult {
  profile: AuthProfileDto
  tokens: AuthTokenPair
}

const SAFE_PROFILE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  whatsappNumber: true,
  brandName: true,
  role: true,
  createdAt: true,
} as const

function toAuthProfileDto(row: {
  id: string
  email: string
  fullName: string
  whatsappNumber: string
  brandName: string
  role: UserRole
  createdAt: Date
}): AuthProfileDto {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    whatsappNumber: row.whatsappNumber,
    brandName: row.brandName,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
  }
}

let cachedDummyHashPromise: Promise<string> | null = null

function getDummyBcryptHash(): Promise<string> {
  if (!cachedDummyHashPromise) {
    cachedDummyHashPromise = bcrypt.hash(randomBytes(24).toString('hex'), BCRYPT_ROUNDS)
  }
  return cachedDummyHashPromise
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET' | 'JWT_ISSUER'>,
    private readonly onSessionsRevoked?: (userId: string) => void,
  ) {}

  private signTokenPair(user: { id: string; role: UserRole; tokenVersion: number }): AuthTokenPair {
    const accessToken = jwt.sign(
      {
        sub: user.id,
        role: user.role,
        tv: user.tokenVersion,
        typ: 'access',
      },
      this.env.JWT_ACCESS_SECRET,
      {
        algorithm: 'HS256',
        issuer: this.env.JWT_ISSUER,
        audience: JWT_AUDIENCE,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      },
    )

    const refreshToken = jwt.sign(
      {
        sub: user.id,
        role: user.role,
        tv: user.tokenVersion,
        typ: 'refresh',
      },
      this.env.JWT_REFRESH_SECRET,
      {
        algorithm: 'HS256',
        issuer: this.env.JWT_ISSUER,
        audience: JWT_AUDIENCE,
        expiresIn: REFRESH_TOKEN_TTL_SECONDS,
      },
    )

    return { accessToken, refreshToken }
  }

  async registerCustomer(input: RegisterCustomerInput): Promise<AuthSessionResult> {
    const existing = await this.prisma.profile.findUnique({
      where: { email: input.email },
      select: { id: true },
    })

    if (existing) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_REGISTERED',
        'Alamat email sudah terdaftar. Silakan masuk melalui halaman Login.',
      )
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS)

    const created = await this.prisma.profile.create({
      data: {
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        whatsappNumber: input.whatsappNumber,
        brandName: input.brandName.length > 0 ? input.brandName : input.fullName,
        role: 'CUSTOMER',
      },
      select: {
        ...SAFE_PROFILE_SELECT,
        tokenVersion: true,
      },
    })

    const tokens = this.signTokenPair({
      id: created.id,
      role: created.role,
      tokenVersion: created.tokenVersion,
    })

    return {
      profile: toAuthProfileDto(created),
      tokens,
    }
  }

  async loginByRole(input: LoginInput, expectedRole: UserRole): Promise<AuthSessionResult> {
    const profile = await this.prisma.profile.findUnique({
      where: { email: input.email },
      select: {
        ...SAFE_PROFILE_SELECT,
        passwordHash: true,
        tokenVersion: true,
        failedLoginCount: true,
        lockedUntil: true,
      },
    })

    if (!profile || profile.role !== expectedRole) {
      const dummyHash = await getDummyBcryptHash()
      await bcrypt.compare(input.password, dummyHash)
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi tidak sesuai.')
    }

    const now = new Date()
    if (profile.lockedUntil !== null && profile.lockedUntil > now) {
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        'Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi setelah 15 menit.',
      )
    }

    const isPasswordValid = await bcrypt.compare(input.password, profile.passwordHash)

    if (!isPasswordValid) {
      if (profile.lockedUntil !== null && profile.lockedUntil <= now) {
        await this.prisma.profile.updateMany({
          where: { id: profile.id, lockedUntil: { lte: now } },
          data: { failedLoginCount: 0, lockedUntil: null },
        })
      }

      const updated = await this.prisma.profile.update({
        where: { id: profile.id },
        data: { failedLoginCount: { increment: 1 } },
        select: { failedLoginCount: true },
      })

      if (updated.failedLoginCount >= MAX_FAILED_LOGIN_ATTEMPTS) {
        await this.prisma.profile.update({
          where: { id: profile.id },
          data: { lockedUntil: new Date(now.getTime() + LOCKOUT_DURATION_MS) },
        })
        throw new AppError(
          423,
          'ACCOUNT_LOCKED',
          'Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi setelah 15 menit.',
        )
      }

      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi tidak sesuai.')
    }

    if (profile.failedLoginCount > 0 || profile.lockedUntil !== null) {
      await this.prisma.profile.update({
        where: { id: profile.id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
        },
      })
    }

    const tokens = this.signTokenPair({
      id: profile.id,
      role: profile.role,
      tokenVersion: profile.tokenVersion,
    })

    return {
      profile: toAuthProfileDto(profile),
      tokens,
    }
  }

  async refreshSession(refreshToken: string): Promise<AuthSessionResult> {
    let decoded: unknown
    try {
      decoded = jwt.verify(refreshToken, this.env.JWT_REFRESH_SECRET, {
        algorithms: ['HS256'],
        issuer: this.env.JWT_ISSUER,
        audience: JWT_AUDIENCE,
      })
    } catch {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Sesi pembaruan tidak valid atau kedaluwarsa.')
    }

    const parsed = RefreshTokenPayloadSchema.safeParse(decoded)
    if (!parsed.success) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Muatan sesi pembaruan tidak valid.')
    }

    const profile = await this.prisma.profile.findUnique({
      where: { id: parsed.data.sub },
      select: {
        ...SAFE_PROFILE_SELECT,
        tokenVersion: true,
      },
    })

    if (
      !profile ||
      profile.tokenVersion !== parsed.data.tv ||
      profile.role !== parsed.data.role
    ) {
      throw new AppError(401, 'SESSION_REVOKED', 'Sesi telah dicabut. Silakan masuk kembali.')
    }

    const tokens = this.signTokenPair({
      id: profile.id,
      role: profile.role,
      tokenVersion: profile.tokenVersion,
    })

    return {
      profile: toAuthProfileDto(profile),
      tokens,
    }
  }

  resolveActorFromTokens(tokens: {
    accessToken?: string | undefined
    refreshToken?: string | undefined
  }): { id: string; role: UserRole; tokenVersion: number } | null {
    if (tokens.accessToken) {
      try {
        const decoded = jwt.verify(tokens.accessToken, this.env.JWT_ACCESS_SECRET, {
          algorithms: ['HS256'],
          issuer: this.env.JWT_ISSUER,
          audience: JWT_AUDIENCE,
        })
        const parsed = AccessTokenPayloadSchema.safeParse(decoded)
        if (parsed.success) {
          return { id: parsed.data.sub, role: parsed.data.role, tokenVersion: parsed.data.tv }
        }
      } catch {
        // Fallback to refresh token when access token is already expired
      }
    }

    if (tokens.refreshToken) {
      try {
        const decoded = jwt.verify(tokens.refreshToken, this.env.JWT_REFRESH_SECRET, {
          algorithms: ['HS256'],
          issuer: this.env.JWT_ISSUER,
          audience: JWT_AUDIENCE,
        })
        const parsed = RefreshTokenPayloadSchema.safeParse(decoded)
        if (parsed.success) {
          return { id: parsed.data.sub, role: parsed.data.role, tokenVersion: parsed.data.tv }
        }
      } catch {
        return null
      }
    }

    return null
  }

  async logout(
    actor: { id: string; role: UserRole; tokenVersion: number },
    allDevices: boolean,
  ): Promise<void> {
    if (!allDevices && actor.role !== 'ADMIN') return
    const revoked = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.profile.updateMany({
        where: {
          id: actor.id,
          role: actor.role,
          tokenVersion: actor.tokenVersion,
        },
        data: {
          tokenVersion: { increment: 1 },
        },
      })
      if (updated.count === 0) return false
      await tx.pushSubscription.deleteMany({
        where: { userId: actor.id },
      })
      return true
    })
    if (revoked) {
      this.onSessionsRevoked?.(actor.id)
    }
  }

  async getMe(userId: string): Promise<AuthProfileDto> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: userId },
      select: SAFE_PROFILE_SELECT,
    })

    if (!profile) {
      throw new AppError(404, 'PROFILE_NOT_FOUND', 'Profil pengguna tidak ditemukan.')
    }

    return toAuthProfileDto(profile)
  }

  async updateMe(userId: string, input: UpdateMeInput): Promise<AuthProfileDto> {
    const updateData: {
      fullName?: string
      whatsappNumber?: string
      brandName?: string
    } = {}

    if (input.fullName !== undefined) updateData.fullName = input.fullName
    if (input.whatsappNumber !== undefined) updateData.whatsappNumber = input.whatsappNumber
    if (input.brandName !== undefined) updateData.brandName = input.brandName

    const updated = await this.prisma.profile.update({
      where: { id: userId },
      data: updateData,
      select: SAFE_PROFILE_SELECT,
    })

    return toAuthProfileDto(updated)
  }

  async changePassword(userId: string, input: ChangePasswordInput): Promise<AuthSessionResult> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: userId },
      select: {
        ...SAFE_PROFILE_SELECT,
        passwordHash: true,
        tokenVersion: true,
      },
    })

    if (!profile) {
      throw new AppError(404, 'PROFILE_NOT_FOUND', 'Profil pengguna tidak ditemukan.')
    }

    const isCurrentValid = await bcrypt.compare(input.currentPassword, profile.passwordHash)
    if (!isCurrentValid) {
      throw new AppError(422, 'INVALID_CURRENT_PASSWORD', 'Kata sandi saat ini tidak sesuai.')
    }

    const nextPasswordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS)
    const nextTokenVersion = profile.tokenVersion + 1

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.profile.updateMany({
        where: {
          id: profile.id,
          tokenVersion: profile.tokenVersion,
        },
        data: {
          passwordHash: nextPasswordHash,
          tokenVersion: nextTokenVersion,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      })

      if (updated.count !== 1) {
        throw new AppError(
          409,
          'CONCURRENT_STATE_CONFLICT',
          'Status akun berubah secara bersamaan. Silakan muat ulang dan coba lagi.',
        )
      }

      await tx.pushSubscription.deleteMany({
        where: { userId: profile.id },
      })
    })

    this.onSessionsRevoked?.(profile.id)

    const tokens = this.signTokenPair({
      id: profile.id,
      role: profile.role,
      tokenVersion: nextTokenVersion,
    })

    return {
      profile: toAuthProfileDto(profile),
      tokens,
    }
  }

  async isTokenVersionValid(user: AuthUser): Promise<boolean> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: user.id },
      select: {
        tokenVersion: true,
        role: true,
      },
    })

    return (
      profile !== null &&
      profile.tokenVersion === user.tokenVersion &&
      profile.role === user.role
    )
  }
}

