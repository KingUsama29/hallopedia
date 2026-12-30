import { Router, type RequestHandler } from 'express'
import type { createCommunicationController } from '../controllers/communication.controller.js'
import { noStoreResponse, requireRole } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import { UuidParamSchema } from '../validators/catalog.validator.js'
import {
  AskChatbotSchema,
  CreateInquirySchema,
  DeletePushSubscriptionSchema,
  PushSubscriptionSchema,
  SendInquiryMessageSchema,
  TypingIndicatorSchema,
} from '../validators/communication.validator.js'
import { EmptyBodySchema } from '../validators/order.validator.js'

export interface CommunicationRouterDeps {
  controller: ReturnType<typeof createCommunicationController>
  requireAuth: RequestHandler
  optionalAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createCommunicationRouter({
  controller,
  requireAuth,
  optionalAuth,
  rateLimiters,
}: CommunicationRouterDeps): Router {
  const router = Router()

  // Authenticated real-time Server-Sent Events stream (per user/role channel isolation)
  router.get('/events', requireAuth, controller.streamEvents)

  // Public pre-transaction inquiry submission & anti-IDOR self-history ("Tanya Admin" widget)
  router.post(
    '/inquiries',
    noStoreResponse,
    rateLimiters.inquirySubmit,
    optionalAuth,
    validate({ body: CreateInquirySchema }),
    controller.createPublicInquiry,
  )
  router.get(
    '/inquiries/mine',
    noStoreResponse,
    rateLimiters.inquiryRead,
    optionalAuth,
    controller.listMyInquiries,
  )
  router.post(
    '/inquiries/:id/messages',
    noStoreResponse,
    optionalAuth,
    rateLimiters.inquiryMessage,
    validate({ params: UuidParamSchema, body: SendInquiryMessageSchema }),
    controller.sendInquiryMessage,
  )
  router.patch(
    '/inquiries/:id/read',
    noStoreResponse,
    optionalAuth,
    rateLimiters.inquiryRead,
    validate({ params: UuidParamSchema, body: EmptyBodySchema }),
    controller.markCustomerInquiryRead,
  )
  // Opsi B: Ephemeral typing indicator strictly for authenticated CUSTOMER accounts (no guest SSE)
  router.post(
    '/inquiries/:id/typing',
    noStoreResponse,
    requireAuth,
    requireRole('CUSTOMER'),
    rateLimiters.typing,
    validate({ params: UuidParamSchema, body: TypingIndicatorSchema }),
    controller.emitCustomerInquiryTyping,
  )

  // Authenticated Web Push VAPID subscription endpoints (CUSTOMER or ADMIN)
  const pushRouter = Router()
  pushRouter.use(noStoreResponse, requireAuth)
  pushRouter.get('/public-key', controller.getVapidPublicKey)
  pushRouter.post(
    '/subscriptions',
    rateLimiters.pushSubscription,
    validate({ body: PushSubscriptionSchema }),
    controller.upsertPushSubscription,
  )
  pushRouter.delete(
    '/subscriptions',
    rateLimiters.pushSubscription,
    validate({ body: DeletePushSubscriptionSchema }),
    controller.deletePushSubscription,
  )
  router.use('/push', pushRouter)

  // Public database-backed FAQ & starter prompts + Stage 7B grounded AI Chatbot (Gemini + 4-layer guard)
  router.get(
    '/chatbot/starter-prompts',
    rateLimiters.chatbotRead,
    controller.getPublicStarterPrompts,
  )
  router.post(
    '/chatbot/messages',
    noStoreResponse,
    rateLimiters.chatbotAsk,
    validate({ body: AskChatbotSchema }),
    controller.askChatbot,
  )

  return router
}
