import type { AuthUser } from '../middlewares/auth.middleware.js'

declare global {
  namespace Express {
    interface Request {
      requestId: string
      rawBody?: Buffer | undefined
      user?: AuthUser | undefined
    }
  }
}

export {}

