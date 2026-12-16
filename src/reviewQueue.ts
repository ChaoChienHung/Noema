import { reviewKey } from '../shared/exchange.ts'
import { questionSupportsSystemLang } from '../shared/exercise.ts'
import type { ContentGraph, WordSense } from '../shared/graph.ts'
import type { LangSymbol, Question, ReviewState } from '../shared/model.ts'
import { isIntroduced } from '../shared/roadmap.ts'
import { isDue } from '../shared/srs.ts'

/** exercise：字母與題目，用練習題複習；sense：單字（一個詞義一張），用字卡複習 */
export type Deck = 'exercise' | 'sense'

export type ReviewFilter = 'all' | 'sense' | 'mcq' | 'multi_select' | 'fill_in_blank' | 'transform' | 'symbol'

export type ExerciseItem = { itemType: 'symbol'; symbol: LangSymbol } | { itemType: 'question'; question: Question }

export type ReviewItem =
  | { kind: 'sense'; word: WordSense }
  | { kind: 'symbol'; symbol: LangSymbol }
  | { kind: 'question'; question: Question }

export interface ReviewQueue {
  exercises: ExerciseItem[]
  words: WordSense[]
  dueExercises: ExerciseItem[]
  dueWords: WordSense[]
  allItems: ReviewItem[]
  dueItems: ReviewItem[]
  dueByFilter: Record<ReviewFilter, ReviewItem[]>
  totalByFilter: Record<ReviewFilter, number>
  /** 今天已複習的張數，用來畫進度條 */
  doneToday: Record<Deck, number>
  doneTodayTotal: number
  /** 同一個詞今天已經複習過（或排在前面）另一個意思，延到明天的單字卡數 */
  buriedWords: number
  /** SM-2 追蹤統計（只算目前語言的單題／字卡；不含閱讀測驗題組與對話／翻譯） */
  sm2Counts: { learning: number; due: number; mastered: number }
}

export function exerciseItemId(item: ExerciseItem): string {
  return item.itemType === 'symbol' ? item.symbol.id : item.question.id
}

export function reviewItemId(item: ReviewItem): string {
  if (item.kind === 'sense') return item.word.sense.id
  if (item.kind === 'symbol') return item.symbol.id
  return item.question.id
}

function toReviewItem(e: ExerciseItem): ReviewItem {
  return e.itemType === 'symbol' ? { kind: 'symbol', symbol: e.symbol } : { kind: 'question', question: e.question }
}

function matchesFilter(item: ReviewItem, filter: ReviewFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'sense' || filter === 'symbol') return item.kind === filter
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

const FILTERS: readonly ReviewFilter[] = ['all', 'sense', 'mcq', 'multi_select', 'fill_in_blank', 'transform', 'symbol']

/**
 * 學習語言的 SM-2 單題複習佇列與今天到期的項目。
 * - 屬於某一集的字母與題目，要先在學習路線上練習過才會進複習；字母依學習順序排在題目前面。
 * - 掛在 Passage（閱讀測驗）底下的題目不進單題複習，留在「閱讀測驗」以題組為單位練習。
 * - 缺系統語言定義的單字卡是鎖住的，不進複習（見 ContentGraph.missing）。
 * - 同詞錯開：一詞多義時，同一個詞一天只出一張單字卡。今天已經複習過其中一張，其他意思延到明天；
 *   好幾張同時到期時，先出最早到期的那張。不改排程，只是今天不列。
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
  const words = graph.words(learnLang).filter((w) => !graph.missing(w.sense.id, systemLang).length)

  const stateFor = (item: ReviewItem): ReviewState | undefined =>
    states.get(reviewKey({ itemType: item.kind, itemId: reviewItemId(item) }))

  const dueExercises = exercises.filter((e) =>
    isDue(states.get(reviewKey({ itemType: e.itemType, itemId: exerciseItemId(e) })), today),
  )
  const stateOfWord = (w: WordSense) => states.get(reviewKey({ itemType: 'sense', itemId: w.sense.id }))
  const reviewedLexemes = new Set(
    words.filter((w) => stateOfWord(w)?.lastReviewedAt && localDate(stateOfWord(w)!.lastReviewedAt!) === today).map((w) => w.lexeme.id),
  )
  const dueCandidates = words.filter((w) => isDue(stateOfWord(w), today))
  // 同一個詞先出最早到期的意思（還沒學的排在已排程的後面）
  const firstDue = new Map<string, WordSense>()
  for (const w of [...dueCandidates].sort((a, b) => (stateOfWord(a)?.dueDate ?? '9999').localeCompare(stateOfWord(b)?.dueDate ?? '9999'))) {
    if (!firstDue.has(w.lexeme.id)) firstDue.set(w.lexeme.id, w)
  }
  const dueWords = dueCandidates.filter((w) => !reviewedLexemes.has(w.lexeme.id) && firstDue.get(w.lexeme.id) === w)

  const exerciseItems = exercises.map(toReviewItem)
  const wordItems: ReviewItem[] = words.map((word) => ({ kind: 'sense', word }))
  const allItems = interleave(wordItems, exerciseItems)
  const dueItems = interleave(
    dueWords.map((word): ReviewItem => ({ kind: 'sense', word })),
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
  const wordKeys = new Set(words.map((w) => reviewKey({ itemType: 'sense', itemId: w.sense.id })))
  const doneWord = reviewedToday.filter((s) => wordKeys.has(reviewKey(s))).length

  let learning = 0
  let mastered = 0
  for (const item of allItems) {
    const st = stateFor(item)
    if (st?.mastered) mastered++
    else if (st) learning++
  }

  return {
    exercises,
    words,
    dueExercises,
    dueWords,
    allItems,
    dueItems,
    dueByFilter,
    totalByFilter,
    doneToday: {
      exercise: doneExercise,
      sense: doneWord,
    },
    doneTodayTotal: doneExercise + doneWord,
    buriedWords: dueCandidates.length - dueWords.length,
    sm2Counts: { learning, due: dueItems.length, mastered },
  }
}

function localDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
