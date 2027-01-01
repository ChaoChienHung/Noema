/** 文法點的共用規則（docs/specs/sense-review-spec.md〈文法點〉）：名稱、說明用哪個語言、有哪些題目。 */
import { EXCHANGE_VERSION, type ContentData, type GrammarPoint, type LessonBlock, type Question, type QuestionLink } from './model.ts'
import { questionSupportsSystemLang } from './questionText.ts'
import { grammarIdsOf } from './questionLinks.ts'
import { localize } from './roadmap.ts'

export const grammarName = (g: Pick<GrammarPoint, 'name'>, systemLang: string): string => localize(g.name, systemLang, 'en')

/** 說明用系統語言那一份；沒有就用英文，再沒有就用有的第一份。lang 是實際用的語言。 */
export function grammarLesson(g: Pick<GrammarPoint, 'lessons'>, systemLang: string): { lang: string; blocks: LessonBlock[] } {
  const lang = [systemLang, 'en'].find((l) => g.lessons[l]) ?? Object.keys(g.lessons)[0]
  return { lang, blocks: g.lessons[lang] }
}

/** 一個語言的文法點，依學習順序 */
export const grammarPoints = (content: Pick<ContentData, 'grammar'>, lang: string): GrammarPoint[] =>
  content.grammar.filter((g) => g.lang === lang).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))

/** 一次練習最多幾題 */
export const GRAMMAR_PRACTICE_SIZE = 10

/** 一個文法點可以練的題目；題目很多時先出最久沒做的 */
export function grammarQuestions(content: Pick<ContentData, 'questions'>, grammarId: string, systemLang: string, lastAnswered: ReadonlyMap<string, string> = new Map()): Question[] {
  const all = content.questions.filter((q) => !q.passageId && grammarIdsOf(q).includes(grammarId) && questionSupportsSystemLang(q, systemLang))
  if (all.length <= GRAMMAR_PRACTICE_SIZE) return all
  const last = (q: Question) => lastAnswered.get(q.id) ?? ''
  return [...all].sort((a, b) => last(a).localeCompare(last(b))).slice(0, GRAMMAR_PRACTICE_SIZE)
}

/** JSON 的鍵順序不同也算一樣 */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v
const lessonText = (g: Record<string, unknown>) => JSON.stringify(sorted([g.name, g.summary ?? null, g.lessons]))
const pointText = (g: Record<string, unknown>) => `${String(g.order ?? 0)} ${lessonText(g)}`

/**
 * 語言包（原始 JSON）裡還沒加入、或內建已經改寫的文法點，和連到它們的題目；篇章頁直接加入，不必連字母與故事一起。
 * resolutions 讓改寫過的換成新版：文法點不能在 App 裡編輯，題目則以內建的為準。
 */
export function missingGrammar(pack: Record<string, unknown>, content: Pick<ContentData, 'grammar'>): { points: number; updated: number; questions: number; file: Record<string, unknown>; resolutions: Record<string, 'incoming'> } {
  const list = (key: string) => (pack[key] as Record<string, unknown>[] | undefined) ?? []
  const have = new Map(content.grammar.map((g) => [g.id, pointText(g)]))
  const grammar = list('grammar').filter((g) => have.get(g.id as string) !== pointText(g))
  const existing = grammar.filter((g) => have.has(g.id as string))
  const old = new Map(content.grammar.map((g) => [g.id, lessonText(g)]))
  // 只換順序的一起更新，但不算改寫
  const updated = existing.filter((g) => old.get(g.id as string) !== lessonText(g)).length
  const ids = new Set(grammar.map((g) => g.id))
  const questions = list('questions').filter((q) => (q.links as QuestionLink[] | undefined)?.some((l) => l.type === 'grammar' && ids.has(l.id)))
  const resolutions = Object.fromEntries([...grammar.map((g) => [`grammar:${g.id as string}`, 'incoming'] as const), ...questions.map((q) => [`questions:${q.id as string}`, 'incoming'] as const)])
  return { points: grammar.length - existing.length, updated, questions: questions.length, resolutions, file: { format: 'noema', version: EXCHANGE_VERSION, grammar, questions } }
}
