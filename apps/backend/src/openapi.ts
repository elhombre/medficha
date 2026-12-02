import type { Context, Hono, MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { sessionCookie } from './auth.js'
import type { AppEnv } from './http.js'

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'

export type OpenApiParam = {
  name: string
  in: 'path' | 'query'
  required: boolean
  description?: string
  schema: Record<string, unknown>
}

export type OpenApiResponseSpec = {
  description?: string
  schema?: z.ZodType
  content?: Record<string, { schema: Record<string, unknown> }>
}

export type RouteDoc = {
  method: HttpMethod
  path: string
  tags: string[]
  summary?: string
  authenticated?: boolean
  params?: OpenApiParam[]
  query?: z.ZodObject<z.ZodRawShape>
  body?: z.ZodType
  responses: Record<number, OpenApiResponseSpec>
}

export const uuidParam = (name: string, description?: string): OpenApiParam => ({
  name,
  in: 'path',
  required: true,
  ...(description ? { description } : {}),
  schema: { type: 'string', format: 'uuid' },
})

export const binaryContent = (mediaTypes: readonly string[]): Record<string, { schema: Record<string, unknown> }> =>
  Object.fromEntries(mediaTypes.map(type => [type, { schema: { type: 'string', format: 'binary' } }]))

function toJsonSchema(schema: z.ZodType, io: 'input' | 'output'): Record<string, unknown> {
  const { $schema: _, ...json } = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io,
    unrepresentable: 'any',
  }) as Record<string, unknown>
  return json
}

function queryToParams(schema: z.ZodObject<z.ZodRawShape>): OpenApiParam[] {
  const inputJson = toJsonSchema(schema, 'input')
  const outputJson = toJsonSchema(schema, 'output')
  const requiredSet = new Set(Array.isArray(inputJson.required) ? (inputJson.required as string[]) : [])
  const properties = (outputJson.properties ?? {}) as Record<string, Record<string, unknown>>
  return Object.entries(properties).map(([name, propSchema]) => ({
    name,
    in: 'query',
    required: requiredSet.has(name),
    schema: propSchema,
  }))
}

function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}')
}

function joinPaths(basePath: string, path: string): string {
  const normalizedBase = basePath.endsWith('/') && basePath !== '/' ? basePath.slice(0, -1) : basePath
  if (!path || path === '/') return normalizedBase || '/'
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${normalizedBase === '/' ? '' : normalizedBase}${normalizedPath}`
}

export class OpenApiBuilder {
  private readonly paths: Record<string, Record<string, unknown>> = {}

  register(doc: RouteDoc) {
    const openApiPath = toOpenApiPath(doc.path)
    const parameters: OpenApiParam[] = [...(doc.params ?? []), ...(doc.query ? queryToParams(doc.query) : [])]
    const responses: Record<string, Record<string, unknown>> = {}

    for (const [status, spec] of Object.entries(doc.responses)) {
      const entry: Record<string, unknown> = { description: spec.description ?? '' }
      if (spec.content) {
        entry.content = spec.content
      } else if (spec.schema) {
        entry.content = {
          'application/json': {
            schema: toJsonSchema(spec.schema, 'output'),
          },
        }
      }
      responses[status] = entry
    }

    const operation: Record<string, unknown> = {
      tags: doc.tags,
      ...(doc.summary ? { summary: doc.summary } : {}),
      parameters,
      responses,
    }

    if (doc.authenticated !== false) {
      operation.security = [{ session: [] }]
    }

    if (doc.body) {
      operation.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: toJsonSchema(doc.body, 'input'),
          },
        },
      }
    }

    this.paths[openApiPath] ??= {}
    this.paths[openApiPath][doc.method] = operation
  }

  document() {
    return {
      openapi: '3.1.0',
      info: {
        title: 'MedFicha API',
        version: '0.4',
      },
      paths: this.paths,
      components: {
        securitySchemes: {
          session: {
            type: 'apiKey',
            in: 'cookie',
            name: sessionCookie,
            description: 'Session cookie issued after signing in.',
          },
        },
      },
    }
  }
}

export type RouteGroupDefaults = {
  basePath: string
  tags: string[]
  authenticated?: boolean
  defaultParams?: OpenApiParam[]
  defaultResponses?: Record<number, OpenApiResponseSpec>
}

export type RouteHandler = (c: Context<AppEnv>) => Response | Promise<Response>

export function createRouteRegistrar(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
  defaults: RouteGroupDefaults,
) {
  return function registerRoute(spec: Omit<RouteDoc, 'tags'> & { tags?: string[] }, handler: RouteHandler) {
    const fullPath = joinPaths(defaults.basePath, spec.path)
    const authenticated = spec.authenticated ?? defaults.authenticated ?? true
    const params = [...(defaults.defaultParams ?? []), ...(spec.params ?? [])]
    const responses: Record<number, OpenApiResponseSpec> = {}
    if (authenticated) {
      responses[401] = { description: 'A valid sign-in session is required.' }
    }
    Object.assign(responses, defaults.defaultResponses, spec.responses)

    openapi.register({
      ...spec,
      path: fullPath,
      tags: spec.tags ?? defaults.tags,
      authenticated,
      params,
      responses,
    })

    if (authenticated) {
      app[spec.method](fullPath, sessionMiddleware, handler)
    } else {
      app[spec.method](fullPath, handler)
    }
  }
}
