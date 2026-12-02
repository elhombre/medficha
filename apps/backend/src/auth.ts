import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import type { Database } from './db/database.js'
import { account, roles, session, user, verification } from './db/schema.js'
import { requiredEnv, resolveAppOrigin } from './env.js'

export const sessionCookie = 'medficha.session_token'
export const minPasswordLength = 12
export const maxPasswordLength = 128

export type ConfigureAuthOptions = {
  appOrigin?: string
  trustedOrigins?: readonly string[]
  secret?: string
}

export function configureAuth(db: Database, options: ConfigureAuthOptions = {}) {
  const origin = options.appOrigin ?? resolveAppOrigin()
  const trustedOrigins = [...new Set([origin, ...(options.trustedOrigins ?? [])])]
  const useSecureCookies = origin.startsWith('https://')
  return betterAuth({
    baseURL: origin,
    secret: options.secret ?? requiredEnv('BETTER_AUTH_SECRET'),
    database: drizzleAdapter(db, { provider: 'pg', schema: { user, account, session, verification } }),
    trustedOrigins,
    advanced: {
      cookiePrefix: 'medficha',
      useSecureCookies,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: useSecureCookies,
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength,
      maxPasswordLength,
    },
    user: {
      additionalFields: {
        role: { type: [...roles], input: false, required: true },
        isRegistryAdmin: { type: 'boolean', input: false, defaultValue: false },
      },
    },
  })
}

export type Auth = ReturnType<typeof configureAuth>
