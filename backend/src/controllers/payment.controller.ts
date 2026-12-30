import { AppError, asyncHandler, sendSuccess } from '../domain/errors.js'
import type { PaymentService } from '../services/payment.service.js'
import type { UuidParamInput } from '../validators/catalog.validator.js'
import type {
  AdminInvoiceActionInput,
  AdminInvoiceReminderInput,
  CreateOrderPaymentInput,
  MidtransNotificationInput,
  OrderPaymentParamInput,
} from '../validators/payment.validator.js'

export function createPaymentController(paymentService: PaymentService) {
  return {
    createCustomerPayment: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as CreateOrderPaymentInput
      const initiated = await paymentService.createCustomerPayment(req.user.id, id, input)
      sendSuccess(
        res,
        initiated.reused ? 200 : 201,
        initiated.reused
          ? 'Sesi pembayaran Midtrans aktif berhasil dimuat ulang.'
          : 'Sesi pembayaran Midtrans Snap berhasil dibuat.',
        initiated,
      )
    }),

    reconcileCustomerPayment: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id, paymentId } = req.params as OrderPaymentParamInput
      const result = await paymentService.reconcileCustomerPayment(req.user.id, id, paymentId)
      sendSuccess(res, 200, 'Status pembayaran berhasil diverifikasi terhadap Midtrans.', result)
    }),

    handleMidtransWebhook: asyncHandler(async (req, res) => {
      const payload = req.body as MidtransNotificationInput
      const result = await paymentService.handleMidtransWebhook(payload)
      sendSuccess(res, 200, 'Notifikasi pembayaran Midtrans berhasil diproses.', result)
    }),

    handleAdminInvoiceAction: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as AdminInvoiceActionInput
      const updated = await paymentService.handleAdminInvoiceAction(req.user.id, id, input)
      sendSuccess(res, 200, 'Status verifikasi Invoice pesanan berhasil diperbarui.', updated)
    }),

    sendAdminInvoiceReminder: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as AdminInvoiceReminderInput
      const result = await paymentService.sendManualInvoiceReminder(req.user.id, id, input)
      sendSuccess(
        res,
        200,
        'Pengingat jatuh tempo Invoice berhasil dikirim ke Live Chat & notifikasi pelanggan.',
        result.order,
      )
    }),
  }
}
