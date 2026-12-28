import type { ErrorRequestHandler, RequestHandler } from 'express'
import { MulterError } from 'multer'
import type { Logger } from 'pino'
import { ZodError } from 'zod'
import { type ApiErrorResponse, AppError } from '../domain/errors.js'
import { mapZodIssues } from './validate.middleware.js'

interface BodyParserError {
  type?: string
  status?: number
}

interface PrismaLikeError {
  code?: string
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  const payload: ApiErrorResponse = {
    success: false,
    code: 'ROUTE_NOT_FOUND',
    message: 'Endpoint yang diminta tidak ditemukan.',
  }
  res.status(404).json(payload)
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    if (err instanceof AppError) {
      const payload: ApiErrorResponse =
        err.errors !== undefined
          ? { success: false, code: err.code, message: err.message, errors: err.errors }
          : { success: false, code: err.code, message: err.message }

      res.status(err.statusCode).json(payload)
      return
    }

    if (err instanceof ZodError) {
      const payload: ApiErrorResponse = {
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Data permintaan tidak valid.',
        errors: mapZodIssues(err.issues),
      }
      res.status(400).json(payload)
      return
    }

    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        const payload: ApiErrorResponse = {
          success: false,
          code: 'FILE_TOO_LARGE',
          message: 'Ukuran berkas melebihi batas maksimal 10 MB per file.',
        }
        res.status(413).json(payload)
        return
      }
      const payload: ApiErrorResponse = {
        success: false,
        code: 'INVALID_UPLOAD',
        message:
          err.code === 'LIMIT_FILE_COUNT'
            ? 'Maksimal 5 berkas dapat diunggah sekaligus.'
            : 'Format unggahan berkas multipart tidak valid.',
      }
      res.status(400).json(payload)
      return
    }

    const bodyErr = err as BodyParserError | null
    if (bodyErr?.type === 'entity.too.large' || bodyErr?.status === 413) {
      const payload: ApiErrorResponse = {
        success: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Ukuran muatan permintaan melebihi batas maksimal 1 MB.',
      }
      res.status(413).json(payload)
      return
    }

    if (bodyErr?.type === 'entity.parse.failed' || (err instanceof SyntaxError && bodyErr?.status === 400)) {
      const payload: ApiErrorResponse = {
        success: false,
        code: 'INVALID_JSON',
        message: 'Format JSON pada body permintaan tidak valid.',
      }
      res.status(400).json(payload)
      return
    }

    const prismaErr = err as PrismaLikeError | null
    if (prismaErr?.code === 'P2002') {
      const payload: ApiErrorResponse = {
        success: false,
        code: 'CONFLICT',
        message: 'Data dengan nilai unik yang sama sudah terdaftar.',
      }
      res.status(409).json(payload)
      return
    }

    if (prismaErr?.code === 'P2003') {
      const payload: ApiErrorResponse = {
        success: false,
        code: 'RESOURCE_IN_USE',
        message: 'Data masih direferensikan oleh entitas lain dan tidak dapat dihapus permanen.',
      }
      res.status(409).json(payload)
      return
    }

    if (prismaErr?.code === 'P2025') {
      const payload: ApiErrorResponse = {
        success: false,
        code: 'NOT_FOUND',
        message: 'Data yang diminta tidak ditemukan.',
      }
      res.status(404).json(payload)
      return
    }

    logger.error(
      {
        err,
        requestId: req.requestId,
        method: req.method,
        path: req.path,
      },
      'Unhandled backend exception',
    )

    const fallback: ApiErrorResponse = {
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Terjadi kesalahan internal pada server.',
    }
    res.status(500).json(fallback)
  }
}

