import { LocalAttachmentStorage, type LocalAttachmentStorageOptions } from './local-storage.js'
import { S3AttachmentStorage, type S3AttachmentStorageOptions } from './s3-storage.js'
import type { AttachmentStorage, AttachmentStorageKind } from './types.js'

export type CreateAttachmentStorageOptions = {
  kind?: string
  backendOrigin?: string
  uploadSecret?: string
  local?: LocalAttachmentStorageOptions
  s3?: S3AttachmentStorageOptions
}

export function createAttachmentStorage(options: CreateAttachmentStorageOptions = {}): AttachmentStorage {
  const raw = (options.kind ?? process.env.ATTACHMENT_STORAGE ?? 'local').trim().toLowerCase() || 'local'
  const kind = raw as AttachmentStorageKind

  switch (kind) {
    case 'local':
      return new LocalAttachmentStorage({
        baseUrl: options.backendOrigin,
        secret: options.uploadSecret,
        ...options.local,
      })
    case 's3':
      return new S3AttachmentStorage(options.s3)
    case 'modal':
      throw new Error('ATTACHMENT_STORAGE=modal is not implemented yet. Use "local" or "s3".')
    default:
      throw new Error(`Unsupported ATTACHMENT_STORAGE value "${raw}". Expected "local" or "s3".`)
  }
}
