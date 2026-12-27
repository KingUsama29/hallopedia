import type { PrismaClient } from '@prisma/client'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import express, { type Express, type Request, type Router } from 'express'
import helmet from 'helmet'
import type { Logger } from 'pino'
import { HttpMidtransAdapter, type MidtransAdapter } from './adapters/midtrans.adapter.js'
import type { AppEnv } from './config/env.js'
import { createLogger } from './config/logger.js'
import { getPrismaClient } from './config/prisma.js'
import { createAuthController } from './controllers/auth.controller.js'
import { createCatalogController } from './controllers/catalog.controller.js'
import { createOrderController } from './controllers/order.controller.js'
import { createPaymentController } from './controllers/payment.controller.js'
import { createRequireAuth } from './middlewares/auth.middleware.js'
import { createCsrfOriginGuard } from './middlewares/csrfOrigin.middleware.js'
import { createErrorHandler, notFoundHandler } from './middlewares/errorHandler.middleware.js'
import {
  createDefaultRateLimiters,
  type RateLimitOverrides,
} from './middlewares/rateLimit.middleware.js'
import { requestIdMiddleware } from './middlewares/requestId.middleware.js'
import { createApiRouter } from './routes/index.js'
import { AuthService } from './services/auth.service.js'
import { CatalogService } from './services/catalog.service.js'
import { OrderPricingService } from './services/order-pricing.service.js'
import { OrderService } from './services/order.service.js'
import { PaymentService } from './services/payment.service.js'

export interface CreateAppOptions {
  logger?: Logger
  prisma?: PrismaClient
  midtransAdapter?: MidtransAdapter
  rateLimitOverrides?: RateLimitOverrides
  mountExtraApiRoutes?: (router: Router) => void
}

const WEBHOOK_RAW_BODY_PATH = '/api/payments/midtrans/notifications'

export function createApp(env: AppEnv, options?: CreateAppOptions): Express {
  const app = express()
  const logger = options?.logger ?? createLogger(env)
  const prisma = options?.prisma ?? getPrismaClient({ isDevelopment: env.NODE_ENV === 'development' })
  const rateLimiters = createDefaultRateLimiters(options?.rateLimitOverrides)

  const authService = new AuthService(prisma, env)
  const authController = createAuthController(authService, env)
  const catalogService = new CatalogService(prisma)
  const catalogController = createCatalogController(catalogService)
  const orderPricingService = new OrderPricingService(prisma)
  const orderService = new OrderService(prisma, env, orderPricingService)
  const orderController = createOrderController(orderService)
  const midtransAdapter = options?.midtransAdapter ?? new HttpMidtransAdapter(env)
  const paymentService = new PaymentService(prisma, env, midtransAdapter)
  const paymentController = createPaymentController(paymentService)
  const requireAuth = createRequireAuth(env, (user) => authService.isTokenVersionValid(user))

  app.disable('x-powered-by')
  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1)
  }

  app.use(requestIdMiddleware)
  app.use(helmet())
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
    requireAuth,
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
