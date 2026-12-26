import { createApp } from './app.js'
import { getEnv } from './config/env.js'
import { createLogger } from './config/logger.js'

const env = getEnv()
const logger = createLogger(env)
const app = createApp(env, { logger })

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

function shutdown(signal: string): void {
  logger.info({ signal }, 'Shutting down Hallopedia backend server')
  server.close(() => {
    logger.info('HTTP server closed cleanly')
    process.exit(0)
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

