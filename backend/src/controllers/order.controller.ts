import { AppError, asyncHandler, sendSuccess } from '../domain/errors.js'
import type { OrderService } from '../services/order.service.js'
import type { UuidParamInput } from '../validators/catalog.validator.js'
import type {
  AdminListOrdersQueryInput,
  CancelOrderInput,
  CreateOrderInput,
  ListOrdersQueryInput,
  OrderQuoteInput,
} from '../validators/order.validator.js'

export function createOrderController(orderService: OrderService) {
  return {
    quoteOrder: asyncHandler(async (req, res) => {
      const input = req.body as OrderQuoteInput
      const quote = await orderService.quoteOrder(input)
      sendSuccess(res, 200, 'Kalkulasi estimasi nota pesanan berhasil dihitung server.', quote)
    }),

    createOrder: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const input = req.body as CreateOrderInput
      const order = await orderService.createOrder(req.user.id, input)
      sendSuccess(res, 201, 'Pesanan berhasil dibuat dengan tarif terverifikasi server.', order)
    }),

    listCustomerOrders: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const query = req.query as unknown as ListOrdersQueryInput
      const result = await orderService.listCustomerOrders(req.user.id, query)
      sendSuccess(res, 200, 'Daftar pesanan pelanggan berhasil dimuat.', result.orders, result.meta)
    }),

    getCustomerOrderById: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const order = await orderService.getCustomerOrderById(req.user.id, id)
      sendSuccess(res, 200, 'Detail pesanan berhasil dimuat.', order)
    }),

    cancelCustomerOrder: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as CancelOrderInput
      const order = await orderService.cancelCustomerOrder(req.user.id, id, input)
      sendSuccess(res, 200, 'Pesanan berhasil dibatalkan.', order)
    }),

    recreateExpiredOrder: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const recreated = await orderService.recreateExpiredOrder(req.user.id, id)
      sendSuccess(
        res,
        200,
        'Komposisi nota pesanan kedaluwarsa berhasil dihitung ulang dengan tarif terbaru.',
        recreated,
      )
    }),

    listAdminOrders: asyncHandler(async (req, res) => {
      const query = req.query as unknown as AdminListOrdersQueryInput
      const result = await orderService.listAdminOrders(query)
      sendSuccess(res, 200, 'Daftar pesanan operasional Admin berhasil dimuat.', result.orders, result.meta)
    }),

    getAdminOrderById: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const order = await orderService.getAdminOrderById(id)
      sendSuccess(res, 200, 'Detail pesanan Admin berhasil dimuat.', order)
    }),
  }
}
