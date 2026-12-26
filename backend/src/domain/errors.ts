import type { NextFunction, Request, RequestHandler, Response } from 'express'

export interface ApiFieldError {
  field: string
  message: string
}

export interface ApiPaginationMeta {
  page?: number
  limit?: number
  total?: number
}

export interface ApiSuccessResponse<T> {
  success: true
  message: string
  data: T
  meta?: ApiPaginationMeta
}

export interface ApiErrorResponse {
  success: false
  message: string
  code: string
  errors?: ApiFieldError[]
}

export class AppError extends Error {
  public readonly statusCode: number
  public readonly code: string
  public readonly errors?: ApiFieldError[]

  constructor(
    statusCode: number,
    code: string,
    message: string,
    errors?: ApiFieldError[],
  ) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
    if (errors !== undefined) {
      this.errors = errors
    }
  }
}

export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  message: string,
  data: T,
  meta?: ApiPaginationMeta,
): Response<ApiSuccessResponse<T>> {
  const payload: ApiSuccessResponse<T> =
    meta !== undefined
      ? { success: true, message, data, meta }
      : { success: true, message, data }

  return res.status(statusCode).json(payload)
}

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next)
  }
}

