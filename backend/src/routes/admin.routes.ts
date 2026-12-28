import { Router, type RequestHandler } from 'express'
import type { createAuthController } from '../controllers/auth.controller.js'
import type { createCatalogController } from '../controllers/catalog.controller.js'
import type { createOrderController } from '../controllers/order.controller.js'
import type { createPaymentController } from '../controllers/payment.controller.js'
import { noStoreResponse, requireRole } from '../middlewares/auth.middleware.js'
import type { AppRateLimiters } from '../middlewares/rateLimit.middleware.js'
import { validate } from '../middlewares/validate.middleware.js'
import { LoginSchema } from '../validators/auth.validator.js'
import {
  CreateMediaAccountSchema,
  UpdateMediaAccountSchema,
  UpdateMediaAccountStatusSchema,
  UpdatePackageStatusSchema,
  UpsertPackageSchema,
  UuidParamSchema,
} from '../validators/catalog.validator.js'
import { ListOrdersQuerySchema } from '../validators/order.validator.js'
import { AdminInvoiceActionSchema } from '../validators/payment.validator.js'

export interface AdminRouterDeps {
  authController: ReturnType<typeof createAuthController>
  catalogController: ReturnType<typeof createCatalogController>
  orderController: ReturnType<typeof createOrderController>
  paymentController: ReturnType<typeof createPaymentController>
  requireAuth: RequestHandler
  rateLimiters: AppRateLimiters
}

export function createAdminRouter({
  authController,
  catalogController,
  orderController,
  paymentController,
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

  // Media accounts CRUD
  protectedAdminRouter.get('/media-accounts', catalogController.listAdminMediaAccounts)
  protectedAdminRouter.post(
    '/media-accounts',
    validate({ body: CreateMediaAccountSchema }),
    catalogController.createMediaAccount,
  )
  protectedAdminRouter.patch(
    '/media-accounts/:id',
    validate({ params: UuidParamSchema, body: UpdateMediaAccountSchema }),
    catalogController.updateMediaAccount,
  )
  protectedAdminRouter.patch(
    '/media-accounts/:id/status',
    validate({ params: UuidParamSchema, body: UpdateMediaAccountStatusSchema }),
    catalogController.updateMediaAccountStatus,
  )
  protectedAdminRouter.delete(
    '/media-accounts/:id',
    validate({ params: UuidParamSchema }),
    catalogController.deleteMediaAccount,
  )

  // Packages CRUD
  protectedAdminRouter.get('/packages', catalogController.listAdminPackages)
  protectedAdminRouter.post(
    '/packages',
    validate({ body: UpsertPackageSchema }),
    catalogController.createPackage,
  )
  protectedAdminRouter.patch(
    '/packages/:id',
    validate({ params: UuidParamSchema, body: UpsertPackageSchema }),
    catalogController.updatePackage,
  )
  protectedAdminRouter.patch(
    '/packages/:id/status',
    validate({ params: UuidParamSchema, body: UpdatePackageStatusSchema }),
    catalogController.updatePackageStatus,
  )
  protectedAdminRouter.delete(
    '/packages/:id',
    validate({ params: UuidParamSchema }),
    catalogController.deletePackage,
  )

  // Admin Orders & Invoice Verification
  protectedAdminRouter.get(
    '/orders',
    validate({ query: ListOrdersQuerySchema }),
    orderController.listAdminOrders,
  )
  protectedAdminRouter.get(
    '/orders/:id',
    validate({ params: UuidParamSchema }),
    orderController.getAdminOrderById,
  )
  protectedAdminRouter.patch(
    '/orders/:id/invoice',
    validate({ params: UuidParamSchema, body: AdminInvoiceActionSchema }),
    paymentController.handleAdminInvoiceAction,
  )

  router.use(protectedAdminRouter)
  return router
}

