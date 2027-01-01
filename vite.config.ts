import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { allowedHostsFromEnv } from './server/localGuard.ts'

/** 建置時輸出 /sw.js：填入這一版所有的程式檔，版本由檔案清單與內容算出（docs/tech/offline-sync.md） */
function serviceWorker(): Plugin {
  return {
    name: 'noema-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = readdirSync('public').filter((f) => !f.startsWith('.'))
      const source = readFileSync('src/sw.js', 'utf8')
      const hash = createHash('sha256').update(source)
      for (const f of files) hash.update(readFileSync(`public/${f}`))
      for (const [name, item] of Object.entries(bundle)) hash.update(name).update(item.type === 'chunk' ? item.code : item.source)
      const urls = ['/', ...files.map((f) => `/${f}`), ...Object.keys(bundle).filter((f) => f !== 'index.html').map((f) => `/${f}`)]
      const body = source.replace('__VERSION__', hash.digest('hex').slice(0, 16)).replace('__FILES__', JSON.stringify(urls))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: body })
    },
  }
}

/** 手機 App 的頁面只能載入自己的檔案、不能連到外面；同步走原生 HTTP，不受影響。Capacitor 在舊的 WebView 會用行內程式啟動，所以保留 unsafe-inline */
const APP_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
const appCsp: Plugin = {
  name: 'noema-app-csp',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: APP_CSP }, injectTo: 'head-prepend' }],
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'NOEMA_')
  const serverPort = Number(env.NOEMA_PORT ?? 5174)
  return {
    // 手機 App 的檔案包在安裝檔裡，不需要 service worker
    plugins: [react(), ...(mode === 'app' ? [appCsp] : [serviceWorker()])],
    build: { outDir: mode === 'app' ? 'dist-app' : 'dist' },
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
