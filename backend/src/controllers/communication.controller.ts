import type { Request, Response } from 'express'
import type { AppEnv } from '../config/env.js'
import { AppError, asyncHandler, sendSuccess } from '../domain/errors.js'
import {
  INQUIRY_COOKIE_NAME,
  signInquiryIdsCookie,
  verifyInquiryIdsCookie,
} from '../middlewares/auth.middleware.js'
import type { ChatbotService } from '../services/chatbot.service.js'
import type { CommunicationService } from '../services/communication.service.js'
import type { EventHub, RealtimeEventName } from '../services/event-hub.service.js'
import type { UuidParamInput } from '../validators/catalog.validator.js'
import type {
  AdminConversationsQueryInput,
  AdminInquiriesQueryInput,
  AskChatbotInput,
  CreateInquiryInput,
  DeletePushSubscriptionInput,
  PushSubscriptionInput,
  ResolveInquiryInput,
  SendChatMessageInput,
  SendInquiryMessageInput,
  TypingIndicatorInput,
} from '../validators/communication.validator.js'

const SSE_HEARTBEAT_INTERVAL_MS = 25_000
const INQUIRY_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export function createCommunicationController(deps: {
  communicationService: CommunicationService
  chatbotService: ChatbotService
  eventHub: EventHub
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'NODE_ENV'>
}) {
  return {
    streamEvents: (req: Request, res: Response): void => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Sesi autentikasi diperlukan untuk koneksi real-time.')
      }

      res.status(200)
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache, no-transform')
      res.setHeader('Connection', 'keep-alive')
      res.setHeader('X-Accel-Buffering', 'no')
      res.flushHeaders()

      const writeEvent = (event: RealtimeEventName, payload: unknown): void => {
        if (res.writableEnded || res.destroyed) return
        const safeEvent = event.replace(/[^a-zA-Z0-9._-]/g, '')
        res.write(`event: ${safeEvent}\ndata: ${JSON.stringify(payload)}\n\n`)
      }

      const heartbeat = setInterval(() => {
        if (res.writableEnded || res.destroyed) return
        res.write(': ping\n\n')
      }, SSE_HEARTBEAT_INTERVAL_MS)
      heartbeat.unref()

      let cleanedUp = false
      let subscriberId = ''

      const cleanup = (): void => {
        if (cleanedUp) return
        cleanedUp = true
        clearInterval(heartbeat)
        if (subscriberId) {
          deps.eventHub.unsubscribe(subscriberId)
        }
      }

      subscriberId = deps.eventHub.subscribe({
        userId: req.user.id,
        role: req.user.role,
        send: writeEvent,
        close: () => {
          cleanup()
          if (!res.writableEnded && !res.destroyed) {
            res.end()
          }
        },
      })

      req.on('close', cleanup)
      res.on('close', cleanup)

      writeEvent('connected', { userId: req.user.id, role: req.user.role })
    },

    getCustomerConversation: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const conversation = await deps.communicationService.getCustomerConversation(req.user.id, id)
      sendSuccess(res, 200, 'Riwayat percakapan pesanan berhasil dimuat.', conversation)
    }),

    sendCustomerMessage: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as SendChatMessageInput
      const result = await deps.communicationService.sendCustomerMessage(req.user.id, id, input)
      sendSuccess(res, 201, 'Pesan berhasil dikirim ke Admin Operasional.', result)
    }),

    markCustomerMessagesRead: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const result = await deps.communicationService.markCustomerMessagesRead(req.user.id, id)
      sendSuccess(res, 200, 'Pesan Admin telah ditandai dibaca.', result)
    }),

    listAdminConversations: asyncHandler(async (req, res) => {
      const query = req.query as unknown as AdminConversationsQueryInput
      const result = await deps.communicationService.listAdminConversations(query)
      sendSuccess(
        res,
        200,
        'Daftar percakapan pelanggan berhasil dimuat.',
        result.conversations,
        result.meta,
      )
    }),

    sendAdminMessage: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as SendChatMessageInput
      const result = await deps.communicationService.sendAdminMessage(req.user.id, id, input)
      sendSuccess(res, 201, 'Balasan Admin berhasil dikirim ke ruang pesanan pelanggan.', result)
    }),

    markAdminConversationRead: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const result = await deps.communicationService.markAdminConversationRead(id)
      sendSuccess(res, 200, 'Pesan pelanggan pada utas ini ditandai sudah dibaca.', result)
    }),

    createPublicInquiry: asyncHandler(async (req, res) => {
      const input = req.body as CreateInquiryInput
      const customerId = req.user?.role === 'CUSTOMER' ? req.user.id : null
      const cookies = req.cookies as Record<string, unknown> | undefined
      const prevIds = verifyInquiryIdsCookie(
        cookies?.[INQUIRY_COOKIE_NAME],
        deps.env.JWT_ACCESS_SECRET,
      )
      const inquiry = await deps.communicationService.createPublicInquiry(input, {
        customerId,
        signedInquiryIds: prevIds,
      })

      // Issue HMAC-signed HttpOnly cookie for anonymous guest persistence only
      // (Authenticated customers already persist via customerId FK — avoids shared-device leakage)
      if (!customerId && (!input.website || input.website.trim().length === 0)) {
        const signed = signInquiryIdsCookie([inquiry.id, ...prevIds], deps.env.JWT_ACCESS_SECRET)
        res.cookie(INQUIRY_COOKIE_NAME, signed, {
          httpOnly: true,
          sameSite: 'lax',
          secure: deps.env.NODE_ENV === 'production',
          path: '/api',
          maxAge: INQUIRY_COOKIE_MAX_AGE_MS,
        })
      }

      sendSuccess(
        res,
        201,
        'Pesan Anda berhasil dikirim dan menunggu tanggapan Admin Hallopedia.',
        inquiry,
      )
    }),

    sendInquiryMessage: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const input = req.body as SendInquiryMessageInput
      const customerId = req.user?.role === 'CUSTOMER' ? req.user.id : null
      const cookies = req.cookies as Record<string, unknown> | undefined
      const signedInquiryIds = verifyInquiryIdsCookie(
        cookies?.[INQUIRY_COOKIE_NAME],
        deps.env.JWT_ACCESS_SECRET,
      )
      const result = await deps.communicationService.sendInquiryMessage(id, input, {
        customerId,
        signedInquiryIds,
      })
      sendSuccess(res, 201, 'Pesan balasan berhasil dikirim ke Admin Hallopedia.', result)
    }),

    markCustomerInquiryRead: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const customerId = req.user?.role === 'CUSTOMER' ? req.user.id : null
      const cookies = req.cookies as Record<string, unknown> | undefined
      const signedInquiryIds = verifyInquiryIdsCookie(
        cookies?.[INQUIRY_COOKIE_NAME],
        deps.env.JWT_ACCESS_SECRET,
      )
      const result = await deps.communicationService.markCustomerInquiryRead(id, {
        customerId,
        signedInquiryIds,
      })
      sendSuccess(res, 200, 'Balasan Admin telah ditandai dibaca.', result)
    }),

    listMyInquiries: asyncHandler(async (req, res) => {
      const customerId = req.user?.role === 'CUSTOMER' ? req.user.id : null
      const cookies = req.cookies as Record<string, unknown> | undefined
      const signedInquiryIds = verifyInquiryIdsCookie(
        cookies?.[INQUIRY_COOKIE_NAME],
        deps.env.JWT_ACCESS_SECRET,
      )
      const inquiries = await deps.communicationService.listMyInquiries({
        customerId,
        signedInquiryIds,
      })
      sendSuccess(res, 200, 'Riwayat percakapan Anda berhasil dimuat.', inquiries)
    }),

    listAdminInquiries: asyncHandler(async (req, res) => {
      const query = req.query as unknown as AdminInquiriesQueryInput
      const result = await deps.communicationService.listAdminInquiries(query)
      sendSuccess(
        res,
        200,
        'Daftar percakapan pra-transaksi berhasil dimuat.',
        result.inquiries,
        result.meta,
      )
    }),

    sendAdminInquiryMessage: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const input = req.body as SendChatMessageInput
      const result = await deps.communicationService.sendAdminInquiryMessage(
        req.user.id,
        id,
        input,
      )
      sendSuccess(res, 201, 'Balasan Admin berhasil dikirim ke utas Tanya Katalog.', result)
    }),

    markAdminInquiryRead: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const result = await deps.communicationService.markAdminInquiryRead(id)
      sendSuccess(res, 200, 'Pesan pengunjung pada utas ini ditandai sudah dibaca.', result)
    }),

    resolveAdminInquiry: asyncHandler(async (req, res) => {
      const { id } = req.params as UuidParamInput
      const input = req.body as ResolveInquiryInput
      const updated = await deps.communicationService.resolveAdminInquiry(
        id,
        input,
        req.user?.id ?? null,
      )
      sendSuccess(res, 200, 'Status percakapan pra-transaksi berhasil diperbarui.', updated)
    }),

    emitCustomerOrderTyping: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const { isTyping } = req.body as TypingIndicatorInput
      await deps.communicationService.emitCustomerOrderTyping(req.user.id, id, isTyping)
      sendSuccess(res, 200, 'Status mengetik diperbarui.', { ok: true })
    }),

    emitCustomerInquiryTyping: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi pelanggan diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const { isTyping } = req.body as TypingIndicatorInput
      await deps.communicationService.emitCustomerInquiryTyping(req.user.id, id, isTyping)
      sendSuccess(res, 200, 'Status mengetik diperbarui.', { ok: true })
    }),

    emitAdminConversationTyping: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi Admin diperlukan.')
      }
      const { id } = req.params as UuidParamInput
      const { isTyping } = req.body as TypingIndicatorInput
      await deps.communicationService.emitAdminConversationTyping(req.user.id, id, isTyping)
      sendSuccess(res, 200, 'Status mengetik diperbarui.', { ok: true })
    }),

    getVapidPublicKey: asyncHandler(async (_req, res) => {
      const config = deps.communicationService.getVapidPublicKey()
      sendSuccess(res, 200, 'Konfigurasi kunci publik Web Push berhasil dimuat.', config)
    }),

    upsertPushSubscription: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const input = req.body as PushSubscriptionInput
      const saved = await deps.communicationService.upsertPushSubscription(req.user.id, input)
      sendSuccess(res, 201, 'Langganan notifikasi Web Push perangkat berhasil disimpan.', saved)
    }),

    deletePushSubscription: asyncHandler(async (req, res) => {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Autentikasi diperlukan.')
      }
      const input = req.body as DeletePushSubscriptionInput
      const result = await deps.communicationService.deletePushSubscription(
        req.user.id,
        input.endpoint,
      )
      sendSuccess(res, 200, 'Langganan notifikasi Web Push perangkat berhasil dihapus.', result)
    }),

    getPublicStarterPrompts: asyncHandler(async (_req, res) => {
      const data = await deps.communicationService.getPublicStarterPromptsAndFaqs()
      res.setHeader('Cache-Control', 'public, max-age=300')
      sendSuccess(res, 200, 'Daftar pertanyaan cepat & FAQ resmi Hallopedia berhasil dimuat.', data)
    }),

    askChatbot: asyncHandler(async (req, res) => {
      const input = req.body as AskChatbotInput
      const result = await deps.chatbotService.askAssistant(input)
      sendSuccess(res, 200, 'Jawaban Asisten AI Hallopedia berhasil dimuat.', result)
    }),
  }
}
