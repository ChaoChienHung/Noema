/**
 * 實戰練習結束時 LLM 回的回饋（feedback）：schema、解析、對到卡庫的詞，以及怎麼改熟練度。
 * 對話與翻譯共用同一份；Prompt 在 shared/practiceBridge.ts。
 *
 * - 讀（reading）：原本的熟練度（FSRS）。判斷換成一次複習評分：熟練＝記得、不穩＝困難、用錯／不知道＝忘了；
 *   還沒到下次複習日時，只有忘了會更新（srs.ts 的 reviewIfDue）。
 * - 說（speaking）：ReviewState.speaking（1–6，沒有＝0），只是標記：熟練 +1、不穩不變、用錯 −1、不知道歸 0。
 * - 封存或還沒開始的卡照樣更新，但維持封存（不因為練習就進複習）。
 */
import { z } from 'zod'
import type { ContentGraph } from './graph.ts'
import { SENTENCE_BUILDING_TAG } from './exercise.ts'
import type { Question, ReviewState } from './model.ts'
import { extractJson } from './questionBridge.ts'
import { reviewIfDue, startState, type Grade, type ReviewAnchor } from './srs.ts'
import { senseIdsOf } from './questionLinks.ts'

export const PRACTICE_SKILLS = ['reading', 'speaking'] as const
export type PracticeSkill = (typeof PRACTICE_SKILLS)[number]

/** 熟練、不穩、用錯、不知道 */
export const VERDICTS = ['mastered', 'shaky', 'misused', 'unknown'] as const
export type Verdict = (typeof VERDICTS)[number]

const text = z.string().trim().min(1)
const optionalText = z.string().trim().optional().catch(undefined)

export const feedbackWordSchema = z.object({
  form: text,
  lang: z.string().trim().min(1).optional().catch(undefined),
  /** 是 Prompt 列出的想練的詞時照抄 */
  senseId: z.string().trim().min(1).optional().catch(undefined),
  skill: z.enum(PRACTICE_SKILLS),
  verdict: z.enum(VERDICTS),
  note: optionalText,
  better: optionalText,
})
export type FeedbackWord = z.infer<typeof feedbackWordSchema>

/** CEFR 程度：LLM 依這次練習的表現粗估（作者 2026-12-19），只顯示、不存成欄位 */
export const cefrSchema = z.object({
  cefr: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(/^(A1|A2|B1|B2|C1|C2)[+-]?$/)),
  why: optionalText,
})
export type CefrEstimate = z.infer<typeof cefrSchema>

export const practiceFeedbackSchema = z.object({
  summary: z.string().trim().catch('').default(''),
  level: cefrSchema.optional().catch(undefined),
  corrections: z
    .array(z.object({ original: text, better: text, why: optionalText }))
    .catch([])
    .default([]),
  words: z.array(z.unknown()).default([]),
})

export interface PracticeFeedback {
  summary: string
  level?: CefrEstimate
  corrections: { original: string; better: string; why?: string }[]
  words: FeedbackWord[]
}

export type FeedbackParseResult = { ok: true; feedback: PracticeFeedback; skipped: number } | { ok: false; message: string }

/** 解析 LLM 的回答：取出 JSON；格式不對的詞略過（回報略過幾個），其他照用。 */
export function parsePracticeFeedback(reply: string): FeedbackParseResult {
  if (!reply.trim()) return { ok: false, message: 'empty' }
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(reply))
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
  const parsed = practiceFeedbackSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'invalid' }
  const words: FeedbackWord[] = []
  let skipped = 0
  for (const w of parsed.data.words) {
    const ok = feedbackWordSchema.safeParse(w)
    if (ok.success) words.push(ok.data)
    else skipped++
  }
  return { ok: true, feedback: { summary: parsed.data.summary, ...(parsed.data.level ? { level: parsed.data.level } : {}), corrections: parsed.data.corrections, words }, skipped }
}

export interface FeedbackItem extends FeedbackWord {
  lang: string
  /** 卡庫裡對得上的意思（同語言、同拼法的詞的所有意思；有 senseId 就只有它） */
  candidates: string[]
}

/** 把回饋的詞對到卡庫：對得上的列出候選意思；卡庫沒有（或只是未註冊的詞）就是新詞 */
export function planFeedback(graph: ContentGraph, feedback: PracticeFeedback, fallbackLang: string): { items: FeedbackItem[]; newWords: { lang: string; form: string }[] } {
  const items: FeedbackItem[] = []
  const newWords = new Map<string, { lang: string; form: string }>()
  for (const w of feedback.words) {
    const echoed = w.senseId ? graph.sense(w.senseId) : undefined
    const lang = (echoed && graph.lexeme(echoed.lexemeId)?.lang) || w.lang || fallbackLang
    const candidates = echoed
      ? [echoed.id]
      : graph
          .lexemesByForm(lang, w.form)
          .filter((l) => !graph.isUnregistered(l.id))
          .flatMap((l) => graph.sensesOf(l.id).map((s) => s.id))
    items.push({ ...w, lang, candidates })
    if (!candidates.length) newWords.set(`${lang}\n${w.form.toLowerCase()}`, { lang, form: w.form })
  }
  return { items, newWords: [...newWords.values()] }
}

export const READING_GRADE: Readonly<Record<Verdict, Grade>> = { mastered: 3, shaky: 2, misused: 1, unknown: 1 }

/** 說的熟練度：熟練 +1（最多 6）、不穩不變、用錯 −1、不知道歸 0 */
export function nextSpeaking(current: number, verdict: Verdict): number {
  if (verdict === 'mastered') return Math.min(6, current + 1)
  if (verdict === 'misused') return Math.max(0, current - 1)
  if (verdict === 'unknown') return 0
  return current
}

/**
 * 手動設定說的熟練度（0–6，0 = 拿掉）：讀的進度與排程不動；還沒有進度的卡新增一筆封存的進度，不會因此開始複習。
 */
export function setSpeakingLevel(previous: ReviewState | undefined, senseId: string, level: number, now: Date = new Date()): ReviewState {
  const { speaking: _s, ...base } = previous ?? { ...startState({ itemType: 'sense', itemId: senseId }, now), archived: true }
  return level > 0 ? { ...base, speaking: Math.min(6, level) } : base
}

export interface PracticeChange {
  senseId: string
  skill: PracticeSkill
  verdict: Verdict
}

const severity: Readonly<Record<Verdict, number>> = { mastered: 0, shaky: 1, misused: 2, unknown: 3 }

/**
 * 套用到進度：同一個意思、同一種能力出現好幾次時取最差的判斷（一次練習只算一次）。
 * 回傳改過的進度（只有有變動的那些）。
 */
export function applyPracticeChanges(progress: readonly ReviewState[], changes: readonly PracticeChange[], now: Date = new Date(), anchor: ReviewAnchor = 'scheduled'): ReviewState[] {
  const worst = new Map<string, PracticeChange>()
  for (const c of changes) {
    const key = `${c.senseId}\n${c.skill}`
    const seen = worst.get(key)
    if (!seen || severity[c.verdict] > severity[seen.verdict]) worst.set(key, c)
  }
  const byId = new Map(progress.filter((s) => s.itemType === 'sense').map((s) => [s.itemId, s]))
  const changed = new Map<string, ReviewState>()
  for (const c of worst.values()) {
    const item = { itemType: 'sense' as const, itemId: c.senseId }
    const prev = changed.get(c.senseId) ?? byId.get(c.senseId)
    const keepArchived = !prev || prev.archived
    let next: ReviewState
    if (c.skill === 'reading') {
      const reviewed = reviewIfDue(prev, item, READING_GRADE[c.verdict], now, anchor)
      if (!reviewed) continue
      next = reviewed
    } else {
      const level = nextSpeaking(prev?.speaking ?? 0, c.verdict)
      const { speaking: _s, ...base } = prev ?? startState(item, now)
      next = level ? { ...base, speaking: level } : base
      if (prev && level === (prev.speaking ?? 0)) continue
    }
    changed.set(c.senseId, keepArchived ? { ...next, archived: true } : next)
  }
  return [...changed.values()]
}

/** 題目的作答結果；senses 有值時用它逐個意思記對錯（克漏字），沒有就整題的對錯套用到連到的意思 */
export interface QuestionResult {
  question: Pick<Question, 'type' | 'options' | 'tags' | 'links'>
  correct: boolean
  senses?: readonly { senseId: string; correct: boolean }[]
}

/**
 * 題目的對錯換成對單字的判斷（作者 2026-12-27）：答錯＝忘了；自己寫出來＝記得；
 * 從選項、詞庫或詞塊裡挑的可能是猜對或刪去法，只算困難。
 */
export function questionVerdict(question: QuestionResult['question'], correct: boolean): Verdict {
  if (!correct) return 'misused'
  return question.options?.length || question.tags.includes(SENTENCE_BUILDING_TAG) ? 'shaky' : 'mastered'
}

/** 作答結果回饋到題目連到的卡。同一個意思出現在好幾題時，由 applyPracticeChanges 取最差的那次。 */
export function questionChanges(results: readonly QuestionResult[]): PracticeChange[] {
  return results.flatMap((r) =>
    (r.senses ?? senseIdsOf(r.question).map((senseId) => ({ senseId, correct: r.correct }))).map(
      (s): PracticeChange => ({ senseId: s.senseId, skill: 'reading', verdict: questionVerdict(r.question, s.correct) }),
    ),
  )
}

/** 單題作答（評分 1＝答錯，其他＝答對）要一起更新的單字進度；前端試算與伺服器寫入共用。 */
export function linkedReviews(
  question: QuestionResult['question'],
  grade: Grade,
  progress: readonly ReviewState[],
  now: Date = new Date(),
  anchor: ReviewAnchor = 'scheduled',
): ReviewState[] {
  return applyPracticeChanges(progress, questionChanges([{ question, correct: grade > 1 }]), now, anchor)
}

/**
 * 有好幾格的填空（克漏字）：每個意思只看答案是那個詞的格子，不讓一格答錯連累其他詞。
 * 用詞形對格子（只在題目連到的意思裡找，不會猜成別的意思）；對不到格子的意思，整題全對才算答對，否則不算。
 */
export function blankSenseResults(
  senses: readonly { senseId: string; form: string }[],
  blanks: readonly (readonly string[])[],
  right: readonly boolean[],
): { senseId: string; correct: boolean }[] {
  const all = right.every(Boolean)
  return senses.flatMap(({ senseId, form }) => {
    const stem = form.toLowerCase().replace(/(?<=\p{L}{3})[ey]$/u, '')
    const hits = blanks.flatMap((accepted, i) => (accepted.some((a) => a.toLowerCase().startsWith(stem)) ? [i] : []))
    if (hits.length) return [{ senseId, correct: hits.every((i) => right[i]) }]
    return all ? [{ senseId, correct: true }] : []
  })
}
