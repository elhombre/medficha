import { type FileHandle, mkdir, open, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { Readable } from 'node:stream'
import { z } from 'zod'
import { badRequest, conflict, notFound } from '../../http-error.js'
import {
  defaultLocalUploadTokenTtlMs,
  type LocalUploadTokenPayload,
  signLocalUploadToken,
  verifyLocalUploadToken,
} from './tokens.js'
import {
  type AttachmentStorage,
  buildContentDisposition,
  type DownloadResponseInput,
  type InspectedObject,
  storageUnavailable,
  type UploadTarget,
  type UploadTargetInput,
} from './types.js'
import { attachmentHeaderSampleBytes } from './validation.js'

const storageKeySchema = z.uuid()

export type LocalAttachmentStorageOptions = {
  directory?: string
  secret?: string
  baseUrl?: string
  uploadUrlTtlMs?: number
}

export class LocalAttachmentStorage implements AttachmentStorage {
  readonly kind = 'local' as const

  constructor(private readonly options: LocalAttachmentStorageOptions = {}) {}

  private resolveDirectory(): string {
    const dir = (this.options.directory ?? process.env.ATTACHMENT_DIR)?.trim()
    if (!dir || !isAbsolute(dir)) {
      throw storageUnavailable('Set ATTACHMENT_DIR to an absolute path.')
    }
    return dir
  }

  private resolveSecret(): string {
    const secret = (this.options.secret ?? process.env.BETTER_AUTH_SECRET)?.trim()
    if (!secret) {
      throw storageUnavailable('Attachment upload signing secret is not configured.')
    }
    return secret
  }

  private resolveObjectPath(storageKey: string): string {
    const parsed = storageKeySchema.safeParse(storageKey)
    if (!parsed.success) {
      throw badRequest('Invalid attachment storage key.')
    }
    return join(this.resolveDirectory(), parsed.data)
  }

  async createUploadTarget({ storageKey, byteSize, expiresAt }: UploadTargetInput): Promise<UploadTarget> {
    this.resolveObjectPath(storageKey)
    const secret = this.resolveSecret()
    const ttlMs = this.options.uploadUrlTtlMs ?? defaultLocalUploadTokenTtlMs
    const exp = Math.min(Date.now() + ttlMs, expiresAt ?? Infinity)
    const token = signLocalUploadToken({ storageKey, byteSize, exp }, secret)
    const path = `/api/attachments/local-upload/${token}`
    const url = this.options.baseUrl ? new URL(path, this.options.baseUrl).href : path
    return { url, method: 'PUT', headers: {} }
  }

  verifyUploadToken(token: string, now?: number): LocalUploadTokenPayload {
    return verifyLocalUploadToken(token, this.resolveSecret(), now)
  }

  async writeUploadedObject(storageKey: string, bytes: Uint8Array): Promise<void> {
    const filePath = this.resolveObjectPath(storageKey)
    const dir = this.resolveDirectory()
    await mkdir(dir, { recursive: true, mode: 0o700 })
    try {
      await writeFile(filePath, bytes, { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw conflict('This upload slot has already been used.')
      }
      throw storageUnavailable('Attachment storage is unavailable.')
    }
  }

  async inspectObject(storageKey: string): Promise<InspectedObject | null> {
    const filePath = this.resolveObjectPath(storageKey)
    let handle: FileHandle
    try {
      handle = await open(filePath, 'r')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw storageUnavailable('Attachment storage is unavailable.')
    }
    try {
      const info = await handle.stat()
      const sample = Buffer.alloc(attachmentHeaderSampleBytes)
      const { bytesRead } = await handle.read(sample, 0, sample.length, 0)
      return {
        byteSize: info.size,
        headerBytes: new Uint8Array(sample.subarray(0, bytesRead)),
      }
    } finally {
      await handle.close()
    }
  }

  async createDownloadResponse({ storageKey, fileName, mediaType }: DownloadResponseInput): Promise<Response> {
    const filePath = this.resolveObjectPath(storageKey)
    let handle: FileHandle
    try {
      handle = await open(filePath, 'r')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw notFound('This attachment is unavailable.')
      }
      throw storageUnavailable('Attachment storage is unavailable.')
    }
    try {
      const info = await handle.stat()
      const stream = Readable.toWeb(handle.createReadStream()) as ReadableStream<Uint8Array>
      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': mediaType,
          'Content-Disposition': buildContentDisposition(fileName),
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'",
          'Cache-Control': 'no-store',
          'Content-Length': String(info.size),
        },
      })
    } catch (error) {
      await handle.close().catch(() => {})
      throw error
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const filePath = this.resolveObjectPath(storageKey)
    await rm(filePath, { force: true })
  }
}
