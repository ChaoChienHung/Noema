/**
 * Mode B／C（雲端 API、本機 LLM）的路由，規格見 docs/specs/ai-provider-spec.md。
 * 每條都走同一段流程（`ai`）：檢查設定與請求 → 組 Prompt → 問模型 → 檢查回答。
 * 各功能只提供不一樣的部分；Prompt 與檢查都在 shared/，和複製 Prompt 共用。全部不寫入 Vault。
 */
import type { Context, Hono } from 'hono'
import { z } from 'zod'
import { buildCardPrompt, CARD_BATCH_LIMIT, CARD_TOPIC_LIMIT, parseCardReply } from '../shared/cardBridge.ts'
import { buildEnrichPrompt, ENRICH_BATCH_LIMIT, lockedSenseIds, parseEnrichReply } from '../shared/enrichBridge.ts'
import type { ValidationIssue } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { buildHelpPrompt } from '../shared/helpBridge.ts'
import { PRACTICE_MODES, QUESTION_TYPES } from '../shared/model.ts'
import { buildPracticeReviewPrompt } from '../shared/practiceBridge.ts'
import { buildQuestionPrompt, parseQuestionReply, QUESTION_MATERIAL_LIMIT } from '../shared/questionBridge.ts'
import { buildExplainPrompt, buildSimilarPrompt, explainRequestSchema, parseExplainReply, parseSimilarReply, similarRequestSchema } from '../shared/questionCoach.ts'
import { buildScenePrompt, parseSceneReply, sceneRequestSchema } from '../shared/scenes.ts'
import { buildSenseFillPrompt, parseSenseFillReply, senseFillCurrentSchema } from '../shared/senseFillBridge.ts'
import { buildWordFillPrompt, parseWordFillReply, wordFillRequestSchema } from '../shared/wordFillBridge.ts'
import { AiError, aiTrack, chatComplete, type AiConfig, type FetchLike } from './ai.ts'
import { knownLang, langOf, messagesOf } from './messages.ts'
import { loadUserGuide } from './userGuide.ts'
import type { Vault } from './vault.ts'

const aiQuestionsBodySchema = z
  .object({
    senseIds: z.array(z.string()).default([]),
    types: z.array(z.enum(QUESTION_TYPES)).min(1),
    count: z.number().int().min(1).max(50),
    learnLang: knownLang,
    systemLang: knownLang,
    notes: z.string().optional(),
    material: z.string().max(QUESTION_MATERIAL_LIMIT).optional(),
    multipleAnswers: z.boolean().optional(),
    tags: z.array(z.string().min(1)).default([]),
  })
  .refine((d) => d.senseIds.length > 0 || !!d.notes?.trim() || !!d.material?.trim(), { message: '需要至少選一個詞義，或提供出題素材' })

const aiEnrichBodySchema = z.object({
  senseIds: z.array(z.string()).min(1).max(ENRICH_BATCH_LIMIT),
  learnLang: knownLang,
  systemLang: knownLang,
  notes: z.string().optional(),
  overwrite: z.boolean().optional(),
})

const aiCardsBodySchema = z.object({
  cardLang: knownLang,
  systemLang: knownLang,
  topic: z.string().trim().min(1).max(CARD_TOPIC_LIMIT),
  count: z.number().int().min(1).max(CARD_BATCH_LIMIT),
  notes: z.string().optional(),
})

const aiFillBodySchema = z.object({
  senseId: z.string(),
  systemLang: knownLang,
  current: senseFillCurrentSchema.optional(),
  notes: z.string().max(1000).optional(),
})

const aiFillWordBodySchema = wordFillRequestSchema.extend({ systemLang: knownLang })

const aiPracticeReviewBodySchema = z.object({
  mode: z.enum(PRACTICE_MODES),
  learnLang: knownLang,
  systemLang: knownLang,
  title: z.string().min(1),
  prompt: z.string().optional(),
  input: z.string().min(1),
})

const helpAskBodySchema = z.object({ question: z.string().trim().min(1).max(2000) })

type Checked = { ok: true; data: Record<string, unknown> } | { ok: false; issues: ValidationIssue[] }

/** 一個功能不一樣的部分：問什麼、回答怎麼檢查並整理成回給前端的欄位 */
interface Plan {
  prompt: string
  check: (reply: string) => Checked
  /** 檢查不過時的說明；沒給就是「格式驗證失敗」 */
  failed?: string
}
/** 請求指到不存在的東西時不問模型 */
interface Refusal {
  error: string
  status: 400 | 404
}

/** 解析通過時挑出要回給前端的欄位；解析函式和複製 Prompt 貼回時是同一個 */
function checked<T extends { ok: true } | { ok: false; issues: ValidationIssue[] }>(result: T, pick: (parsed: Extract<T, { ok: true }>) => Record<string, unknown>): Checked {
  return result.ok ? { ok: true, data: pick(result as Extract<T, { ok: true }>) } : { ok: false, issues: (result as Extract<T, { ok: false }>).issues }
}

export function registerAiRoutes(app: Hono, vault: Vault, options: { ai?: AiConfig; fetch?: FetchLike }) {
  const ai = <S extends z.ZodType>(path: string, schema: S, plan: (body: z.output<S>, c: Context) => Promise<Plan | Refusal> | Plan) =>
    app.post(path, async (c) => {
      const t = messagesOf(c)
      if (!options.ai) return c.json({ error: t.noAi }, 409)
      const body = schema.safeParse(await c.req.json().catch(() => undefined))
      if (!body.success) return c.json({ error: t.badRequest }, 400)
      const todo = await plan(body.data, c)
      if ('error' in todo) return c.json({ error: todo.error }, todo.status)
      let reply: string
      try {
        reply = await chatComplete(options.ai, todo.prompt, options.fetch)
      } catch (err) {
        if (err instanceof AiError) return c.json({ error: err.message }, 502)
        throw err
      }
      const result = todo.check(reply)
      if (!result.ok) return c.json({ error: todo.failed ?? t.badReply, issues: result.issues, reply }, 422)
      return c.json({ ok: true, ...result.data, reply })
    })
  const loadGraph = async () => new ContentGraph(await vault.loadContent())
  const senseIdsOf = (graph: ContentGraph) => new Set(graph.content.senses.map((x) => x.id))
  /** 請求裡有卡庫沒有的意思 */
  const unknownSenses = (graph: ContentGraph, ids: readonly string[], c: Context): Refusal | undefined => {
    const missing = ids.filter((id) => !graph.sense(id))
    const t = messagesOf(c)
    return missing.length ? { error: t.noSenses(missing.join(t.listSep)), status: 400 } : undefined
  }

  /** 設定好了沒、是雲端還是本機；不回傳端點與 API Key */
  app.get('/api/ai/status', (c) => c.json(options.ai ? { available: true, model: options.ai.model, track: aiTrack(options.ai) } : { available: false }))

  /** 出題 */
  ai('/api/ai/questions', aiQuestionsBodySchema, async (body, c) => {
    const graph = await loadGraph()
    return (
      unknownSenses(graph, body.senseIds, c) ?? {
        prompt: buildQuestionPrompt(graph, body, langOf(c)),
        check: (reply) => checked(parseQuestionReply(reply, { learnLang: body.learnLang, systemLang: body.systemLang, knownSenseIds: senseIdsOf(graph), graph, tags: body.tags }), ({ file }) => ({ file })),
        failed: messagesOf(c).badQuestions,
      }
    )
  })

  /** 作答後的解析（Markdown） */
  ai('/api/ai/explain', explainRequestSchema, async (body, c) => ({
    prompt: buildExplainPrompt(await loadGraph(), body, langOf(c)),
    check: (reply) => checked(parseExplainReply(reply), ({ text }) => ({ explanation: text })),
  }))

  /** 類似題；作答後勾選要存的，再由前端送 /api/import */
  ai('/api/ai/similar', similarRequestSchema, async (body, c) => {
    const graph = await loadGraph()
    return {
      prompt: buildSimilarPrompt(graph, body, langOf(c)),
      check: (reply) => checked(parseSimilarReply(reply, body, senseIdsOf(graph), graph), ({ file }) => ({ file })),
      failed: messagesOf(c).badQuestions,
    }
  })

  /** 補充定義、用法與例句；前端預覽後再送 /api/import */
  ai('/api/ai/enrich', aiEnrichBodySchema, async (body, c) => {
    const graph = await loadGraph()
    return (
      unknownSenses(graph, body.senseIds, c) ?? {
        prompt: buildEnrichPrompt(graph, body, langOf(c)),
        check: (reply) => checked(parseEnrichReply(reply, new Set(body.senseIds), lockedSenseIds(graph, body.senseIds, body.systemLang, body.overwrite)), ({ items }) => ({ items })),
      }
    )
  })

  /** 批次產生單字卡；不送卡庫，前端在本機比對、預覽 */
  ai('/api/ai/cards', aiCardsBodySchema, (body, c) => ({
    prompt: buildCardPrompt(body, langOf(c)),
    check: (reply) => checked(parseCardReply(reply, { cardLang: body.cardLang }), ({ cards }) => ({ cards })),
    failed: messagesOf(c).badCards,
  }))

  /** 替一個意思填寫各欄；前端填進表單後由使用者儲存 */
  ai('/api/ai/fill', aiFillBodySchema, async (body, c) => {
    const prompt = buildSenseFillPrompt(await loadGraph(), body, langOf(c))
    if (!prompt) return { error: messagesOf(c).noSenses(body.senseId), status: 404 }
    return { prompt, check: (reply) => checked(parseSenseFillReply(reply), ({ fill }) => ({ fill })) }
  })

  /** 檢查拼寫、填詞根／詞源 */
  ai('/api/ai/fill-word', aiFillWordBodySchema, async (body, c) => {
    const prompt = buildWordFillPrompt(await loadGraph(), body, langOf(c))
    if (!prompt) return { error: messagesOf(c).noItem('lexeme', body.lexemeId), status: 404 }
    return { prompt, check: (reply) => checked(parseWordFillReply(reply), ({ fill }) => ({ fill })) }
  })

  /** 和人練的情境 */
  ai('/api/ai/scenes', sceneRequestSchema, (body, c) => ({
    prompt: buildScenePrompt(body, langOf(c)),
    check: (reply) => checked(parseSceneReply(reply), ({ scenes }) => ({ scenes })),
  }))

  /** 審核一次對話／翻譯／閱讀作答；要不要存由使用者決定 */
  ai('/api/ai/practice-review', aiPracticeReviewBodySchema, (body, c) => ({
    prompt: buildPracticeReviewPrompt(body, langOf(c)),
    check: (reply) => ({ ok: true, data: { feedback: reply.trim() } }),
  }))

  /** 依使用手冊回答問題 */
  ai('/api/help/ask', helpAskBodySchema, async (body, c) => ({
    prompt: buildHelpPrompt((await loadUserGuide(c.req.header('x-noema-lang'))).content, body.question, langOf(c)),
    check: (reply) => ({ ok: true, data: { answer: reply.trim(), model: options.ai?.model } }),
  }))
}
