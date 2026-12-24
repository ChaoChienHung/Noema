import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { allowedHostsFromEnv } from './server/localGuard.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'NOEMA_')
  const serverPort = Number(env.NOEMA_PORT ?? 5174)
  return {
    plugins: [react()],
    server: {
      // 只多放行 NOEMA_ALLOWED_HOSTS 明確列出的主機，和 API 守門同一份
      allowedHosts: allowedHostsFromEnv(env),
      proxy: { '/api': `http://127.0.0.1:${serverPort}` },
    },
    test: {
      include: ['tests/**/*.test.ts'],
    },
  }
})
