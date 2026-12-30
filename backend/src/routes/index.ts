import { Router, type RequestHandler } from 'express'
import type { createAuthController } from '../controllers/auth.controller.js'
import type { createCatalogController } from '../controllers/catalog.controller.js'
import type { createCommunicationController } from '../controllers/communication.controller.js'
import type { createOrderController } from '../controllers/order.controller.js'
import type { createPaymentController } from '../controllers/payment.controller.js'
import type { createPostTransactionController } from '../controllers/post-transaction.controller.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { createAdminRouter } from './admin.routes.js'
import { createAuthRouter } from './auth.routes.js'
import { createCatalogRouter } from './catalog.routes.js'
import { createCommunicationRouter } from './communication.routes.js'
import { createHealthRouter } from './health.routes.js'
import { createOrderRouter } from './order.routes.js'
import { createPaymentRouter } from './payment.routes.js'

export interface ApiRouterDeps {
  authController: ReturnType<typeof createAuthController>
  catalogController: ReturnType<typeof createCatalogController>
  orderController: ReturnType<typeof createOrderController>
  paymentController: ReturnType<typeof createPaymentController>
  postTransactionController: ReturnType<typeof createPostTransactionController>
  communicationController: ReturnType<typeof createCommunicationController>
  requireAuth: RequestHandler
  optionalAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createApiRouter({
  authController,
  catalogController,
  orderController,
  paymentController,
  postTransactionController,
  communicationController,
  requireAuth,
  optionalAuth,
  rateLimiters,
}: ApiRouterDeps): Router {
  const router = Router()

  router.use(createHealthRouter())
  router.use('/auth', createAuthRouter({ controller: authController, requireAuth, rateLimiters }))
  router.use('/catalog', createCatalogRouter({ controller: catalogController }))
  router.use(
    '/orders',
    createOrderRouter({
      controller: orderController,
      paymentController,
      postTransactionController,
      communicationController,
      requireAuth,
      rateLimiters,
    }),
  )
  router.use('/payments', createPaymentRouter({ controller: paymentController, rateLimiters }))
  router.use(
    createCommunicationRouter({
      controller: communicationController,
      requireAuth,
      optionalAuth,
      rateLimiters,
    }),
  )
  router.use(
    '/admin',
    createAdminRouter({
      authController,
      catalogController,
      orderController,
      paymentController,
      postTransactionController,
      communicationController,
      requireAuth,
      rateLimiters,
    }),
  )

  return router
}
