import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'

export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  const id = randomUUID()
  req.requestId = id
  res.setHeader('X-Request-Id', id)
  next()
}

