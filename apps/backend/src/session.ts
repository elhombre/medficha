import type { MiddlewareHandler } from 'hono'
import type { Auth } from './auth.js'
import type { AppEnv } from './http.js'
import { forbidden, unauthorized } from './http-error.js'

export type SessionMiddlewareOptions = {
  getAuth: () => Auth
  allowedOrigins: readonly string[]
}

export function createSessionMiddleware({
  getAuth,
  allowedOrigins,
}: SessionMiddlewareOptions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const current = await getAuth().api.getSession({ headers: c.req.raw.headers })
    if (!current) throw unauthorized('Sign in to access workspaces.')

    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && origin && !allowedOrigins.includes(origin)) {
      throw forbidden('The request origin is not allowed.')
    }

    c.set('actor', { id: current.user.id, role: current.user.role })
    c.set('account', {
      name: current.user.name,
      email: current.user.email,
      isRegistryAdmin: current.user.isRegistryAdmin === true,
    })

    await next()
  }
}
