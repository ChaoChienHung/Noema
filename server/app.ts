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
import { review, type Rating } from '../shared/srs.ts'
import { ContentGraph } from '../shared/graph.ts'

const importBodySchema = z.object({
  file: z.unknown(),
  resolutions: z.record(z.string(), z.enum(['existing', 'incoming'])).default({}),
  defaultResolution: z.enum(['existing', 'incoming']).default('existing'),
  dryRun: z.boolean().default(false),
})

const reviewBodySchema = z.object({
  itemType: z.enum(['concept', 'question']),
  itemId: z.string(),
  lang: z.string().optional(),
  rating: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
})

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
    // 概念的進度依語言分開；題目本身就屬於某個語言，不記 lang
    const lang = itemType === 'concept' ? body.data.lang : undefined
    if (itemType === 'concept' && !lang) return c.json({ error: '複習概念時必須指定 lang' }, 400)
    return vault.exclusive(async () => {
      const content = await vault.loadContent()
      const exists =
        itemType === 'concept'
          ? new ContentGraph(content).wordsFor(itemId, lang).length > 0
          : content.questions.some((x) => x.id === itemId)
      if (!exists) return c.json({ error: `找不到 ${itemType} ${itemId}${lang ? `（${lang}）` : ''}` }, 404)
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

  return app
}
