import type { attachmentTypes } from '../../db/schema.js'
import { serviceUnavailable } from '../../http-error.js'

export type AttachmentStorageKind = 'local' | 's3' | 'modal'
export type AttachmentMediaType = (typeof attachmentTypes)[number]

export type UploadTargetInput = {
  storageKey: string
  byteSize: number
  expiresAt?: number
  mediaTypeHint?: string
}

export type UploadTarget = {
  url: string
  method: 'PUT'
  headers: Record<string, string>
}

export type InspectedObject = {
  byteSize: number
  headerBytes: Uint8Array
}

export type DownloadResponseInput = {
  storageKey: string
  fileName: string
  mediaType: AttachmentMediaType
}

export interface AttachmentStorage {
  readonly kind: AttachmentStorageKind
  createUploadTarget(input: UploadTargetInput): Promise<UploadTarget>
  copyUploadedObject?(sourceKey: string, destinationKey: string): Promise<boolean>
  inspectObject(storageKey: string): Promise<InspectedObject | null>
  createDownloadResponse(input: DownloadResponseInput): Promise<Response>
  deleteObject(storageKey: string): Promise<void>
}

export function buildContentDisposition(fileName: string): string {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    value => `%${value.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `inline; filename*=UTF-8''${encoded}`
}

export function storageUnavailable(message = 'Attachment storage is unavailable.') {
  return serviceUnavailable({
    statusCode: 503,
    code: 'attachment_storage_unavailable',
    message,
  })
}
