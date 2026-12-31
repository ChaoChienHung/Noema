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

/** 語言包（原始 JSON）裡還沒加入的文法點和連到它們的題目；篇章頁直接加入，不必連字母與故事一起 */
export function missingGrammar(pack: Record<string, unknown>, content: Pick<ContentData, 'grammar'>): { points: number; questions: number; file: Record<string, unknown> } {
  const list = (key: string) => (pack[key] as Record<string, unknown>[] | undefined) ?? []
  const have = new Set(content.grammar.map((g) => g.id))
  const grammar = list('grammar').filter((g) => !have.has(g.id as string))
  const ids = new Set(grammar.map((g) => g.id))
  const questions = list('questions').filter((q) => (q.links as QuestionLink[] | undefined)?.some((l) => l.type === 'grammar' && ids.has(l.id)))
  return { points: grammar.length, questions: questions.length, file: { format: 'noema', version: EXCHANGE_VERSION, grammar, questions } }
}
