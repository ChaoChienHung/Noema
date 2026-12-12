import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'NOEMA_')
  const serverPort = Number(env.NOEMA_PORT ?? 5174)
  return {
    plugins: [react()],
    server: {
      proxy: { '/api': `http://127.0.0.1:${serverPort}` },
    },
    test: {
      include: ['tests/**/*.test.ts'],
    },
  }
})
