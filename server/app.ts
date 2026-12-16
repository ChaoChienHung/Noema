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
import { PRACTICE_MODES, QUESTION_TYPES, REVIEW_ITEM_TYPES, normalizeRelation, practiceSessionSchema, senseRelationSchema } from '../shared/model.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { buildQuestionPrompt, parseQuestionReply } from '../shared/questionBridge.ts'
import { buildPracticeReviewPrompt } from '../shared/practiceBridge.ts'
import { deleteLexeme } from '../shared/deleteLexeme.ts'
import { ENRICH_BATCH_LIMIT, buildEnrichPrompt, parseEnrichReply } from '../shared/enrichBridge.ts'
import { AiError, chatComplete, type AiConfig, type FetchLike } from './ai.ts'

const importBodySchema = z.object({
  file: z.unknown(),
  resolutions: z.record(z.string(), z.enum(['existing', 'incoming'])).default({}),
  defaultResolution: z.enum(['existing', 'incoming']).default('existing'),
  dryRun: z.boolean().default(false),
})

const reviewBodySchema = z.object({
  itemType: z.enum(REVIEW_ITEM_TYPES),
  itemId: z.string(),
  rating: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
})

const masteredBodySchema = z.object({
  itemType: z.enum(REVIEW_ITEM_TYPES),
  itemId: z.string(),
  mastered: z.boolean(),
  /** 取消已熟練時：true 重新計算，false 接續原本的排程 */
  restart: z.boolean().default(false),
})

const knownLang = z.string().refine(isKnownLanguage)

const aiQuestionsBodySchema = z.object({
  senseIds: z.array(z.string()).min(1),
  types: z.array(z.enum(QUESTION_TYPES)).min(1),
  count: z.number().int().min(1).max(50),
  learnLang: knownLang,
  systemLang: knownLang,
  notes: z.string().optional(),
  tags: z.array(z.string().min(1)).default([]),
})

const aiEnrichBodySchema = z.object({
  senseIds: z.array(z.string()).min(1).max(ENRICH_BATCH_LIMIT),
  learnLang: knownLang,
  systemLang: knownLang,
  notes: z.string().optional(),
})

const lexemeDeleteBodySchema = z.object({ lexemeId: z.string().min(1), dryRun: z.boolean().default(false) })

const practiceSessionCreateSchema = z.object({
  id: z.string().optional(),
  mode: z.enum(PRACTICE_MODES),
  lang: knownLang,
  systemLang: knownLang.optional(),
  title: z.string().min(1),
  passageId: z.string().optional(),
  senseIds: z.array(z.string()).default([]),
  prompt: z.string().optional(),
  input: z.string().default(''),
  feedback: z.string().default(''),
  score: z
    .object({
      correct: z.number().int().min(0),
      total: z.number().int().min(1),
    })
    .optional(),
  reviewSource: z.enum(['bridge', 'api', 'static', 'manual']).default('manual'),
  createdAt: z.string().optional(),
})

const aiPracticeReviewBodySchema = z.object({
  mode: z.enum(PRACTICE_MODES),
  learnLang: knownLang,
  systemLang: knownLang,
  title: z.string().min(1),
  prompt: z.string().optional(),
  input: z.string().min(1),
})

type ItemType = z.infer<typeof reviewBodySchema>['itemType']

async function itemExists(vault: Vault, itemType: ItemType, itemId: string) {
  const content = await vault.loadContent()
  if (itemType === 'sense') return content.senses.some((x) => x.id === itemId)
  if (itemType === 'symbol') return content.symbols.some((x) => x.id === itemId)
  return content.questions.some((x) => x.id === itemId)
}

export interface AppOptions {
  /** Mode B / C 的設定；沒有時 AI 相關功能鎖住 */
  ai?: AiConfig
  /** 測試用：取代全域 fetch */
  fetch?: FetchLike
}

export function createApp(vault: Vault, options: AppOptions = {}) {
  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof VaultError) return c.json({ error: err.message, issues: err.issues }, 500)
    console.error(err)
    return c.json({ error: err.message }, 500)
  })

  app.get('/api/health', (c) => c.json({ ok: true }))

  /** AI（Mode B / C）是否設定好；只回傳模型名稱，不回傳端點與 API Key。 */
  app.get('/api/ai/status', (c) => c.json({ available: Boolean(options.ai), model: options.ai?.model }))

  /**
   * 用 LLM API 出題：組出和 Prompt Bridge 相同的 Prompt、呼叫模型、解析回答。
   * 只回傳解析好的交換格式檔案，不寫入；寫入一律由前端再送 /api/import。
   */
  app.post('/api/ai/questions', async (c) => {
    if (!options.ai) return c.json({ error: '還沒有設定 LLM API（.env.local 的 NOEMA_AI_BASE_URL、NOEMA_AI_MODEL）' }, 409)
    const body = aiQuestionsBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const graph = new ContentGraph(await vault.loadContent())
    const missing = body.data.senseIds.filter((id) => !graph.sense(id))
    if (missing.length) return c.json({ error: `找不到詞義 ${missing.join('、')}` }, 400)
    let reply: string
    try {
      reply = await chatComplete(options.ai, buildQuestionPrompt(graph, body.data), options.fetch)
    } catch (err) {
      if (err instanceof AiError) return c.json({ error: err.message }, 502)
      throw err
    }
    const parsed = parseQuestionReply(reply, {
      learnLang: body.data.learnLang,
      systemLang: body.data.systemLang,
      knownSenseIds: new Set(graph.content.senses.map((x) => x.id)),
      tags: body.data.tags,
    })
    if (!parsed.ok) return c.json({ error: 'AI 回答的題目驗證失敗', issues: parsed.issues, reply }, 422)
    return c.json({ ok: true, file: parsed.file, reply })
  })

  /**
   * 用 LLM API 補充用法與例句：組出和 Prompt Bridge 相同的 Prompt、呼叫模型、解析回答。
   * 只回傳解析好的補充，不寫入；前端預覽後再送 /api/import。
   */
  app.post('/api/ai/enrich', async (c) => {
    if (!options.ai) return c.json({ error: '還沒有設定 LLM API（.env.local 的 NOEMA_AI_BASE_URL、NOEMA_AI_MODEL）' }, 409)
    const body = aiEnrichBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const graph = new ContentGraph(await vault.loadContent())
    const missing = body.data.senseIds.filter((id) => !graph.sense(id))
    if (missing.length) return c.json({ error: `找不到詞義 ${missing.join('、')}` }, 400)
    let reply: string
    try {
      reply = await chatComplete(options.ai, buildEnrichPrompt(graph, body.data), options.fetch)
    } catch (err) {
      if (err instanceof AiError) return c.json({ error: err.message }, 502)
      throw err
    }
    const parsed = parseEnrichReply(reply, new Set(body.data.senseIds))
    if (!parsed.ok) return c.json({ error: 'AI 回答的格式驗證失敗', issues: parsed.issues, reply }, 422)
    return c.json({ ok: true, items: parsed.items, reply })
  })

  app.get('/api/vault', async (c) => {
    const [content, progress, practiceSessions] = await Promise.all([
      vault.loadContent(),
      vault.loadProgress(),
      vault.loadPracticeSessions(),
    ])
    return c.json({ vaultPath: vault.root, content, progress, practiceSessions })
  })

  app.get('/api/export', async (c) => {
    const content = filterContent(await vault.loadContent(), {
      tag: c.req.query('tag') || undefined,
      lang: c.req.query('lang') || undefined,
    })
    return c.json(toExchangeFile(content))
  })

  app.get('/api/export/progress', async (c) => {
    const [progress, practiceSessions] = await Promise.all([vault.loadProgress(), vault.loadPracticeSessions()])
    return c.json(toProgressFile(progress, undefined, practiceSessions))
  })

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
      if (parsed.value.practiceSessions.length) {
        const mergedSessions = new Map((await vault.loadPracticeSessions()).map((ps) => [ps.id, ps]))
        for (const ps of parsed.value.practiceSessions) {
          const current = mergedSessions.get(ps.id)
          if (!current || ps.createdAt > current.createdAt) {
            mergedSessions.set(ps.id, ps)
            updated++
          }
        }
        await vault.savePracticeSessions([...mergedSessions.values()])
      }
      return c.json({ ok: true, updated })
    })
  })

  /**
   * 刪除一條詞義之間的關係。關係是對稱的，所以兩個方向都算同一筆，兩邊一起消失。
   * 新增關係走 /api/import；刪除沒有對應的匯入語意，才另開這個入口，寫入前一樣做參照檢查。
   */
  app.post('/api/relations/delete', async (c) => {
    const body = senseRelationSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const target = normalizeRelation(body.data)
    return vault.exclusive(async () => {
      const content = await vault.loadContent()
      const relations = content.relations.filter((r) => {
        const n = normalizeRelation(r)
        return !(n.from === target.from && n.to === target.to && n.type === target.type)
      })
      if (relations.length === content.relations.length) return c.json({ error: '找不到這條關係' }, 404)
      const next = { ...content, relations }
      const refIssues = checkReferences(next)
      if (refIssues.length) return c.json({ error: '參照檢查失敗', issues: refIssues }, 400)
      await vault.saveContent(next)
      return c.json({ ok: true })
    })
  })

  /**
   * 刪除一個詞（連同詞義、關係、複習進度與其他內容對它的 senseIds 參照）。
   * dryRun 只回傳影響，給確認畫面用；刪除沒有對應的匯入語意，才另開這個入口，寫入前一樣做參照檢查。
   */
  app.post('/api/lexemes/delete', async (c) => {
    const body = lexemeDeleteBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    return vault.exclusive(async () => {
      const [content, progress, sessions] = await Promise.all([vault.loadContent(), vault.loadProgress(), vault.loadPracticeSessions()])
      const result = deleteLexeme(content, progress, sessions, body.data.lexemeId)
      if (!result) return c.json({ error: `找不到詞 ${body.data.lexemeId}` }, 404)
      if (body.data.dryRun) return c.json({ ok: true, dryRun: true, impact: result.impact })
      const refIssues = checkReferences(result.content)
      if (refIssues.length) return c.json({ error: '參照檢查失敗', issues: refIssues }, 400)
      await vault.saveContent(result.content)
      await vault.saveProgress(result.progress)
      await vault.savePracticeSessions(result.practiceSessions)
      return c.json({ ok: true, dryRun: false, impact: result.impact })
    })
  })

  /** 記錄一次實戰練習（閱讀測驗題組、對話、翻譯）；不進 SM-2 排程。 */
  app.post('/api/practice-sessions', async (c) => {
    const rawBody = practiceSessionCreateSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!rawBody.success) return c.json({ error: '請求格式錯誤' }, 400)
    const now = new Date().toISOString()
    const full = practiceSessionSchema.safeParse({
      ...rawBody.data,
      id: rawBody.data.id ?? `prac.${Date.now()}.${globalThis.crypto.randomUUID().slice(0, 8)}`,
      createdAt: rawBody.data.createdAt ?? now,
    })
    if (!full.success) return c.json({ error: '練習紀錄格式錯誤' }, 400)

    return vault.exclusive(async () => {
      const existing = await vault.loadPracticeSessions()
      await vault.savePracticeSessions([full.data, ...existing.filter((s) => s.id !== full.data.id)])
      return c.json(full.data, 201)
    })
  })

  app.delete('/api/practice-sessions/:id', async (c) => {
    const id = c.req.param('id')
    return vault.exclusive(async () => {
      const existing = await vault.loadPracticeSessions()
      const next = existing.filter((s) => s.id !== id)
      if (next.length === existing.length) return c.json({ error: `找不到練習紀錄 ${id}` }, 404)
      await vault.savePracticeSessions(next)
      return c.json({ ok: true })
    })
  })

  /** 用 LLM API 審核對話／翻譯／閱讀理解作答；不寫入，由使用者決定是否儲存。 */
  app.post('/api/ai/practice-review', async (c) => {
    if (!options.ai) return c.json({ error: '還沒有設定 LLM API（.env.local 的 NOEMA_AI_BASE_URL、NOEMA_AI_MODEL）' }, 409)
    const body = aiPracticeReviewBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    try {
      const feedback = await chatComplete(options.ai, buildPracticeReviewPrompt(body.data), options.fetch)
      return c.json({ ok: true, feedback })
    } catch (err) {
      if (err instanceof AiError) return c.json({ error: err.message }, 502)
      throw err
    }
  })

  app.post('/api/review', async (c) => {
    const body = reviewBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: '請求格式錯誤' }, 400)
    const { itemType, itemId, rating } = body.data
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId))) return c.json({ error: `找不到 ${itemType} ${itemId}` }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId }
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
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId))) return c.json({ error: `找不到 ${itemType} ${itemId}` }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId }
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
