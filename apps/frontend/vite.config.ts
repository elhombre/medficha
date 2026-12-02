import { readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const projectRoot = new URL('../../', import.meta.url)
const envDir = fileURLToPath(projectRoot)

function waitForBackend(host: string, port: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  return new Promise(resolve => {
    const attempt = () => {
      const socket = createConnection({ host, port })
      let settled = false
      const done = (connected: boolean) => {
        if (settled) return
        settled = true
        socket.destroy()
        if (connected || Date.now() >= deadline) resolve()
        else setTimeout(attempt, 100)
      }
      socket.once('connect', () => done(true))
      socket.once('error', () => done(false))
      socket.setTimeout(300, () => done(false))
    }
    attempt()
  })
}

export default defineConfig(async ({ mode, command, isPreview }) => {
  const { version }: { version: string } = JSON.parse(readFileSync(new URL('package.json', projectRoot), 'utf8'))
  const shared = {
    envDir,
    plugins: [react()],
    define: { __APP_VERSION__: JSON.stringify(version) },
  }

  if (command === 'serve' && !isPreview) {
    const env = loadEnv(mode, envDir, '')
    const host = env.APP_HOST?.trim()
    const frontendPort = Number(env.FRONTEND_PORT)
    const backendPort = Number(env.BACKEND_PORT)
    if (
      !host ||
      !Number.isInteger(frontendPort) ||
      frontendPort < 1 ||
      frontendPort > 65535 ||
      !Number.isInteger(backendPort) ||
      backendPort < 1 ||
      backendPort > 65535
    ) {
      throw new Error('Set APP_HOST, FRONTEND_PORT and BACKEND_PORT in code/.env.')
    }
    if (frontendPort === backendPort) {
      throw new Error('FRONTEND_PORT and BACKEND_PORT must be different.')
    }

    await waitForBackend(host, backendPort)

    return {
      ...shared,
      server: {
        host,
        port: frontendPort,
        strictPort: true,
        proxy: {
          '/api': {
            target: `http://${host}:${backendPort}`,
            changeOrigin: false,
          },
        },
      },
    }
  }

  return shared
})
