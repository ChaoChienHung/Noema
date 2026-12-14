import { reviewKey } from '../shared/exchange.ts'
import { questionSupportsSystemLang } from '../shared/exercise.ts'
import type { ContentGraph } from '../shared/graph.ts'
import type { Concept, LangSymbol, Question, ReviewState } from '../shared/model.ts'
import { isIntroduced } from '../shared/roadmap.ts'
import { isDue } from '../shared/srs.ts'

/** exercise：字母與題目，用練習題複習；concept：單字，用字卡複習 */
export type Deck = 'exercise' | 'concept'

export type ReviewFilter = 'all' | 'concept' | 'mcq' | 'multi_select' | 'fill_in_blank' | 'transform' | 'symbol'

export type ExerciseItem = { itemType: 'symbol'; symbol: LangSymbol } | { itemType: 'question'; question: Question }

export type ReviewItem =
  | { kind: 'concept'; concept: Concept }
  | { kind: 'symbol'; symbol: LangSymbol }
  | { kind: 'question'; question: Question }

export interface ReviewQueue {
  exercises: ExerciseItem[]
  concepts: Concept[]
  dueExercises: ExerciseItem[]
  dueConcepts: Concept[]
  allItems: ReviewItem[]
  dueItems: ReviewItem[]
  dueByFilter: Record<ReviewFilter, ReviewItem[]>
  totalByFilter: Record<ReviewFilter, number>
  /** 今天已複習的張數，用來畫進度條 */
  doneToday: Record<Deck, number>
  doneTodayTotal: number
  /** SM-2 追蹤統計（只算目前語言的單題／字卡；不含閱讀測驗題組與對話／翻譯） */
  sm2Counts: { learning: number; due: number; mastered: number }
}

export function exerciseItemId(item: ExerciseItem): string {
  return item.itemType === 'symbol' ? item.symbol.id : item.question.id
}

export function reviewItemId(item: ReviewItem): string {
  if (item.kind === 'concept') return item.concept.id
  if (item.kind === 'symbol') return item.symbol.id
  return item.question.id
}

function toReviewItem(e: ExerciseItem): ReviewItem {
  return e.itemType === 'symbol' ? { kind: 'symbol', symbol: e.symbol } : { kind: 'question', question: e.question }
}

function matchesFilter(item: ReviewItem, filter: ReviewFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'concept' || filter === 'symbol') return item.kind === filter
  return item.kind === 'question' && item.question.type === filter
}

function interleave<T>(a: readonly T[], b: readonly T[]): T[] {
  const out: T[] = []
  const max = Math.max(a.length, b.length)
  for (let i = 0; i < max; i++) {
    if (i < a.length) out.push(a[i])
    if (i < b.length) out.push(b[i])
  }
  return out
}

const FILTERS: readonly ReviewFilter[] = ['all', 'concept', 'mcq', 'multi_select', 'fill_in_blank', 'transform', 'symbol']

/**
 * 學習語言的 SM-2 單題複習佇列與今天到期的項目。
 * - 屬於某一集的字母與題目，要先在學習路線上練習過才會進複習；字母依學習順序排在題目前面。
 * - 掛在 Passage（閱讀測驗）底下的題目不進單題複習，留在「閱讀測驗」以題組為單位練習。
 * - 學習語言缺詞或缺定義的單字卡是鎖住的，不進複習（見 ContentGraph.missing）。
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
    (q) =>
      !q.passageId &&
      q.lang === learnLang &&
      questionSupportsSystemLang(q, systemLang) &&
      isIntroduced(q, 'question', q.id, seen),
  )
  const exercises: ExerciseItem[] = [
    ...symbols.map((symbol) => ({ itemType: 'symbol' as const, symbol })),
    ...questions.map((question) => ({ itemType: 'question' as const, question })),
  ]
  const concepts = graph.reviewableConcepts(learnLang).filter((c) => !graph.missing(c.id, learnLang, systemLang).length)

  const stateFor = (item: ReviewItem): ReviewState | undefined =>
    item.kind === 'concept'
      ? states.get(reviewKey({ itemType: 'concept', itemId: item.concept.id, lang: learnLang }))
      : states.get(reviewKey({ itemType: item.kind, itemId: reviewItemId(item) }))

  const dueExercises = exercises.filter((e) =>
    isDue(states.get(reviewKey({ itemType: e.itemType, itemId: exerciseItemId(e) })), today),
  )
  const dueConcepts = concepts.filter((c) =>
    isDue(states.get(reviewKey({ itemType: 'concept', itemId: c.id, lang: learnLang })), today),
  )

  const exerciseItems = exercises.map(toReviewItem)
  const conceptItems: ReviewItem[] = concepts.map((concept) => ({ kind: 'concept', concept }))
  const allItems = interleave(conceptItems, exerciseItems)
  const dueItems = interleave(
    dueConcepts.map((concept): ReviewItem => ({ kind: 'concept', concept })),
    dueExercises.map(toReviewItem),
  )

  const dueByFilter = Object.fromEntries(
    FILTERS.map((f) => [f, dueItems.filter((item) => matchesFilter(item, f))]),
  ) as Record<ReviewFilter, ReviewItem[]>

  const totalByFilter = Object.fromEntries(
    FILTERS.map((f) => [f, allItems.filter((item) => matchesFilter(item, f)).length]),
  ) as Record<ReviewFilter, number>

  const exerciseKeys = new Set(exercises.map((e) => reviewKey({ itemType: e.itemType, itemId: exerciseItemId(e) })))
  const reviewedToday = progress.filter((s) => s.lastReviewedAt && localDate(s.lastReviewedAt) === today)
  const doneExercise = reviewedToday.filter((s) => exerciseKeys.has(reviewKey(s))).length
  const doneConcept = reviewedToday.filter((s) => s.itemType === 'concept' && s.lang === learnLang).length

  let learning = 0
  let mastered = 0
  for (const item of allItems) {
    const st = stateFor(item)
    if (st?.mastered) mastered++
    else if (st) learning++
  }

  return {
    exercises,
    concepts,
    dueExercises,
    dueConcepts,
    allItems,
    dueItems,
    dueByFilter,
    totalByFilter,
    doneToday: {
      exercise: doneExercise,
      concept: doneConcept,
    },
    doneTodayTotal: doneExercise + doneConcept,
    sm2Counts: { learning, due: dueItems.length, mastered },
  }
}

function localDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
