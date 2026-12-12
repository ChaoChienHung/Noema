/**
 * 本機 API。前端只透過這些路由讀寫 Vault，不直接碰檔案。
 */
import { Hono } from 'hono'
import { z } from 'zod'
import { Vault, VaultError } from './vault.ts'
import {
  checkReferences,
  filterContent,
  mergeContent,
  parseExchangeFile,
  parseProgressFile,
  reviewKey,
  toExchangeFile,
  toProgressFile,
  type Resolution,
} from '../shared/exchange.ts'
import { review, setMastered, type Rating } from '../shared/srs.ts'
import { ContentGraph } from '../shared/graph.ts'

const importBodySchema = z.object({
  file: z.unknown(),
  resolutions: z.record(z.string(), z.enum(['existing', 'incoming'])).default({}),
  defaultResolution: z.enum(['existing', 'incoming']).default('existing'),
  dryRun: z.boolean().default(false),
})

const reviewBodySchema = z.object({
  itemType: z.enum(['concept', 'symbol', 'question']),
  itemId: z.string(),
  lang: z.string().optional(),
  rating: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
})

const masteredBodySchema = z.object({
  itemType: z.enum(['concept', 'symbol', 'question']),
  itemId: z.string(),
  lang: z.string().optional(),
  mastered: z.boolean(),
  /** 取消已熟練時：true 重新計算，false 接續原本的排程 */
  restart: z.boolean().default(false),
})

type ItemType = z.infer<typeof reviewBodySchema>['itemType']

async function itemExists(vault: Vault, itemType: ItemType, itemId: string, lang?: string) {
  const content = await vault.loadContent()
  if (itemType === 'concept') return new ContentGraph(content).wordsFor(itemId, lang).length > 0
  if (itemType === 'symbol') return content.symbols.some((x) => x.id === itemId)
  return content.questions.some((x) => x.id === itemId)
}

export function createApp(vault: Vault) {
  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof VaultError) return c.json({ error: err.message, issues: err.issues }, 500)
    console.error(err)
    return c.json({ error: err.message }, 500)
  })

  app.get('/api/health', (c) => c.json({ ok: true }))

  app.get('/api/vault', async (c) => {
    const [content, progress] = await Promise.all([vault.loadContent(), vault.loadProgress()])
    return c.json({ vaultPath: vault.root, content, progress })
  })

  app.get('/api/export', async (c) => {
    const content = filterContent(await vault.loadContent(), {
      tag: c.req.query('tag') || undefined,
      lang: c.req.query('lang') || undefined,
    })
    return c.json(toExchangeFile(content))
  })

  app.get('/api/export/progress', async (c) => c.json(toProgressFile(await vault.loadProgress())))

  /** 匯入內容：驗證 → 合併 → 參照檢查 → 寫入。任何一步失敗都不寫入。dryRun 只回傳報告。 */
  app.post('/api/import', async (c) => {
    const body = importBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const parsed = parseExchangeFile(body.data.file)
    if (!parsed.ok) return c.json({ error: '檔案驗證失敗', issues: parsed.issues }, 400)

    return vault.exclusive(async () => {
      const existing = await vault.loadContent()
      const { result, report } = mergeContent(
        existing,
        parsed.value,
        body.data.resolutions as Record<string, Resolution>,
        body.data.defaultResolution,
      )
      const refIssues = checkReferences(result)
      if (refIssues.length) return c.json({ error: '參照檢查失敗', issues: refIssues, report }, 400)
      if (!body.data.dryRun) await vault.saveContent(result)
      return c.json({ ok: true, dryRun: body.data.dryRun, report })
    })
  })

  /** 匯入進度：同一個項目以較新的 lastReviewedAt 為準。 */
  app.post('/api/import/progress', async (c) => {
    const parsed = parseProgressFile(await c.req.json().catch(() => undefined))
    if (!parsed.ok) return c.json({ error: '檔案驗證失敗', issues: parsed.issues }, 400)
    return vault.exclusive(async () => {
      const merged = new Map((await vault.loadProgress()).map((s) => [reviewKey(s), s]))
      let updated = 0
      for (const s of parsed.value.reviewStates) {
        const current = merged.get(reviewKey(s))
        if (!current || (s.lastReviewedAt ?? '') > (current.lastReviewedAt ?? '')) {
          merged.set(reviewKey(s), s)
          updated++
        }
      }
      await vault.saveProgress([...merged.values()])
      return c.json({ ok: true, updated })
    })
  })

  app.post('/api/review', async (c) => {
    const body = reviewBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const { itemType, itemId, rating } = body.data
    // 概念的進度依語言分開；字母與題目本身就屬於某個語言，不記 lang
    const lang = itemType === 'concept' ? body.data.lang : undefined
    if (itemType === 'concept' && !lang) return c.json({ error: '複習概念時必須指定 lang' }, 400)
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId, lang))) return c.json({ error: `找不到 ${itemType} ${itemId}${lang ? `（${lang}）` : ''}` }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId, lang }
      const key = reviewKey(item)
      const next = review(
        progress.find((s) => reviewKey(s) === key),
        item,
        rating as Rating,
      )
      await vault.saveProgress([...progress.filter((s) => reviewKey(s) !== key), next])
      return c.json(next)
    })
  })

  /** 標成已熟練（不再進複習），或取消（重新計算或接續原本的排程）。 */
  app.post('/api/progress/mastered', async (c) => {
    const body = masteredBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const { itemType, itemId, mastered, restart } = body.data
    const lang = itemType === 'concept' ? body.data.lang : undefined
    if (itemType === 'concept' && !lang) return c.json({ error: '概念必須指定 lang' }, 400)
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId, lang))) return c.json({ error: `找不到 ${itemType} ${itemId}` }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId, lang }
      const key = reviewKey(item)
      const next = setMastered(
        progress.find((s) => reviewKey(s) === key),
        item,
        mastered,
        restart,
      )
      await vault.saveProgress([...progress.filter((s) => reviewKey(s) !== key), next])
      return c.json(next)
    })
  })

  return app
}
