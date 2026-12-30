import { Router, type RequestHandler } from 'express'
import type { createCommunicationController } from '../controllers/communication.controller.js'
import type { createOrderController } from '../controllers/order.controller.js'
import type { createPaymentController } from '../controllers/payment.controller.js'
import type { createPostTransactionController } from '../controllers/post-transaction.controller.js'
import { noStoreResponse, requireRole } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { optionalMaterialUpload } from '../middlewares/upload.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import { UuidParamSchema } from '../validators/catalog.validator.js'
import { SendChatMessageSchema, TypingIndicatorSchema } from '../validators/communication.validator.js'
import {
  CancelOrderSchema,
  CreateOrderSchema,
  EmptyBodySchema,
  ListOrdersQuerySchema,
  OrderQuoteSchema,
} from '../validators/order.validator.js'
import {
  CreateOrderPaymentSchema,
  OrderPaymentParamSchema,
} from '../validators/payment.validator.js'
import {
  MaterialUrlQuerySchema,
  OrderMaterialParamSchema,
  SubmitOrderBriefSchema,
} from '../validators/post-transaction.validator.js'

export interface OrderRouterDeps {
  controller: ReturnType<typeof createOrderController>
  paymentController: ReturnType<typeof createPaymentController>
  postTransactionController: ReturnType<typeof createPostTransactionController>
  communicationController: ReturnType<typeof createCommunicationController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createOrderRouter({
  controller,
  paymentController,
  postTransactionController,
  communicationController,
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

  // Shared authenticated material download/presigned URL route (CUSTOMER owner OR ADMIN)
  router.get(
    '/:id/materials/:materialId/url',
    requireAuth,
    validate({ params: OrderMaterialParamSchema, query: MaterialUrlQuerySchema }),
    postTransactionController.getMaterialUrl,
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

  customerRouter.post(
    '/:id/payments',
    rateLimiters.paymentInit,
    validate({ params: UuidParamSchema, body: CreateOrderPaymentSchema }),
    paymentController.createCustomerPayment,
  )

  customerRouter.post(
    '/:id/payments/:paymentId/reconciliation',
    rateLimiters.paymentInit,
    validate({ params: OrderPaymentParamSchema, body: EmptyBodySchema }),
    paymentController.reconcileCustomerPayment,
  )

  customerRouter.put(
    '/:id/brief',
    validate({ params: UuidParamSchema, body: SubmitOrderBriefSchema }),
    postTransactionController.submitCustomerBrief,
  )

  customerRouter.post(
    '/:id/materials',
    rateLimiters.materialUpload,
    validate({ params: UuidParamSchema }),
    optionalMaterialUpload,
    postTransactionController.createCustomerMaterial,
  )

  customerRouter.delete(
    '/:id/materials/:materialId',
    validate({ params: OrderMaterialParamSchema }),
    postTransactionController.deleteCustomerMaterial,
  )

  customerRouter.get(
    '/:id/conversation',
    validate({ params: UuidParamSchema }),
    communicationController.getCustomerConversation,
  )

  customerRouter.post(
    '/:id/messages',
    rateLimiters.chatMessage,
    validate({ params: UuidParamSchema, body: SendChatMessageSchema }),
    communicationController.sendCustomerMessage,
  )

  customerRouter.patch(
    '/:id/messages/read',
    validate({ params: UuidParamSchema, body: EmptyBodySchema }),
    communicationController.markCustomerMessagesRead,
  )

  customerRouter.post(
    '/:id/typing',
    rateLimiters.typing,
    validate({ params: UuidParamSchema, body: TypingIndicatorSchema }),
    communicationController.emitCustomerOrderTyping,
  )

  router.use(customerRouter)
  return router
}
