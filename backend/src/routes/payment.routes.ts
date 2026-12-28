import { Router } from 'express'
import type { createPaymentController } from '../controllers/payment.controller.js'
import { noStoreResponse } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import { MidtransNotificationSchema } from '../validators/payment.validator.js'

export interface PaymentRouterDeps {
  controller: ReturnType<typeof createPaymentController>
  rateLimiters: AppRateLimiters
}

export function createPaymentRouter({
  controller,
  rateLimiters,
}: PaymentRouterDeps): Router {
  const router = Router()
  router.use(noStoreResponse)

  // Public Midtrans webhook callback (CSRF-exempt by path, verified unconditionally via SHA-512 + timingSafeEqual + Status API)
  router.post(
    '/midtrans/notifications',
    rateLimiters.webhook,
    validate({ body: MidtransNotificationSchema }),
    controller.handleMidtransWebhook,
  )

  return router
}
