import type { RequestHandler } from 'express'
import type { ZodError, ZodType } from 'zod'
import { type ApiFieldError, AppError } from '../domain/errors.js'

export interface ValidationSchemas {
  body?: ZodType
  query?: ZodType
  params?: ZodType
}

export function mapZodIssues(issues: ZodError['issues'], prefix?: string): ApiFieldError[] {
  return issues.map((issue) => {
    const rawPath = issue.path.map(String).join('.')
    const field = prefix ? (rawPath ? `${prefix}.${rawPath}` : prefix) : rawPath || 'root'
    return {
      field,
      message: issue.message,
    }
  })
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    const errors: ApiFieldError[] = []

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params)
      if (!result.success) {
        errors.push(...mapZodIssues(result.error.issues, 'params'))
      } else {
        req.params = result.data as typeof req.params
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query)
      if (!result.success) {
        errors.push(...mapZodIssues(result.error.issues, 'query'))
      } else {
        req.query = result.data as typeof req.query
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body)
      if (!result.success) {
        errors.push(...mapZodIssues(result.error.issues))
      } else {
        req.body = result.data
      }
    }

    if (errors.length > 0) {
      next(new AppError(400, 'VALIDATION_ERROR', 'Data permintaan tidak valid.', errors))
      return
    }

    next()
  }
}

