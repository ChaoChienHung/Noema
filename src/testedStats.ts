import type { ContentGraph } from '../shared/graph.ts'
import type { Question, ReviewLogEntry } from '../shared/model.ts'
import { testedForms } from '../shared/testedWords.ts'
import { grammarName } from '../shared/grammar.ts'
import { grammarIdsOf, senseIdsOf } from '../shared/questionLinks.ts'

export type TestedUnit = 'word' | 'sense' | 'grammar'

/** 作答不到這個次數不排答錯率，免得只錯一次就是 100% */
export const MIN_ATTEMPTS = 3
export const TOP_COUNT = 10

export interface TestedRow {
  key: string
  lang: string
  form: string
  /** 卡庫裡的詞；沒有就是還沒加入 */
  lexemeId?: string
  /** 以意思統計時才有 */
  senseId?: string
  /** 以文法統計時才有 */
  grammarId?: string
  questions: number
  attempts: number
  wrong: number
}

/** 每個字（或意思、文法點）被幾題當重點考、題目作答幾次、錯幾次。一題考好幾個時各算一次。 */
export function testedRows(graph: ContentGraph, questions: readonly Question[], entries: readonly ReviewLogEntry[], unit: TestedUnit, systemLang = ''): TestedRow[] {
  const grammar = new Map(graph.content.grammar.map((g) => [g.id, g]))
  const answers = new Map<string, { attempts: number; wrong: number }>()
  for (const e of entries) {
    if (e.itemType !== 'question') continue
    const a = answers.get(e.itemId) ?? { attempts: 0, wrong: 0 }
    a.attempts++
    if (e.grade === 1) a.wrong++
    answers.set(e.itemId, a)
  }
  const rows = new Map<string, TestedRow>()
  for (const q of questions) {
    const targets: Pick<TestedRow, 'key' | 'lang' | 'form' | 'lexemeId' | 'senseId' | 'grammarId'>[] =
      unit === 'grammar'
        ? grammarIdsOf(q).flatMap((grammarId) => {
            const point = grammar.get(grammarId)
            return point ? [{ key: grammarId, lang: point.lang, form: grammarName(point, systemLang), grammarId }] : []
          })
        : unit === 'sense'
        ? senseIdsOf(q).flatMap((senseId) => {
            const word = graph.word(senseId)
            return word ? [{ key: senseId, lang: word.lexeme.lang, form: word.lexeme.form, lexemeId: word.lexeme.id, senseId }] : []
          })
        : testedForms(graph, q).map((form) => ({
            key: `${q.lang}\n${form.toLowerCase()}`,
            lang: q.lang,
            form,
            lexemeId: graph.registeredForms(q.lang, form)[0]?.id,
          }))
    const answer = answers.get(q.id)
    for (const target of targets) {
      const row = rows.get(target.key) ?? { ...target, questions: 0, attempts: 0, wrong: 0 }
      row.questions++
      row.attempts += answer?.attempts ?? 0
      row.wrong += answer?.wrong ?? 0
      rows.set(target.key, row)
    }
  }
  return [...rows.values()]
}

const byForm = (a: TestedRow, b: TestedRow) => a.form.localeCompare(b.form) || a.key.localeCompare(b.key)

export const mostTested = (rows: readonly TestedRow[]): TestedRow[] =>
  [...rows].sort((a, b) => b.questions - a.questions || byForm(a, b)).slice(0, TOP_COUNT)

export const mostMissed = (rows: readonly TestedRow[]): TestedRow[] =>
  rows
    .filter((r) => r.wrong > 0 && r.attempts >= MIN_ATTEMPTS)
    .sort((a, b) => b.wrong / b.attempts - a.wrong / a.attempts || b.wrong - a.wrong || byForm(a, b))
    .slice(0, TOP_COUNT)
