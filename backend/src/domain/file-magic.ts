export interface DetectedAllowedFile {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'
  extension: '.jpg' | '.png' | '.webp' | '.pdf'
}

export const MAX_MATERIAL_FILE_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_MATERIAL_FILES_PER_UPLOAD = 5
export const MAX_MATERIALS_PER_ORDER = 20

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const // %PDF-

function startsWithBytes(buffer: Buffer, bytes: readonly number[]): boolean {
  if (buffer.length < bytes.length) return false
  for (let i = 0; i < bytes.length; i++) {
    if (buffer[i] !== bytes[i]) return false
  }
  return true
}

/**
 * Inspect raw file header bytes (magic bytes) rather than trusting client-supplied MIME or extension.
 * Only JPEG, PNG, WEBP, and PDF are permitted.
 */
export function detectAllowedFileMagic(buffer: Buffer): DetectedAllowedFile | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null
  }

  // JPEG: FF D8 FF (SOI + marker)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: '.jpg' }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(buffer, PNG_SIGNATURE)) {
    return { mimeType: 'image/png', extension: '.png' }
  }

  // WEBP: "RIFF" <4 bytes size> "WEBP"
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mimeType: 'image/webp', extension: '.webp' }
  }

  // PDF: "%PDF-"
  if (startsWithBytes(buffer, PDF_SIGNATURE)) {
    return { mimeType: 'application/pdf', extension: '.pdf' }
  }

  return null
}

/**
 * Strip directory traversal tokens, path separators, and control characters from a display filename.
 * Never use the returned value as a storage key; always store files under server-generated UUID keys.
 */
export function sanitizeDisplayFilename(rawName: string, fallbackExt: string): string {
  const baseOnly = rawName.split(/[\\/]/).pop() ?? ''
  const cleaned = baseOnly
    .replace(/\.\.+/g, '.')
    .replace(/[^\w.\-\s()]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `materi-iklan${fallbackExt}`
  }
  return cleaned
}
