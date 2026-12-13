import { reviewKey } from '../shared/exchange.ts'
import { questionSupportsSystemLang } from '../shared/exercise.ts'
import type { ContentGraph } from '../shared/graph.ts'
import type { Concept, LangSymbol, Question, ReviewState } from '../shared/model.ts'
import { isIntroduced } from '../shared/roadmap.ts'
import { isDue } from '../shared/srs.ts'

/** exercise：字母與題目，用練習題複習；concept：單字，用字卡複習 */
export type Deck = 'exercise' | 'concept'

export type ExerciseItem = { itemType: 'symbol'; symbol: LangSymbol } | { itemType: 'question'; question: Question }

export interface ReviewQueue {
  exercises: ExerciseItem[]
  concepts: Concept[]
  dueExercises: ExerciseItem[]
  dueConcepts: Concept[]
  /** 今天已複習的張數，用來畫進度條 */
  doneToday: Record<Deck, number>
}

export function exerciseItemId(item: ExerciseItem): string {
  return item.itemType === 'symbol' ? item.symbol.id : item.question.id
}

/**
 * 學習語言的兩副牌與今天到期的項目。
 * 屬於某一集的字母與題目，要先在學習路線上練習過才會進複習；字母依學習順序排在題目前面。
 * 學習語言缺詞或缺定義的單字卡是鎖住的，不進複習（見 ContentGraph.missing）。
 */
export function buildQueue(
  graph: ContentGraph,
  progress: ReviewState[],
  learnLang: string,
  systemLang: string,
  today: string,
): ReviewQueue {
  const states = new Map(progress.map((s) => [reviewKey(s), s]))
  const seen = new Set(states.keys())
  const symbols = graph.content.symbols
    .filter((s) => s.lang === learnLang && isIntroduced(s, 'symbol', s.id, seen))
    .sort((a, b) => a.order - b.order)
  const questions = graph.content.questions.filter(
    (q) => q.lang === learnLang && questionSupportsSystemLang(q, systemLang) && isIntroduced(q, 'question', q.id, seen),
  )
  const exercises: ExerciseItem[] = [
    ...symbols.map((symbol) => ({ itemType: 'symbol' as const, symbol })),
    ...questions.map((question) => ({ itemType: 'question' as const, question })),
  ]
  const concepts = graph.reviewableConcepts(learnLang).filter((c) => !graph.missing(c.id, learnLang, systemLang).length)
  const exerciseKeys = new Set(exercises.map((e) => reviewKey({ itemType: e.itemType, itemId: exerciseItemId(e) })))
  const reviewedToday = progress.filter((s) => s.lastReviewedAt && localDate(s.lastReviewedAt) === today)
  return {
    exercises,
    concepts,
    dueExercises: exercises.filter((e) => isDue(states.get(reviewKey({ itemType: e.itemType, itemId: exerciseItemId(e) })), today)),
    dueConcepts: concepts.filter((c) =>
      isDue(states.get(reviewKey({ itemType: 'concept', itemId: c.id, lang: learnLang })), today),
    ),
    doneToday: {
      exercise: reviewedToday.filter((s) => exerciseKeys.has(reviewKey(s))).length,
      concept: reviewedToday.filter((s) => s.itemType === 'concept' && s.lang === learnLang).length,
    },
  }
}

function localDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
