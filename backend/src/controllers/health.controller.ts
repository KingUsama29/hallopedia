import type { Request, Response } from 'express'
import { sendSuccess } from '../domain/errors.js'

export function getHealthStatus(_req: Request, res: Response): void {
  sendSuccess(res, 200, 'Service is healthy', {
    status: 'ok',
    timestamp: new Date().toISOString(),
  })
}

