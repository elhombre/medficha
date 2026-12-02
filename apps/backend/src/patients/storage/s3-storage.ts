import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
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

const defaultUploadUrlTtlSeconds = 600
const defaultDownloadUrlTtlSeconds = 120

export type S3AttachmentStorageOptions = {
  endpoint?: string
  region?: string
  bucket?: string
  accessKeyId?: string
  secretAccessKey?: string
  forcePathStyle?: boolean
  uploadUrlTtlSeconds?: number
  downloadUrlTtlSeconds?: number
}

type ResolvedS3Config = {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  forcePathStyle: boolean
}

function parseBoolean(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true'
}

function isS3NotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } }
  return (
    candidate.$metadata?.httpStatusCode === 404 ||
    candidate.name === 'NoSuchKey' ||
    candidate.name === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.Code === 'NotFound'
  )
}

function isS3InvalidRange(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } }
  return (
    candidate.$metadata?.httpStatusCode === 416 ||
    candidate.name === 'InvalidRange' ||
    candidate.Code === 'InvalidRange'
  )
}

function parseTotalSizeFromContentRange(contentRange: string | undefined): number | null {
  if (!contentRange) return null
  const match = /\/(\d+)$/.exec(contentRange.trim())
  if (!match) return null
  const total = Number(match[1])
  return Number.isSafeInteger(total) && total >= 0 ? total : null
}

export class S3AttachmentStorage implements AttachmentStorage {
  readonly kind = 's3' as const
  private cachedClients: { key: string; client: S3Client; copyClient: S3Client } | null = null

  constructor(private readonly options: S3AttachmentStorageOptions = {}) {}

  private resolveConfig(): ResolvedS3Config {
    const endpoint = (this.options.endpoint ?? process.env.S3_ENDPOINT)?.trim()
    const region = (this.options.region ?? process.env.S3_REGION)?.trim()
    const bucket = (this.options.bucket ?? process.env.S3_BUCKET)?.trim()
    const accessKeyId = (this.options.accessKeyId ?? process.env.S3_ACCESS_KEY_ID)?.trim()
    const secretAccessKey = (this.options.secretAccessKey ?? process.env.S3_SECRET_ACCESS_KEY)?.trim()
    const forcePathStyle =
      this.options.forcePathStyle !== undefined
        ? this.options.forcePathStyle
        : parseBoolean(process.env.S3_FORCE_PATH_STYLE)

    if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) {
      throw storageUnavailable(
        'Configure S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.',
      )
    }

    try {
      const parsed = new URL(endpoint)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid endpoint protocol')
      }
    } catch {
      throw storageUnavailable('S3_ENDPOINT must be a valid HTTP or HTTPS URL.')
    }

    return { endpoint, region, bucket, accessKeyId, secretAccessKey, forcePathStyle }
  }

  private getClients() {
    const config = this.resolveConfig()
    const cacheKey = `${config.endpoint}|${config.region}|${config.forcePathStyle}|${config.accessKeyId}|${config.secretAccessKey}`
    if (!this.cachedClients || this.cachedClients.key !== cacheKey) {
      const options: S3ClientConfig = {
        endpoint: config.endpoint,
        region: config.region,
        forcePathStyle: config.forcePathStyle,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      }
      this.cachedClients = {
        key: cacheKey,
        client: new S3Client(options),
        // A retried copy could read a different upload and overwrite the verified destination.
        copyClient: new S3Client({ ...options, maxAttempts: 1 }),
      }
    }
    return { ...this.cachedClients, bucket: config.bucket }
  }

  async createUploadTarget({ storageKey, byteSize, expiresAt }: UploadTargetInput): Promise<UploadTarget> {
    const { client, bucket } = this.getClients()
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: storageKey,
      ContentLength: byteSize,
    })
    const signingDate = new Date()
    const ttl = this.options.uploadUrlTtlSeconds ?? defaultUploadUrlTtlSeconds
    const expiresIn =
      expiresAt === undefined ? ttl : Math.min(ttl, Math.floor((expiresAt - signingDate.getTime()) / 1_000))
    if (expiresIn <= 0) throw storageUnavailable('The attachment upload reservation has expired.')
    const url = await getSignedUrl(client, command, { expiresIn, signingDate })
    return { url, method: 'PUT', headers: {} }
  }

  async copyUploadedObject(sourceKey: string, destinationKey: string): Promise<boolean> {
    const { copyClient, bucket } = this.getClients()
    try {
      await copyClient.send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: destinationKey,
          CopySource: `${bucket}/${sourceKey}`,
          MetadataDirective: 'REPLACE',
        }),
      )
      return true
    } catch (error) {
      if (isS3NotFound(error)) return false
      throw storageUnavailable()
    }
  }

  async inspectObject(storageKey: string): Promise<InspectedObject | null> {
    const { client, bucket } = this.getClients()
    try {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: storageKey,
          Range: `bytes=0-${attachmentHeaderSampleBytes - 1}`,
        }),
      )
      const bodyBytes = response.Body ? await response.Body.transformToByteArray() : new Uint8Array(0)
      const headerBytes =
        bodyBytes.length > attachmentHeaderSampleBytes ? bodyBytes.subarray(0, attachmentHeaderSampleBytes) : bodyBytes

      let byteSize = parseTotalSizeFromContentRange(response.ContentRange)
      if (byteSize === null) {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: storageKey }))
        byteSize = head.ContentLength ?? response.ContentLength ?? bodyBytes.length
      }

      return { byteSize, headerBytes }
    } catch (error) {
      if (isS3NotFound(error)) return null
      if (isS3InvalidRange(error)) {
        try {
          const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: storageKey }))
          return { byteSize: head.ContentLength ?? 0, headerBytes: new Uint8Array(0) }
        } catch (headError) {
          if (isS3NotFound(headError)) return null
          throw storageUnavailable('Attachment storage is unavailable.')
        }
      }
      throw storageUnavailable('Attachment storage is unavailable.')
    }
  }

  async createDownloadResponse({ storageKey, fileName, mediaType }: DownloadResponseInput): Promise<Response> {
    const { client, bucket } = this.getClients()
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: storageKey,
      ResponseContentType: mediaType,
      ResponseContentDisposition: buildContentDisposition(fileName),
    })
    const url = await getSignedUrl(client, command, {
      expiresIn: this.options.downloadUrlTtlSeconds ?? defaultDownloadUrlTtlSeconds,
    })
    return new Response(null, {
      status: 302,
      headers: {
        Location: url,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    })
  }

  async deleteObject(storageKey: string): Promise<void> {
    const { client, bucket } = this.getClients()
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }))
    } catch (error) {
      if (isS3NotFound(error)) return
      throw error
    }
  }
}
