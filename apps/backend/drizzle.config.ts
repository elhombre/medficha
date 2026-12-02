import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'drizzle-kit'

try {
  loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const url = process.env.DATABASE_URL_DIRECT?.trim() || process.env.DATABASE_URL?.trim()

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/db/schema.ts', './src/specialties/obgyn/schema.ts'],
  out: './drizzle',
  ...(url ? { dbCredentials: { url } } : {}),
})
