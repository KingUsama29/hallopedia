import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { AppEnv } from '../config/env.js'
import { AppError } from '../domain/errors.js'

export interface StorageUploadInput {
  key: string
  body: Buffer
  contentType: string
}

export interface StorageAccessInput {
  key: string
  downloadFilename: string
  contentType: string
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

export function buildContentDispositionAttachment(filename: string): string {
  const safeAscii = filename.replace(/["\\\r\n]/g, '_').slice(0, 120) || 'materi-iklan'
  const encoded = encodeURIComponent(safeAscii)
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`
}

export class B2S3StorageAdapter implements StorageAdapter {
  public readonly driver = 'b2' as const
  private readonly client: S3Client
  private readonly bucket: string

  constructor(
    config: {
      endpoint: string
      region: string
      bucket: string
      keyId: string
      appKey: string
    },
  ) {
    this.bucket = config.bucket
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
    } catch {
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
        ResponseContentDisposition: buildContentDispositionAttachment(input.downloadFilename),
      })
      const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds })
      return {
        mode: 'redirect',
        url,
        expiresInSeconds,
      }
    } catch {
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
    } catch {
      // Best-effort cleanup; avoid breaking primary delete flow if blob is already gone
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
): StorageAdapter {
  if (
    env.STORAGE_DRIVER === 'b2' &&
    env.B2_ENDPOINT &&
    env.B2_REGION &&
    env.B2_BUCKET &&
    env.B2_KEY_ID &&
    env.B2_APP_KEY
  ) {
    return new B2S3StorageAdapter({
      endpoint: env.B2_ENDPOINT,
      region: env.B2_REGION,
      bucket: env.B2_BUCKET,
      keyId: env.B2_KEY_ID,
      appKey: env.B2_APP_KEY,
    })
  }
  return new LocalDiskStorageAdapter(env.STORAGE_LOCAL_DIR)
}

