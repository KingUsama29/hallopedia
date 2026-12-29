import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Logger } from 'pino'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'

export type ContentDispositionMode = 'inline' | 'attachment'

export interface StorageUploadInput {
  key: string
  body: Buffer
  contentType: string
}

export interface StorageAccessInput {
  key: string
  downloadFilename: string
  contentType: string
  disposition?: ContentDispositionMode
  expiresInSeconds?: number
}

export type StorageAccessResult =
  | {
      mode: 'redirect'
      url: string
      expiresInSeconds: number
    }
  | {
      mode: 'buffer'
      buffer: Buffer
      contentType: string
      filename: string
    }

export interface StorageAdapter {
  readonly driver: 'b2' | 'local' | 'memory'
  uploadObject(input: StorageUploadInput): Promise<{ key: string }>
  getAccessUrlOrStream(input: StorageAccessInput): Promise<StorageAccessResult>
  deleteObject(key: string): Promise<void>
}

const DEFAULT_PRESIGNED_TTL_SECONDS = 300 // 5 minutes
const STORAGE_KEY_PATTERN = /^[a-zA-Z0-9/_-]+\.[a-z0-9]{2,5}$/

function assertSafeStorageKey(key: string): string {
  const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '')
  if (
    !normalized ||
    normalized.includes('..') ||
    !STORAGE_KEY_PATTERN.test(normalized)
  ) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Kunci penyimpanan berkas tidak valid.')
  }
  return normalized
}

export function buildContentDisposition(
  filename: string,
  disposition: ContentDispositionMode = 'attachment',
): string {
  const safeDisplay =
    Array.from(filename, (ch) => {
      const code = ch.charCodeAt(0)
      return code < 0x20 || code === 0x7f ? '_' : ch
    })
      .join('')
      .trim()
      .slice(0, 120) || 'materi-iklan'

  // RFC 6266 quoted-string fallback: pure printable ASCII without quotes, backslash, or semicolons
  const asciiFallback =
    Array.from(safeDisplay, (ch) => {
      const code = ch.charCodeAt(0)
      if (code < 0x20 || code > 0x7e || ch === '"' || ch === '\\' || ch === ';') return '_'
      return ch
    }).join('') || 'materi-iklan'

  // RFC 5987 ext-value: percent-encode characters outside attr-char (including ! ' ( ) *) required by Backblaze B2
  const encodedRfc5987 = encodeURIComponent(safeDisplay).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )

  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedRfc5987}`
}

export function buildContentDispositionAttachment(filename: string): string {
  return buildContentDisposition(filename, 'attachment')
}

interface AwsSdkErrorLike {
  name?: unknown
  Code?: unknown
  message?: unknown
  $metadata?: { httpStatusCode?: unknown }
}

function extractStorageErrorMeta(error: unknown): {
  errName: string
  errCode: string | null
  httpStatus: number | null
} {
  const err = error as AwsSdkErrorLike | null
  return {
    errName: typeof err?.name === 'string' ? err.name : 'UnknownError',
    errCode: typeof err?.Code === 'string' ? err.Code : null,
    httpStatus:
      typeof err?.$metadata?.httpStatusCode === 'number' ? err.$metadata.httpStatusCode : null,
  }
}

export class B2S3StorageAdapter implements StorageAdapter {
  public readonly driver = 'b2' as const
  private readonly client: S3Client
  private readonly bucket: string
  private readonly logger: Logger | undefined

  constructor(
    config: {
      endpoint: string
      region: string
      bucket: string
      keyId: string
      appKey: string
    },
    logger?: Logger,
  ) {
    this.bucket = config.bucket
    this.logger = logger
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: config.keyId,
        secretAccessKey: config.appKey,
      },
    })
  }

  async uploadObject(input: StorageUploadInput): Promise<{ key: string }> {
    const key = assertSafeStorageKey(input.key)
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: input.body,
          ContentType: input.contentType,
        }),
      )
      return { key }
    } catch (error) {
      this.logger?.error(extractStorageErrorMeta(error), 'Backblaze B2 object upload failed')
      throw new AppError(
        502,
        'STORAGE_UPLOAD_FAILED',
        'Gagal mengunggah berkas ke penyimpanan cloud Backblaze B2.',
      )
    }
  }

  async getAccessUrlOrStream(input: StorageAccessInput): Promise<StorageAccessResult> {
    const key = assertSafeStorageKey(input.key)
    const expiresInSeconds = Math.max(
      60,
      Math.min(600, Math.floor(input.expiresInSeconds ?? DEFAULT_PRESIGNED_TTL_SECONDS)),
    )
    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: input.contentType,
        ResponseContentDisposition: buildContentDisposition(
          input.downloadFilename,
          input.disposition ?? 'attachment',
        ),
      })
      const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds })
      return {
        mode: 'redirect',
        url,
        expiresInSeconds,
      }
    } catch (error) {
      this.logger?.error(extractStorageErrorMeta(error), 'Backblaze B2 presigned URL failed')
      throw new AppError(
        502,
        'STORAGE_ACCESS_FAILED',
        'Gagal membuat tautan unduhan aman dari Backblaze B2.',
      )
    }
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = assertSafeStorageKey(key)
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        }),
      )
    } catch (error) {
      // Best-effort cleanup; avoid breaking primary delete flow if blob is already gone
      this.logger?.warn(extractStorageErrorMeta(error), 'Backblaze B2 best-effort delete failed')
    }
  }
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  public readonly driver = 'local' as const
  private readonly baseDir: string

  constructor(storageLocalDir: string) {
    this.baseDir = path.resolve(process.cwd(), storageLocalDir)
  }

  private resolveSafePath(rawKey: string): string {
    const key = assertSafeStorageKey(rawKey)
    const resolved = path.resolve(this.baseDir, key)
    const baseWithSep = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`
    if (!resolved.startsWith(baseWithSep)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Akses jalur penyimpanan di luar direktori ditolak.')
    }
    return resolved
  }

  async uploadObject(input: StorageUploadInput): Promise<{ key: string }> {
    const key = assertSafeStorageKey(input.key)
    const targetPath = this.resolveSafePath(key)
    await mkdir(path.dirname(targetPath), { recursive: true })
    await writeFile(targetPath, input.body)
    return { key }
  }

  async getAccessUrlOrStream(input: StorageAccessInput): Promise<StorageAccessResult> {
    const targetPath = this.resolveSafePath(input.key)
    try {
      const buffer = await readFile(targetPath)
      return {
        mode: 'buffer',
        buffer,
        contentType: input.contentType,
        filename: input.downloadFilename,
      }
    } catch {
      throw new AppError(404, 'MATERIAL_FILE_NOT_FOUND', 'Berkas materi tidak ditemukan di penyimpanan.')
    }
  }

  async deleteObject(key: string): Promise<void> {
    const targetPath = this.resolveSafePath(key)
    try {
      await unlink(targetPath)
    } catch {
      // Ignore ENOENT on best-effort cleanup
    }
  }
}

export class MemoryStorageAdapter implements StorageAdapter {
  public readonly driver = 'memory' as const
  public readonly objects = new Map<string, { body: Buffer; contentType: string }>()

  async uploadObject(input: StorageUploadInput): Promise<{ key: string }> {
    const key = assertSafeStorageKey(input.key)
    this.objects.set(key, { body: Buffer.from(input.body), contentType: input.contentType })
    return { key }
  }

  async getAccessUrlOrStream(input: StorageAccessInput): Promise<StorageAccessResult> {
    const key = assertSafeStorageKey(input.key)
    const entry = this.objects.get(key)
    if (!entry) {
      throw new AppError(404, 'MATERIAL_FILE_NOT_FOUND', 'Berkas materi tidak ditemukan di penyimpanan.')
    }
    return {
      mode: 'buffer',
      buffer: Buffer.from(entry.body),
      contentType: entry.contentType,
      filename: input.downloadFilename,
    }
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = assertSafeStorageKey(key)
    this.objects.delete(safeKey)
  }
}

export function createStorageAdapter(
  env: Pick<
    AppEnv,
    'STORAGE_DRIVER' | 'STORAGE_LOCAL_DIR' | 'B2_ENDPOINT' | 'B2_REGION' | 'B2_BUCKET' | 'B2_KEY_ID' | 'B2_APP_KEY'
  >,
  logger?: Logger,
): StorageAdapter {
  if (
    env.STORAGE_DRIVER === 'b2' &&
    env.B2_ENDPOINT &&
    env.B2_REGION &&
    env.B2_BUCKET &&
    env.B2_KEY_ID &&
    env.B2_APP_KEY
  ) {
    return new B2S3StorageAdapter(
      {
        endpoint: env.B2_ENDPOINT,
        region: env.B2_REGION,
        bucket: env.B2_BUCKET,
        keyId: env.B2_KEY_ID,
        appKey: env.B2_APP_KEY,
      },
      logger,
    )
  }
  return new LocalDiskStorageAdapter(env.STORAGE_LOCAL_DIR)
}

