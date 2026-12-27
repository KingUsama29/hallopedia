import pino, { type Logger } from 'pino'
import type { AppEnv } from './env.js'

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  'passwordHash',
  'secret',
  'token',
  'signature_key',
  '*.password',
  '*.passwordHash',
  '*.secret',
  '*.token',
  '*.signature_key',
]

export function createLogger(env: Pick<AppEnv, 'NODE_ENV' | 'LOG_LEVEL'>): Logger {
  return pino({
    level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    base: {
      service: 'hallopedia-backend',
    },
  })
}

