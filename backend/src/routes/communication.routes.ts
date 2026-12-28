import { Router, type RequestHandler } from 'express'
import type { createCommunicationController } from '../controllers/communication.controller.js'
import { noStoreResponse } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import {
  CreateInquirySchema,
  DeletePushSubscriptionSchema,
  PushSubscriptionSchema,
} from '../validators/communication.validator.js'

export interface CommunicationRouterDeps {
  controller: ReturnType<typeof createCommunicationController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createCommunicationRouter({
  controller,
  requireAuth,
  rateLimiters,
}: CommunicationRouterDeps): Router {
  const router = Router()

  // Authenticated real-time Server-Sent Events stream (per user/role channel isolation)
  router.get('/events', requireAuth, controller.streamEvents)

  // Public pre-transaction inquiry submission ("Tanya Admin" from storefront widget)
  router.post(
    '/inquiries',
    noStoreResponse,
    rateLimiters.inquirySubmit,
    validate({ body: CreateInquirySchema }),
    controller.createPublicInquiry,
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

  // Public database-backed FAQ & starter prompts (Stage 7A; Stage 7B OpenAI deferred)
  router.get(
    '/chatbot/starter-prompts',
    rateLimiters.chatbotRead,
    controller.getPublicStarterPrompts,
  )

  return router
}
