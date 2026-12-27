import { Router, type RequestHandler } from 'express'
import type { createAuthController } from '../controllers/auth.controller.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { createAdminRouter } from './admin.routes.js'
import { createAuthRouter } from './auth.routes.js'
import { createHealthRouter } from './health.routes.js'

export interface ApiRouterDeps {
  authController: ReturnType<typeof createAuthController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createApiRouter({
  authController,
  requireAuth,
  rateLimiters,
}: ApiRouterDeps): Router {
  const router = Router()

  router.use(createHealthRouter())
  router.use('/auth', createAuthRouter({ controller: authController, requireAuth, rateLimiters }))
  router.use('/admin', createAdminRouter({ authController, requireAuth, rateLimiters }))

  return router
}
