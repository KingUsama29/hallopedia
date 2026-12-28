import type { RequestHandler } from 'express'
import multer from 'multer'
import {
  MAX_MATERIAL_FILE_BYTES,
  MAX_MATERIAL_FILES_PER_UPLOAD,
} from '../domain/file-magic.js'

const materialMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MATERIAL_FILE_BYTES,
    files: MAX_MATERIAL_FILES_PER_UPLOAD,
    fields: 10,
    fieldSize: 2 * 1024,
  },
})

const parseMaterialMultipart = materialMulter.fields([
  { name: 'files', maxCount: MAX_MATERIAL_FILES_PER_UPLOAD },
  { name: 'file', maxCount: 1 },
])

/**
 * Only invoke Multer when Content-Type is multipart/form-data so JSON Google Drive requests
 * pass cleanly through express.json() without interference.
 */
export const optionalMaterialUpload: RequestHandler = (req, res, next) => {
  if (req.is('multipart/form-data')) {
    parseMaterialMultipart(req, res, next)
    return
  }
  next()
}

export function extractUploadedFiles(req: Express.Request): Express.Multer.File[] {
  const files = req.files
  if (!files) return []
  if (Array.isArray(files)) return files
  const collected: Express.Multer.File[] = []
  if (Array.isArray(files.file)) collected.push(...files.file)
  if (Array.isArray(files.files)) collected.push(...files.files)
  return collected
}
