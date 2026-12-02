import type { Hono, MiddlewareHandler } from 'hono'
import type { AppEnv } from './http.js'
import { createRouteRegistrar, type OpenApiBuilder } from './openapi.js'

export function registerHealthRoutes(
  app: Hono<AppEnv>,
  openapi: OpenApiBuilder,
  sessionMiddleware: MiddlewareHandler<AppEnv>,
) {
  const route = createRouteRegistrar(app, openapi, sessionMiddleware, {
    basePath: '/api/health',
    tags: ['Health'],
    authenticated: false,
  })

  route(
    {
      method: 'get',
      path: '/',
      summary: 'Check that the backend is running',
      responses: {
        200: { description: 'The backend is running.' },
      },
    },
    c => c.body(null, 200),
  )
}
