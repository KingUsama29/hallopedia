import { Router, type RequestHandler } from 'express'
import type { createOrderController } from '../controllers/order.controller.js'
import { noStoreResponse, requireRole } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import { UuidParamSchema } from '../validators/catalog.validator.js'
import {
  CancelOrderSchema,
  CreateOrderSchema,
  EmptyBodySchema,
  ListOrdersQuerySchema,
  OrderQuoteSchema,
} from '../validators/order.validator.js'

export interface OrderRouterDeps {
  controller: ReturnType<typeof createOrderController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createOrderRouter({
  controller,
  requireAuth,
  rateLimiters,
}: OrderRouterDeps): Router {
  const router = Router()
  router.use(noStoreResponse)

  // Public server-side pricing preview (zero DB writes, strict zero-trust input)
  router.post(
    '/quotes',
    rateLimiters.orderQuote,
    validate({ body: OrderQuoteSchema }),
    controller.quoteOrder,
  )

  // Authenticated CUSTOMER routes
  const customerRouter = Router()
  customerRouter.use(requireAuth, requireRole('CUSTOMER'))

  customerRouter.post(
    '/',
    rateLimiters.createOrder,
    validate({ body: CreateOrderSchema }),
    controller.createOrder,
  )

  customerRouter.get(
    '/',
    validate({ query: ListOrdersQuerySchema }),
    controller.listCustomerOrders,
  )

  customerRouter.get(
    '/:id',
    validate({ params: UuidParamSchema }),
    controller.getCustomerOrderById,
  )

  customerRouter.post(
    '/:id/cancellation',
    validate({ params: UuidParamSchema, body: CancelOrderSchema }),
    controller.cancelCustomerOrder,
  )

  customerRouter.post(
    '/:id/recreations',
    validate({ params: UuidParamSchema, body: EmptyBodySchema }),
    controller.recreateExpiredOrder,
  )

  router.use(customerRouter)
  return router
}
