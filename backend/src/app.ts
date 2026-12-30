import type { PrismaClient } from '@prisma/client'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import express, { type Express, type Request, type Router } from 'express'
import helmet from 'helmet'
import type { Logger } from 'pino'
import { createChatbotAdapter, type ChatbotProviderAdapter } from './adapters/chatbot.adapter.js'
import { HttpMidtransAdapter, type MidtransAdapter } from './adapters/midtrans.adapter.js'
import { createStorageAdapter, type StorageAdapter } from './adapters/storage.adapter.js'
import { createWebPushAdapter, type WebPushAdapter } from './adapters/web-push.adapter.js'
import type { AppEnv } from './config/env.js'
import { createLogger } from './config/logger.js'
import { getPrismaClient } from './config/prisma.js'
import { createAuthController } from './controllers/auth.controller.js'
import { createCatalogController } from './controllers/catalog.controller.js'
import { createCommunicationController } from './controllers/communication.controller.js'
import { createOrderController } from './controllers/order.controller.js'
import { createPaymentController } from './controllers/payment.controller.js'
import { createPostTransactionController } from './controllers/post-transaction.controller.js'
import { createOptionalAuth, createRequireAuth } from './middlewares/auth.middleware.js'
import { createCsrfOriginGuard } from './middlewares/csrfOrigin.middleware.js'
import { createErrorHandler, notFoundHandler } from './middlewares/errorHandler.middleware.js'
import {
  createDefaultRateLimiters,
  type RateLimitOverrides,
} from './middlewares/rateLimit.middleware.js'
import { requestIdMiddleware } from './middlewares/requestId.middleware.js'
import { createApiRouter } from './routes/index.js'
import { AdminAnalyticsService } from './services/admin-analytics.service.js'
import { AuthService } from './services/auth.service.js'
import { CatalogService } from './services/catalog.service.js'
import { ChatbotService } from './services/chatbot.service.js'
import { CommunicationService } from './services/communication.service.js'
import { EventHub } from './services/event-hub.service.js'
import { OrderPricingService } from './services/order-pricing.service.js'
import { OrderService } from './services/order.service.js'
import { PaymentService } from './services/payment.service.js'
import { PostTransactionService } from './services/post-transaction.service.js'
import { ScheduleService } from './services/schedule.service.js'

export interface CreateAppOptions {
  logger?: Logger
  prisma?: PrismaClient
  midtransAdapter?: MidtransAdapter
  storageAdapter?: StorageAdapter
  webPushAdapter?: WebPushAdapter
  chatbotAdapter?: ChatbotProviderAdapter
  eventHub?: EventHub
  rateLimitOverrides?: RateLimitOverrides
  mountExtraApiRoutes?: (router: Router) => void
}

const WEBHOOK_RAW_BODY_PATH = '/api/payments/midtrans/notifications'

export function createApp(env: AppEnv, options?: CreateAppOptions): Express {
  const app = express()
  const logger = options?.logger ?? createLogger(env)
  const prisma = options?.prisma ?? getPrismaClient({ isDevelopment: env.NODE_ENV === 'development' })
  const rateLimiters = createDefaultRateLimiters(options?.rateLimitOverrides)

  const eventHub = options?.eventHub ?? new EventHub()
  const authService = new AuthService(prisma, env, (userId) => {
    eventHub.disconnectUser(userId)
  })
  const authController = createAuthController(authService, env)
  const chatbotAdapter = options?.chatbotAdapter ?? createChatbotAdapter(env)
  const chatbotService = new ChatbotService(prisma, chatbotAdapter, logger)
  const catalogService = new CatalogService(prisma, () => {
    chatbotService.invalidateSnapshotCache()
  })
  const catalogController = createCatalogController(catalogService)
  const orderPricingService = new OrderPricingService(prisma)
  const orderService = new OrderService(prisma, env, orderPricingService)
  const orderController = createOrderController(orderService)
  const webPushAdapter = options?.webPushAdapter ?? createWebPushAdapter(env)
  const midtransAdapter = options?.midtransAdapter ?? new HttpMidtransAdapter(env)
  const paymentService = new PaymentService(prisma, env, midtransAdapter, {
    eventHub,
    webPushAdapter,
  })
  const paymentController = createPaymentController(paymentService)
  const storageAdapter = options?.storageAdapter ?? createStorageAdapter(env, logger)
  const postTransactionService = new PostTransactionService(prisma, storageAdapter)
  const scheduleService = new ScheduleService(prisma)
  const adminAnalyticsService = new AdminAnalyticsService(prisma)
  const postTransactionController = createPostTransactionController({
    postTransactionService,
    scheduleService,
    adminAnalyticsService,
  })
  const communicationService = new CommunicationService(prisma, eventHub, webPushAdapter)
  const communicationController = createCommunicationController({
    communicationService,
    chatbotService,
    eventHub,
    env,
  })
  const verifyTokenVersion = (user: Parameters<AuthService['isTokenVersionValid']>[0]) =>
    authService.isTokenVersionValid(user)
  const requireAuth = createRequireAuth(env, verifyTokenVersion)
  const optionalAuth = createOptionalAuth(env, verifyTokenVersion)

  app.disable('x-powered-by')
  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1)
  }

  app.use(requestIdMiddleware)
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  )
  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin) {
          callback(null, false)
          return
        }
        callback(null, requestOrigin === env.FRONTEND_ORIGIN ? env.FRONTEND_ORIGIN : false)
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    }),
  )
  app.use(cookieParser())
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        const expressReq = req as Request
        const cleanPath = expressReq.originalUrl.split('?')[0]
        if (cleanPath === WEBHOOK_RAW_BODY_PATH) {
          expressReq.rawBody = Buffer.from(buf)
        }
      },
    }),
  )
  app.use(createCsrfOriginGuard(env.FRONTEND_ORIGIN))

  const apiRouter = createApiRouter({
    authController,
    catalogController,
    orderController,
    paymentController,
    postTransactionController,
    communicationController,
    requireAuth,
    optionalAuth,
    rateLimiters,
  })
  if (options?.mountExtraApiRoutes) {
    options.mountExtraApiRoutes(apiRouter)
  }

  app.use('/api', rateLimiters.generalApi, apiRouter)
  app.use(notFoundHandler)
  app.use(createErrorHandler(logger))

  return app
}
