/**
 * 本機伺服器入口。
 * - 開發時（npm run dev）只提供 /api，畫面由 Vite 提供並把 /api 轉過來。
 * - npm start 時若有 dist/，也一併提供建置好的前端。
 */
import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { aiConfigFromEnv } from './ai.ts'
import { createApp } from './app.ts'
import { Vault } from './vault.ts'

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file)
}

const port = Number(process.env.NOEMA_PORT ?? 5174)
const vault = new Vault(process.env.NOEMA_VAULT ?? './vault')
await vault.init()
if (vault.sqliteMigration) {
  const { lexemes, senses, questions, reviewStates, backup } = vault.sqliteMigration
  console.log(
    `已將舊版 JSON Vault 遷移至 SQLite（noema.db）：${lexemes} 詞、${senses} 詞義、${questions} 題、${reviewStates} 筆進度；舊檔已備份至 ${backup}/。`,
  )
}
if (vault.splitForms) {
  const { lexemes, backup } = vault.splitForms
  console.log(`已把 ${lexemes} 個多個詞寫在一起的詞拆成單一詞（例：「揭穿、駁斥」→「揭穿」「駁斥」）。舊檔備份在 ${backup}。`)
}

const ai = aiConfigFromEnv()
const app = createApp(vault, { ai })
if (existsSync('dist/index.html')) {
  app.use('/*', serveStatic({ root: './dist' }))
  app.get('*', serveStatic({ path: './dist/index.html' }))
}

const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`Noema API: http://127.0.0.1:${info.port}`)
  console.log(`Vault: ${vault.dbPath}（SQLite）`)
  console.log(`LLM API: ${ai ? ai.model : '未設定（AI 出題用 Prompt Bridge）'}`)
})

const shutdown = () => {
  vault.close()
  server.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
