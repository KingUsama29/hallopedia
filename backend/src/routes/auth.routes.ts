import { Router, type RequestHandler } from 'express'
import type { createAuthController } from '../controllers/auth.controller.js'
import { noStoreResponse } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import {
  ChangePasswordSchema,
  LoginSchema,
  LogoutSchema,
  RegisterCustomerSchema,
  UpdateMeSchema,
} from '../validators/auth.validator.js'

export interface AuthRouterDeps {
  controller: ReturnType<typeof createAuthController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createAuthRouter({ controller, requireAuth, rateLimiters }: AuthRouterDeps): Router {
  const router = Router()
  router.use(noStoreResponse)

  router.post(
    '/register',
    rateLimiters.register,
    validate({ body: RegisterCustomerSchema }),
    controller.registerCustomer,
  )

  router.post(
    '/login',
    rateLimiters.auth,
    validate({ body: LoginSchema }),
    controller.loginCustomer,
  )

  router.post('/refresh', rateLimiters.refresh, controller.refreshSession)

  router.post(
    '/logout',
    rateLimiters.logout,
    validate({ body: LogoutSchema }),
    controller.logout,
  )

  router.get('/me', requireAuth, controller.getMe)

  router.patch(
    '/me',
    requireAuth,
    rateLimiters.updateProfile,
    validate({ body: UpdateMeSchema }),
    controller.updateMe,
  )

  router.patch(
    '/me/password',
    requireAuth,
    rateLimiters.changePassword,
    validate({ body: ChangePasswordSchema }),
    controller.changePassword,
  )

  return router
}

