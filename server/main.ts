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
// NOEMA_CACHE=0 可關閉記憶體快取（每個請求都重讀 Vault）
const vault = new Vault(process.env.NOEMA_VAULT ?? './vault', { cache: process.env.NOEMA_CACHE !== '0' })
await vault.init()
if (vault.upgraded) {
  const { droppedRelations, droppedConceptRefs, droppedReviewStates, backup } = vault.upgraded
  const dropped = Object.entries(droppedRelations).map(([type, n]) => `${type} ${n} 筆`).join('、') || '無'
  console.log(`Vault 已從 version 1 升級到 2（移除 Concept）。舊資料備份在 ${backup}。`)
  console.log(`  捨棄的概念關係：${dropped}；對不到詞義的題目參照 ${droppedConceptRefs} 個、單字卡進度 ${droppedReviewStates} 筆`)
}
if (vault.splitForms) {
  const { lexemes, backup } = vault.splitForms
  console.log(`已把 ${lexemes} 個多個詞寫在一起的詞拆成單一詞（例：「揭穿、駁斥」→「揭穿」「駁斥」）。拆之前的資料備份在 ${backup}。`)
}

const ai = aiConfigFromEnv()
const app = createApp(vault, { ai })
if (existsSync('dist/index.html')) {
  app.use('/*', serveStatic({ root: './dist' }))
  app.get('*', serveStatic({ path: './dist/index.html' }))
}

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`Noema API: http://127.0.0.1:${info.port}`)
  console.log(`Vault: ${vault.root}${vault.caching ? '（記憶體快取：開）' : ''}`)
  console.log(`LLM API: ${ai ? ai.model : '未設定（AI 出題用 Prompt Bridge）'}`)
})
