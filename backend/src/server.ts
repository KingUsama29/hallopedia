import { createWebPushAdapter } from './adapters/web-push.adapter.js'
import { createApp } from './app.js'
import { getEnv } from './config/env.js'
import { createLogger } from './config/logger.js'
import { disconnectPrisma, getPrismaClient } from './config/prisma.js'
import { startExpirySweeper } from './jobs/expiry-sweeper.js'
import { startInvoiceReminderScheduler } from './jobs/invoice-reminder.job.js'
import { EventHub } from './services/event-hub.service.js'

const env = getEnv()
const logger = createLogger(env)
const prisma = getPrismaClient({ isDevelopment: env.NODE_ENV === 'development' })
const eventHub = new EventHub()
const webPushAdapter = createWebPushAdapter(env)
const app = createApp(env, { logger, prisma, eventHub, webPushAdapter })
const sweeper = startExpirySweeper(prisma, logger, {
  expiryHours: env.ORDER_PAYMENT_EXPIRY_HOURS,
  graceMinutes: 10,
})
const invoiceReminderScheduler = startInvoiceReminderScheduler(prisma, logger, {
  eventHub,
  webPushAdapter,
})

const server = app.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      env: env.NODE_ENV,
      frontendOrigin: env.FRONTEND_ORIGIN,
    },
    'Hallopedia backend server started',
  )
})

let isShuttingDown = false

function shutdown(signal: string): void {
  if (isShuttingDown) return
  isShuttingDown = true

  logger.info({ signal }, 'Shutting down Hallopedia backend server')
  sweeper.stop()
  invoiceReminderScheduler.stop()
  eventHub.closeAll()
  const forceExitTimer = setTimeout(() => {
    logger.error('Forced exit after shutdown timeout')
    process.exit(1)
  }, 10_000)
  forceExitTimer.unref()

  server.close(() => {
    void disconnectPrisma()
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Error closing Prisma connection during shutdown')
      })
      .finally(() => {
        clearTimeout(forceExitTimer)
        logger.info('HTTP server and database connections closed cleanly')
        process.exit(0)
      })
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
