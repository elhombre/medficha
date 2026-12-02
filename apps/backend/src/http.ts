import type { Context } from 'hono'
import { z } from 'zod'
import { badRequest, payloadTooLarge } from './http-error.js'
import type { Actor } from './workspaces/workspace-operations.js'

export type SessionAccount = {
  name: string
  email: string
  isRegistryAdmin: boolean
}

export type AppEnv = {
  Variables: {
    actor: Actor
    account: SessionAccount
  }
}

const uuidSchema = z.uuid()

export function parseUuid(value: string | undefined, name = 'id'): string {
  const parsed = uuidSchema.safeParse(value)
  if (!parsed.success) throw badRequest(`Invalid UUID parameter "${name}".`)
  return parsed.data
}

export async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw badRequest('Invalid JSON request body.')
  }
}

export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  message = 'Check the values in the form.',
): z.output<Schema> {
  const result = schema.safeParse(value)
  if (!result.success) throw badRequest(message)
  return result.data
}

export async function readRawBodyWithLimit(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw payloadTooLarge('The uploaded file exceeds 20 MiB.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const combined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return combined
}

export function noContent(c: Context) {
  return c.body(null, 204)
}
