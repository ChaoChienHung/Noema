/**
 * 本機 API。前端只透過這些路由讀寫 Vault，不直接碰檔案。
 */
import { adoptPlaceholder, unregisteredIds } from '../shared/placeholders.ts'
import { createHash } from 'node:crypto'
import { linkNewlyAdded } from '../shared/testedWords.ts'
import { Hono, type Context } from 'hono'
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
import { MAX_MASTERY_LEVEL, REVIEW_ANCHORS, reviewIfDue, setArchived, setMasteryLevel, toDateString } from '../shared/srs.ts'
import { ContentGraph } from '../shared/graph.ts'
import { applyBatch } from '../shared/offlineSync.ts'
import { PRACTICE_MODES, REVIEW_ITEM_TYPES, normalizeRelation, noteCreateSchema, noteUpdateSchema, practiceSessionSchema, senseRelationSchema, SYNC_VERSION, syncRequestSchema, type ContentData } from '../shared/model.ts'
import { PRACTICE_SKILLS, VERDICTS, applyPracticeChanges, setSpeakingLevel } from '../shared/practiceFeedback.ts'
import { deleteSense, deleteSenses } from '../shared/deleteSense.ts'
import { deleteQuestions } from '../shared/deleteQuestion.ts'
import { mergeLexemes } from '../shared/mergeLexemes.ts'
import { mergeSenses } from '../shared/mergeSenses.ts'
import { validateVaultFile } from '../shared/vaultFiles.ts'
import { applyFinding } from '../shared/applyFinding.ts'
import { differsFromPack, packBuilder, packSummary } from '../shared/packLibrary.ts'
import { contentLibrary } from './contentLibrary.ts'
import type { AiConfig, FetchLike } from './ai.ts'
import { registerAiRoutes } from './aiRoutes.ts'
import { knownLang, messagesOf as t } from './messages.ts'
import { loadUserGuide } from './userGuide.ts'
import { allowedHostsFromEnv, localGuard } from './localGuard.ts'
import { reviewTargets } from '../shared/questionLinks.ts'
import { adoptQuestionProgress, answerQuestion } from '../shared/senseReview.ts'

const importBodySchema = z.object({
  file: z.unknown(),
  resolutions: z.record(z.string(), z.enum(['existing', 'incoming'])).default({}),
  defaultResolution: z.enum(['existing', 'incoming']).default('existing'),
  dryRun: z.boolean().default(false),
})

const reviewBodySchema = z.object({
  guard: z.object({ at: z.iso.datetime(), previous: z.string().nullable() }).optional(),
  itemType: z.enum(REVIEW_ITEM_TYPES),
  itemId: z.string(),
  /** 1 忘了、2 困難、3 記得、4 簡單 */
  grade: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  /** 下次複習的基準日（使用者設定，存在瀏覽器） */
  anchor: z.enum(REVIEW_ANCHORS).default('scheduled'),
})

const itemRefSchema = z.object({ itemType: z.enum(REVIEW_ITEM_TYPES), itemId: z.string() })
const archivedBodySchema = itemRefSchema.extend({ archived: z.boolean() })
const masteryBodySchema = itemRefSchema.extend({ level: z.number().int().min(0).max(MAX_MASTERY_LEVEL) })
const speakingBodySchema = z.object({ senseId: z.string(), level: z.number().int().min(0).max(MAX_MASTERY_LEVEL) })
const practiceApplyBodySchema = z.object({
  changes: z.array(z.object({ senseId: z.string().min(1), skill: z.enum(PRACTICE_SKILLS), verdict: z.enum(VERDICTS) })).min(1).max(200),
})

const itemsBodySchema = z.object({ items: z.array(itemRefSchema).min(1).max(5000) })

const quarantineFixBodySchema = z.object({ path: z.string().min(1), text: z.string(), dryRun: z.boolean().default(false) })
const reviewResolveBodySchema = z.object({ lexemeId: z.string().min(1), index: z.number().int().min(0), apply: z.boolean() })
const quarantineDiscardBodySchema = z.object({ path: z.string().min(1) })

const senseDeleteBodySchema = z.object({ senseId: z.string().min(1), dryRun: z.boolean().default(false) })
const sensesDeleteBodySchema = z.object({ senseIds: z.array(z.string().min(1)).min(1), dryRun: z.boolean().default(false) })
const questionsDeleteBodySchema = z.object({ questionIds: z.array(z.string().min(1)).min(1).max(5000), dryRun: z.boolean().default(false) })
const lexemeMergeBodySchema = z.object({ sourceId: z.string().min(1), targetId: z.string().min(1), dryRun: z.boolean().default(false) })
const senseMergeBodySchema = z.object({ sourceId: z.string().min(1), targetId: z.string().min(1), dryRun: z.boolean().default(false) })
const placeholderAdoptBodySchema = z.object({
  placeholderSenseId: z.string().min(1),
  senseId: z.string().min(1),
  /** 只接這一條關係；省略時全部接過去 */
  relation: senseRelationSchema.optional(),
})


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

type ItemType = z.infer<typeof reviewBodySchema>['itemType']

async function itemExists(vault: Vault, itemType: ItemType, itemId: string) {
  const content = await vault.loadContent()
  if (itemType === 'sense') return content.senses.some((x) => x.id === itemId)
  if (itemType === 'symbol') return content.symbols.some((x) => x.id === itemId)
  if (itemType === 'grammar') return content.grammar.some((x) => x.id === itemId)
  return content.questions.some((x) => x.id === itemId)
}

export interface AppOptions {
  /** Mode B / C 的設定；沒有時 AI 相關功能鎖住 */
  ai?: AiConfig
  /** 測試用：取代全域 fetch */
  fetch?: FetchLike
  /** 除了 localhost 與 IP 之外允許的 Host（預設讀 NOEMA_ALLOWED_HOSTS），見 localGuard.ts */
  allowedHosts?: readonly string[]
  /** 內建擴充包的資料夾（字庫與名單） */
  contentDir?: string
}

export function createApp(vault: Vault, options: AppOptions = {}) {
  /** 提前答對只寫紀錄、進度不變，看不出重送；記住每題最後一次的作答時間來擋 */
  const loggedEarly = new Map<string, string>()
  const app = new Hono()
  app.use('/api/*', localGuard(options.allowedHosts ?? allowedHostsFromEnv()))

  app.onError((err, c) => {
    if (err instanceof VaultError) return c.json({ error: err.message, issues: err.issues }, 500)
    console.error(err)
    return c.json({ error: err.message }, 500)
  })

  app.get('/api/health', (c) => c.json({ ok: true }))

  /** 內建擴充包（shared/packLibrary.ts）：每次對照目前的 Vault，卡庫已有的字直接用使用者的卡 */
  const library = contentLibrary(options.contentDir ?? 'content')
  const packView = async (c: Context) => {
    const [source, content] = [await library(), await vault.loadContent()]
    return { ...source, vault: content, view: packBuilder(source, content, c.req.header('x-noema-lang') ?? 'zh-Hant') }
  }
  /** 刪除預覽用；字庫讀不進來時照樣能刪，只是沒有這個提醒 */
  const packChanged = async (content: ContentData, senseIds: readonly string[]) => {
    try {
      return differsFromPack(await library(), content, senseIds)
    } catch (err) {
      console.error(err)
      return 0
    }
  }
  app.get('/api/packs', async (c) => {
    const { packs, vault: own, view } = await packView(c)
    return c.json(packs.map((p) => packSummary(p, view(p), own)))
  })
  /** 一包的內容；?only=<字庫的詞義 id> 只取那一張，而且不對應到使用者的卡（「仍要加入」） */
  app.get('/api/packs/:id', async (c) => {
    const { packs, view } = await packView(c)
    const pack = packs.find((p) => p.id === c.req.param('id'))
    const only = c.req.query('only')
    if (!pack || (only && !pack.senses.includes(only))) return c.json({ error: t(c).noPack }, 404)
    return c.json(only ? view({ ...pack, senses: [only] }, new Set([only])) : view(pack))
  })

  const loadSnapshot = async () => {
    const [content, quarantine, reviews, progress, practiceSessions, answers] = await Promise.all([
      vault.loadContent(),
      vault.loadQuarantine(),
      vault.loadReviews(),
      vault.loadProgress(),
      vault.loadPracticeSessions(),
      vault.loadAnswerSummaries(),
    ])
    return { vaultPath: vault.root, content, quarantine, reviews, progress, practiceSessions, answers }
  }
  app.get('/api/vault', async (c) => c.json(await loadSnapshot()))

  /** 離線裝置先用這個確認連得到電腦、協定相同 */
  app.get('/api/sync', (c) => c.json({ version: SYNC_VERSION }))
  /**
   * 離線同步（docs/specs/offline-sync-spec.md）：套用裝置的一批紀錄，再回傳最新的快照。
   * 收過的批次不再套用，只回傳當時的 id 對照與現在的快照。
   */
  app.post('/api/sync', async (c) => {
    const raw: unknown = await c.req.json().catch(() => undefined)
    // 先看版本：別的版本送來的格式可能本來就不同，要回「請更新」而不是「格式錯誤」
    if (raw && typeof raw === 'object' && 'version' in raw && raw.version !== SYNC_VERSION) return c.json({ error: t(c).syncVersion }, 409)
    const body = syncRequestSchema.safeParse(raw)
    if (!body.success) return c.json({ error: t(c).badRequest, issues: body.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, 400)
    const { batch, contentHash } = body.data
    return vault.exclusive(async () => {
      let remap = batch && (await vault.loadSyncBatch(batch.id))
      if (batch && !remap) {
        const [content, progress, log] = await Promise.all([vault.loadContent(), vault.loadProgress(), vault.loadReviewLog()])
        const result = applyBatch({ content, progress, log }, batch)
        if (!result.ok) return c.json({ error: t(c).refCheck, issues: result.issues }, 400)
        await vault.saveSyncBatch(batch.id, result)
        remap = result.remap
      }
      const { content, ...rest } = await loadSnapshot()
      const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex')
      return c.json({ ...rest, log: await vault.loadReviewLog(), remap, contentHash: hash, ...(hash === contentHash ? {} : { content }) })
    })
  })

  app.get('/api/review-log', async (c) => c.json(await vault.loadReviewLog()))

  /**
   * 修正「待修正」區的一個檔：驗證這個檔 → 合併進內容 → 參照檢查 → 寫入（只有這個檔解除保護）。
   * 和匯入走同一套合併與參照檢查；任何一步失敗都不寫入。dryRun 只驗證。
   */
  app.post('/api/quarantine/fix', async (c) => {
    const body = quarantineFixBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const { path: rel, text, dryRun } = body.data
    return vault.exclusive(async () => {
      const existing = await vault.loadContent()
      if (!vault.isQuarantined(rel)) return c.json({ error: t(c).notQuarantined(rel) }, 404)
      const file = validateVaultFile(rel, text)
      if (!file.ok) return c.json({ error: t(c).stillBroken, issues: file.issues }, 400)
      const { result, report } = mergeContent(existing, file.content, {}, 'existing')
      const conflicts = report.conflicts.map((x) => ({ path: rel, message: t(c).duplicateOf(x.kind, x.key) }))
      if (conflicts.length) return c.json({ error: t(c).duplicates, issues: conflicts }, 400)
      const refIssues = checkReferences(result).map((i) => ({ ...i, path: `${rel}（${i.path}）` }))
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      if (!dryRun) await vault.saveContent(result, { release: [rel] })
      return c.json({ ok: true, dryRun })
    })
  })

  /**
   * 處理 agent 檢查回報的一筆建議：apply 時套用（參照檢查後寫入內容），否則忽略；兩者都把這筆從回報拿掉，
   * 沒有剩下的就刪掉回報檔。套用失敗（卡已經改過）時不動回報，回報原因。
   */
  app.post('/api/reviews/resolve', async (c) => {
    const body = reviewResolveBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const { lexemeId, index, apply } = body.data
    return vault.exclusive(async () => {
      const [content, reviews] = await Promise.all([vault.loadContent(), vault.loadReviews()])
      const report = reviews.find((r) => r.lexemeId === lexemeId)
      const finding = report?.findings[index]
      if (!report || !finding) return c.json({ error: t(c).noFinding }, 404)
      if (apply) {
        const applied = applyFinding(content, finding)
        if (!applied.ok) return c.json({ error: applied.message }, 409)
        const refIssues = checkReferences(applied.content)
        if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
        await vault.saveContent(applied.content)
      }
      await vault.saveReviewReport(lexemeId, { ...report, findings: report.findings.filter((_, i) => i !== index) })
      return c.json({ ok: true })
    })
  })

  /** 放棄「待修正」區的一個檔：刪除（Vault 在 git 裡時可以還原）。 */
  app.post('/api/quarantine/discard', async (c) => {
    const body = quarantineDiscardBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      await vault.loadContent()
      if (!vault.isQuarantined(body.data.path)) return c.json({ error: t(c).notQuarantined(body.data.path) }, 404)
      await vault.discardQuarantined(body.data.path)
      return c.json({ ok: true })
    })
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
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const parsed = parseExchangeFile(body.data.file)
    if (!parsed.ok) return c.json({ error: t(c).invalidFile, issues: parsed.issues }, 400)

    return vault.exclusive(async () => {
      const existing = await vault.loadContent()
      const { result, report } = mergeContent(
        existing,
        parsed.value,
        body.data.resolutions as Record<string, Resolution>,
        body.data.defaultResolution,
      )
      // 考過但當時不在卡庫的字，這次加進來了：把既有題目連到它
      if (existing.questions.some((q) => q.testedWords?.length)) {
        const known = new Set(existing.questions.map((q) => q.id))
        const linked = linkNewlyAdded(new ContentGraph(existing), new ContentGraph(result), result.questions.filter((q) => known.has(q.id)))
        const byId = new Map(linked.map((q) => [q.id, q]))
        result.questions = result.questions.map((q) => byId.get(q.id) ?? q)
      }
      const refIssues = checkReferences(result)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues, report }, 400)
      if (!body.data.dryRun) await vault.saveContent(result)
      return c.json({ ok: true, dryRun: body.data.dryRun, report })
    })
  })

  /** 匯入進度：同一個項目以較新的 lastReviewedAt 為準。 */
  app.post('/api/import/progress', async (c) => {
    const parsed = parseProgressFile(await c.req.json().catch(() => undefined))
    if (!parsed.ok) return c.json({ error: t(c).invalidFile, issues: parsed.issues }, 400)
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
      // 舊的進度檔可能只有題目有進度，連到的意思沒有
      const states = [...merged.values()]
      await vault.saveProgress([...states, ...adoptQuestionProgress((await vault.loadContent()).questions, states)])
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
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const target = normalizeRelation(body.data)
    return vault.exclusive(async () => {
      const content = await vault.loadContent()
      const relations = content.relations.filter((r) => {
        const n = normalizeRelation(r)
        return !(n.from === target.from && n.to === target.to && n.type === target.type)
      })
      if (relations.length === content.relations.length) return c.json({ error: t(c).noRelation }, 404)
      const next = { ...content, relations }
      const refIssues = checkReferences(next)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(next)
      return c.json({ ok: true })
    })
  })

  /**
   * 刪除一個意思（連同複習進度與其他內容對它的 senseIds 參照；是詞的最後一個意思時詞也刪、關係改接到未註冊的詞，見 shared/deleteSense.ts）。
   * dryRun 只回傳影響，給確認畫面用；刪除沒有對應的匯入語意，才另開這個入口，寫入前一樣做參照檢查。
   */
  app.post('/api/senses/delete', async (c) => {
    const body = senseDeleteBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const [content, progress, sessions] = await Promise.all([vault.loadContent(), vault.loadProgress(), vault.loadPracticeSessions()])
      const result = deleteSense(content, progress, sessions, body.data.senseId)
      if (!result) return c.json({ error: t(c).noSenses(body.data.senseId) }, 404)
      if (body.data.dryRun) return c.json({ ok: true, dryRun: true, impact: { ...result.impact, packChanged: await packChanged(content, [body.data.senseId]) } })
      const refIssues = checkReferences(result.content)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(result.content)
      await vault.saveProgress(result.progress)
      await vault.savePracticeSessions(result.practiceSessions)
      return c.json({ ok: true, dryRun: false, impact: result.impact })
    })
  })

  /** 刪除題目（連同複習進度，見 shared/deleteQuestion.ts）；dryRun 只回傳影響。有一個找不到就整批不刪。 */
  app.post('/api/questions/delete', async (c) => {
    const body = questionsDeleteBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const [content, progress] = await Promise.all([vault.loadContent(), vault.loadProgress()])
      const result = deleteQuestions(content, progress, body.data.questionIds)
      if (!result) return c.json({ error: t(c).noItem('question', body.data.questionIds.join(', ')) }, 404)
      if (body.data.dryRun) return c.json({ ok: true, dryRun: true, impact: result.impact })
      const refIssues = checkReferences(result.content)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(result.content)
      await vault.saveProgress(result.progress)
      return c.json({ ok: true, dryRun: false, impact: result.impact })
    })
  })

  /** 一次刪好幾個意思（卡庫批次刪除）：規則和單張一樣，整批一次寫入；有一個找不到就整批不刪。 */
  app.post('/api/senses/delete-many', async (c) => {
    const body = sensesDeleteBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const [content, progress, sessions] = await Promise.all([vault.loadContent(), vault.loadProgress(), vault.loadPracticeSessions()])
      const result = deleteSenses(content, progress, sessions, body.data.senseIds)
      if (!result) return c.json({ error: t(c).noSenses(body.data.senseIds.join(', ')) }, 404)
      if (body.data.dryRun) return c.json({ ok: true, dryRun: true, impact: { ...result.impact, packChanged: await packChanged(content, body.data.senseIds) } })
      const refIssues = checkReferences(result.content)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(result.content)
      await vault.saveProgress(result.progress)
      await vault.savePracticeSessions(result.practiceSessions)
      return c.json({ ok: true, dryRun: false, impact: result.impact })
    })
  })

  /**
   * 合併兩個詞：來源詞的意思搬到目標詞底下（ID 不變，進度、關係、題目連結都跟著），來源詞刪除。
   * dryRun 只回傳影響，給預覽用；寫入前一樣做參照檢查，失敗就不寫入。
   */
  app.post('/api/lexemes/merge', async (c) => {
    const body = lexemeMergeBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const [content, progress, reviews] = await Promise.all([vault.loadContent(), vault.loadProgress(), vault.loadReviews()])
      const result = mergeLexemes(content, progress, reviews, body.data.sourceId, body.data.targetId)
      if (typeof result === 'string') return c.json({ error: t(c)[({ missing: 'mergeMissing', same: 'mergeSame', lang: 'mergeLang' } as const)[result]] }, result === 'missing' ? 404 : 400)
      if (body.data.dryRun) return c.json({ ok: true, dryRun: true, impact: result.impact })
      const refIssues = checkReferences(result.content)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(result.content)
      await vault.saveReviewReport(body.data.targetId, result.targetReport)
      await vault.saveReviewReport(body.data.sourceId, undefined)
      return c.json({ ok: true, dryRun: false, impact: result.impact })
    })
  })

  /**
   * 合併同一個詞的兩個意思：拿掉的意思併進留下的意思（shared/mergeSenses.ts）。
   * dryRun 只回傳影響，給確認畫面用；寫入前一樣做參照檢查，失敗就不寫入。
   */
  app.post('/api/senses/merge', async (c) => {
    const body = senseMergeBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const [content, progress, sessions, reviews] = await Promise.all([
        vault.loadContent(),
        vault.loadProgress(),
        vault.loadPracticeSessions(),
        vault.loadReviews(),
      ])
      const result = mergeSenses(content, progress, sessions, reviews, body.data.sourceId, body.data.targetId)
      if (typeof result === 'string') {
        const key = ({ missing: 'mergeSenseMissing', same: 'mergeSenseSame', lexeme: 'mergeSenseLexeme' } as const)[result]
        return c.json({ error: t(c)[key] }, result === 'missing' ? 404 : 400)
      }
      if (body.data.dryRun) return c.json({ ok: true, dryRun: true, impact: result.impact })
      const refIssues = checkReferences(result.content)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(result.content)
      await vault.saveProgress(result.progress)
      await vault.savePracticeSessions(result.practiceSessions)
      if (result.report !== undefined) await vault.saveReviewReport(result.impact.lexemeId, result.report ?? undefined)
      return c.json({ ok: true, dryRun: false, impact: result.impact })
    })
  })

  /**
   * 註冊時選意思：新增的詞有好幾個意思時，使用者選要把連到同拼法未註冊詞的關係接到哪個意思（shared/placeholders.ts），有給 relation 時只接那一條。
   * 只有一個意思時存檔就自動接上，不用呼叫這個。
   */
  app.post('/api/placeholders/adopt', async (c) => {
    const body = placeholderAdoptBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const content = await vault.loadContent()
      const placeholder = content.senses.find((s) => s.id === body.data.placeholderSenseId)
      const target = content.senses.find((s) => s.id === body.data.senseId)
      const unregistered = unregisteredIds(content)
      if (!placeholder || !target || !unregistered.has(placeholder.lexemeId) || unregistered.has(target.lexemeId)) {
        return c.json({ error: t(c).noSenses([body.data.placeholderSenseId, body.data.senseId].join(', ')) }, 404)
      }
      const { relation } = body.data
      const asked = relation && content.relations.find((r) => r.from === relation.from && r.type === relation.type && r.to === relation.to)
      if (relation && (!asked || (asked.from !== placeholder.id && asked.to !== placeholder.id))) {
        return c.json({ error: t(c).noSenses([relation.from, relation.to].join(', ')) }, 404)
      }
      const next = adoptPlaceholder(content, placeholder.id, target.id, asked)
      const refIssues = checkReferences(next)
      if (refIssues.length) return c.json({ error: t(c).refCheck, issues: refIssues }, 400)
      await vault.saveContent(next)
      return c.json({ ok: true })
    })
  })

  /** 記錄一次實戰練習（閱讀測驗題組、對話、翻譯）；不進複習排程。 */
  app.post('/api/practice-sessions', async (c) => {
    const rawBody = practiceSessionCreateSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!rawBody.success) return c.json({ error: t(c).badRequest }, 400)
    const now = new Date().toISOString()
    const full = practiceSessionSchema.safeParse({
      ...rawBody.data,
      id: rawBody.data.id ?? `prac.${Date.now()}.${globalThis.crypto.randomUUID().slice(0, 8)}`,
      createdAt: rawBody.data.createdAt ?? now,
    })
    if (!full.success) return c.json({ error: t(c).badPractice }, 400)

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
      if (next.length === existing.length) return c.json({ error: t(c).noPractice(id) }, 404)
      await vault.savePracticeSessions(next)
      return c.json({ ok: true })
    })
  })

  /** 評分一次。連到意思的題目只更新意思（同一次寫入），改到的放在 linked；還沒到期又答對的不更新。 */
  app.post('/api/review', async (c) => {
    const body = reviewBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const { itemType, itemId, grade, anchor } = body.data
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId))) return c.json({ error: t(c).noItem(itemType, itemId) }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId }
      const key = reviewKey(item)
      const previous = progress.find((s) => reviewKey(s) === key)
      const { guard } = body.data
      const question = itemType === 'question' ? (await vault.loadContent()).questions.find((q) => q.id === itemId) : undefined
      // 同一筆已寫入但回應遺失時，重送只回傳已存結果。
      if (guard && previous?.lastReviewedAt === guard.at) {
        const linked = progress.filter((s) => s.lastReviewedAt === guard.at && !!question && reviewTargets(question).some((r) => reviewKey(r) === reviewKey(s)))
        return c.json({ ...previous, ...(linked.length ? { linked } : {}) })
      }
      if (guard && (previous?.lastReviewedAt ?? null) !== guard.previous) {
        return c.json({ error: t(c).staleReview }, 409)
      }
      const now = guard ? new Date(guard.at) : new Date()
      const history = await vault.loadReviewLog()
      const { next, linked } = question
        ? answerQuestion(question, item, grade, progress, now, anchor)
        : { next: reviewIfDue(previous, item, grade, now, anchor), linked: [] }
      const changed = [...(next ? [next] : []), ...linked]
      const changedKeys = new Set(changed.map(reviewKey))
      if (changed.length) await vault.saveProgress([...progress.filter((s) => !changedKeys.has(reviewKey(s))), ...changed])
      const result = { ...(next ?? previous!), ...(linked.length ? { linked } : {}) }
      // 還沒到期就答對：進度不變。題目仍留下作答紀錄（統計的答錯率才不會偏高），字卡與字母不記
      if (!next) {
        if (itemType !== 'question' || (guard && loggedEarly.get(itemId) === guard.at)) return c.json(result)
        if (guard) loggedEarly.set(itemId, guard.at)
      }
      try {
        await vault.appendReviewLog({ date: toDateString(now), itemType, itemId, grade, firstReview: !previous?.lastReviewedAt && !history.some((entry) => entry.itemType === itemType && entry.itemId === itemId) })
      } catch (err) {
        await vault.saveProgress(progress)
        throw err
      }
      return c.json(result)
    })
  })

  /** 封存（排程保留）或取消封存（接著原本的進度）。回傳新的進度。 */
  app.post('/api/progress/archived', async (c) => {
    const body = archivedBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const { itemType, itemId, archived } = body.data
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId))) return c.json({ error: t(c).noItem(itemType, itemId) }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId }
      const key = reviewKey(item)
      const next = setArchived(progress.find((s) => reviewKey(s) === key), item, archived)
      await vault.saveProgress([...progress.filter((s) => reviewKey(s) !== key), next])
      return c.json(next)
    })
  })

  /** 手動設定熟練度（0–6）：設定該階預設的穩定度與下次到期日，並解除封存。回傳新的進度。 */
  app.post('/api/progress/mastery', async (c) => {
    const body = masteryBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const { itemType, itemId, level } = body.data
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, itemType, itemId))) return c.json({ error: t(c).noItem(itemType, itemId) }, 404)
      const progress = await vault.loadProgress()
      const item = { itemType, itemId }
      const key = reviewKey(item)
      const next = setMasteryLevel(progress.find((s) => reviewKey(s) === key), item, level)
      await vault.saveProgress([...progress.filter((s) => reviewKey(s) !== key), next])
      return c.json(next)
    })
  })

  /** 手動設定說的熟練度（0–6，只有單字卡）：讀的熟練度與排程不動。回傳新的進度。 */
  app.post('/api/progress/speaking', async (c) => {
    const body = speakingBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    const { senseId, level } = body.data
    return vault.exclusive(async () => {
      if (!(await itemExists(vault, 'sense', senseId))) return c.json({ error: t(c).noItem('sense', senseId) }, 404)
      const progress = await vault.loadProgress()
      const key = reviewKey({ itemType: 'sense', itemId: senseId })
      const next = setSpeakingLevel(progress.find((s) => reviewKey(s) === key), senseId, level)
      await vault.saveProgress([...progress.filter((s) => reviewKey(s) !== key), next])
      return c.json(next)
    })
  })

  /** 實戰練習的回饋：讀＝一次複習評分、說＝說的熟練度；封存或還沒開始的卡維持封存（shared/practiceFeedback.ts）。 */
  app.post('/api/practice/apply', async (c) => {
    const body = practiceApplyBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      for (const change of body.data.changes)
        if (!(await itemExists(vault, 'sense', change.senseId))) return c.json({ error: t(c).noItem('sense', change.senseId) }, 404)
      const progress = await vault.loadProgress()
      const changed = applyPracticeChanges(progress, body.data.changes)
      if (changed.length) {
        const keys = new Set(changed.map(reviewKey))
        await vault.saveProgress([...progress.filter((s) => !keys.has(reviewKey(s))), ...changed])
      }
      return c.json({ updated: changed.length })
    })
  })

  /** 把封存的卡一次加入複習：沒有進度的今天開始，手動封存的接著原本的進度。複習中的不動。 */
  app.post('/api/progress/start', async (c) => {
    const body = itemsBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      for (const item of body.data.items)
        if (!(await itemExists(vault, item.itemType, item.itemId))) return c.json({ error: t(c).noItem(item.itemType, item.itemId) }, 404)
      const byKey = new Map((await vault.loadProgress()).map((s) => [reviewKey(s), s]))
      let started = 0
      for (const item of body.data.items) {
        const key = reviewKey(item)
        const prev = byKey.get(key)
        if (prev && !prev.archived) continue
        byKey.set(key, setArchived(prev, item, false))
        started++
      }
      if (started) await vault.saveProgress([...byKey.values()])
      return c.json({ started })
    })
  })

  /** 卡庫多選：一次封存（只動複習中的卡，排程保留）。一次寫一次進度檔。 */
  app.post('/api/progress/archive', async (c) => {
    const body = itemsBodySchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      for (const item of body.data.items)
        if (!(await itemExists(vault, item.itemType, item.itemId))) return c.json({ error: t(c).noItem(item.itemType, item.itemId) }, 404)
      const byKey = new Map((await vault.loadProgress()).map((s) => [reviewKey(s), s]))
      let changed = 0
      for (const item of body.data.items) {
        const key = reviewKey(item)
        const prev = byKey.get(key)
        if (!prev || prev.archived) continue
        byKey.set(key, setArchived(prev, item, true))
        changed++
      }
      if (changed) await vault.saveProgress([...byKey.values()])
      return c.json({ changed })
    })
  })

  /** 分頁查詢詞庫（SQLite FTS5 + 索引分頁）。 */
  app.get('/api/library', async (c) => {
    const q = c.req.query('q') ?? undefined
    const langs = c.req.query('langs')?.split(',').filter(Boolean)
    const page = Number(c.req.query('page') ?? 1) || 1
    const pageSize = Number(c.req.query('pageSize') ?? 20) || 20
    const sort = c.req.query('sort') === 'alpha' ? 'alpha' : 'recent'
    return c.json(await vault.queryLexemes({ q, langs: langs?.length ? langs : undefined, page, pageSize, sort }))
  })

  /** 分頁查詢題庫（SQLite FTS5 + 索引分頁）。 */
  app.get('/api/questions', async (c) => {
    const q = c.req.query('q') ?? undefined
    const langs = c.req.query('langs')?.split(',').filter(Boolean)
    const types = c.req.query('types')?.split(',').filter(Boolean)
    const page = Number(c.req.query('page') ?? 1) || 1
    const pageSize = Number(c.req.query('pageSize') ?? 20) || 20
    return c.json(
      await vault.queryQuestions({
        q,
        langs: langs?.length ? langs : undefined,
        types: types?.length ? types : undefined,
        page,
        pageSize,
      }),
    )
  })

  /** 個人筆記 CRUD（存於 SQLite notes 表，不進內容匯出檔）。 */
  app.get('/api/notes', async (c) => {
    return c.json(await vault.loadNotes())
  })

  app.post('/api/notes', async (c) => {
    const body = noteCreateSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const note = await vault.createNote(body.data)
      return c.json(note, 201)
    })
  })

  app.put('/api/notes/:id', async (c) => {
    const body = noteUpdateSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: t(c).badRequest }, 400)
    return vault.exclusive(async () => {
      const note = await vault.updateNote(c.req.param('id'), body.data)
      if (!note) return c.json({ error: t(c).badRequest }, 404)
      return c.json(note)
    })
  })

  app.delete('/api/notes/:id', async (c) => {
    return vault.exclusive(async () => {
      const deleted = await vault.deleteNote(c.req.param('id'))
      if (!deleted) return c.json({ error: t(c).badRequest }, 404)
      return c.json({ ok: true })
    })
  })

  /** 讀取使用手冊（docs/guide/user-guide.md），供介面內說明視窗與 Help AI 助手共用。 */
  app.get('/api/help/doc', async (c) => {
    try {
      return c.json(await loadUserGuide(c.req.header('x-noema-lang')))
    } catch (err) {
      return c.json({ error: (err as Error).message }, 500)
    }
  })

  registerAiRoutes(app, vault, options)
  return app
}
