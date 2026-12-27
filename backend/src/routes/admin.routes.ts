import { Router, type RequestHandler } from 'express'
import type { createAuthController } from '../controllers/auth.controller.js'
import { noStoreResponse, requireRole } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import { LoginSchema } from '../validators/auth.validator.js'

export interface AdminRouterDeps {
  authController: ReturnType<typeof createAuthController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createAdminRouter({
  authController,
  requireAuth,
  rateLimiters,
}: AdminRouterDeps): Router {
  const router = Router()
  router.use(noStoreResponse)

  // Public admin login route (rate-limited strictly, no session required)
  router.post(
    '/auth/login',
    rateLimiters.adminLogin,
    validate({ body: LoginSchema }),
    authController.loginAdmin,
  )

  // Router-level RBAC guard: every subsequent /api/admin/* endpoint requires ADMIN role
  const protectedAdminRouter = Router()
  protectedAdminRouter.use(requireAuth, requireRole('ADMIN'))
  protectedAdminRouter.get('/session', authController.getAdminSession)

  router.use(protectedAdminRouter)
  return router
}

