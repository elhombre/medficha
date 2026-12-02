import { badRequest, payloadTooLarge, unsupportedMediaType } from '../../http-error.js'
import type { AttachmentMediaType } from './types.js'

export const maxAttachmentBytes = 20 * 1024 * 1024
export const attachmentHeaderSampleBytes = 16

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const pdfSignature = [0x25, 0x50, 0x44, 0x46, 0x2d] as const

export function detectAttachmentMediaType(headerBytes: Uint8Array): AttachmentMediaType | null {
  if (headerBytes.length >= 3 && headerBytes[0] === 0xff && headerBytes[1] === 0xd8 && headerBytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (headerBytes.length >= pngSignature.length && pngSignature.every((byte, index) => headerBytes[index] === byte)) {
    return 'image/png'
  }
  if (headerBytes.length >= pdfSignature.length && pdfSignature.every((byte, index) => headerBytes[index] === byte)) {
    return 'application/pdf'
  }
  return null
}

export function validateAttachmentByteSize(byteSize: number): void {
  if (!Number.isSafeInteger(byteSize) || byteSize <= 0) {
    throw badRequest('Upload one nonempty file within the size limit.')
  }
  if (byteSize > maxAttachmentBytes) {
    throw payloadTooLarge('The uploaded file exceeds 20 MiB.')
  }
}

export function validateAttachmentHeader(headerBytes: Uint8Array): AttachmentMediaType {
  const mediaType = detectAttachmentMediaType(headerBytes)
  if (!mediaType) {
    throw unsupportedMediaType('Only JPEG, PNG, and PDF files are supported.')
  }
  return mediaType
}

export function sanitizeAttachmentFileName(originalName: string): string {
  const bytes = Buffer.from(originalName, 'latin1')
  const decoded = bytes.toString('utf8')
  const name = bytes.toString('latin1') === originalName && Buffer.from(decoded).equals(bytes) ? decoded : originalName
  return (
    name
      .replace(/[\\/\p{Cc}\p{Cs}]/gu, '_')
      .trim()
      .match(/^.{0,200}/u)?.[0] || 'attachment'
  )
}
