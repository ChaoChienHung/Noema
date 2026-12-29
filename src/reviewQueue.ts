import { reviewKey } from '../shared/exchange.ts'
import { questionSupportsSystemLang } from '../shared/exercise.ts'
import type { ContentGraph, WordSense } from '../shared/graph.ts'
import type { LangSymbol, Question, ReviewState } from '../shared/model.ts'
import { questionVerdict } from '../shared/practiceFeedback.ts'
import { isIntroduced } from '../shared/roadmap.ts'
import { senseCardState, symbolCardState } from '../shared/cardState.ts'
import { isDue, masteryOf, MAX_MASTERY_LEVEL } from '../shared/srs.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

/** exercise：字母與題目，用練習題複習；sense：單字（一個詞義一張），用字卡複習 */
export type Deck = 'exercise' | 'sense'

export type ReviewFilter = 'all' | 'sense' | 'mcq' | 'multi_select' | 'fill_in_blank' | 'transform' | 'symbol'
/** 複習的題型（不含「全部」），右邊篩選欄的多選 */
export const REVIEW_TYPES = ['sense', 'symbol', 'mcq', 'multi_select', 'fill_in_blank', 'transform'] as const
export type ReviewType = (typeof REVIEW_TYPES)[number]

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
  /** 已加入複習、但缺系統語言定義而鎖住的單字卡數（例：換了系統語言）；進度留著，補上定義就回來 */
  lockedWords: number
  /** 複習統計（只算目前語言的單題／字卡；不含閱讀測驗題組與對話／翻譯）。已熟練 = 熟練度 6，也算在複習中 */
  reviewCounts: { reviewing: number; due: number; mastered: number }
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

export function matchesFilter(item: ReviewItem, filter: ReviewFilter): boolean {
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
 * 語言篩選選到的語言（可以好幾個）的單題複習佇列（FSRS 排程）與今天到期的項目。
 * - 屬於某一集的字母與題目，要先在學習路線上練習過才會進複習；字母依學習順序排在題目前面。
 * - 掛在 Passage（閱讀測驗）底下的題目不進單題複習，留在「閱讀測驗」以題組為單位練習。
 * - 只有複習中的單字卡進複習（shared/cardState.ts）：沒有進度或封存的不出，缺系統語言定義的是已鎖定。已熟練的照樣到期。
 * - 同詞錯開：一詞多義時，同一個詞一天只出一張單字卡。今天已經複習過其中一張，其他意思延到明天；
 *   好幾張同時到期時，先出最早到期的那張。不改排程，只是今天不列。
 */
export function buildQueue(
  graph: ContentGraph,
  progress: ReviewState[],
  langs: readonly string[],
  systemLang: string,
  today: string,
): ReviewQueue {
  const states = new Map(progress.map((s) => [reviewKey(s), s]))
  const seen = new Set(states.keys())
  const symbols = graph.content.symbols
    // 字母卡和單字卡一樣：只有複習中的卡進複習（封存的要先加入複習）
    .filter((s) => langs.includes(s.lang) && symbolCardState(states.get(reviewKey({ itemType: 'symbol', itemId: s.id }))) === 'reviewing')
    .sort((a, b) => a.order - b.order)
  const questions = graph.content.questions.filter(
    (q) =>
      !q.passageId &&
      langs.includes(q.lang) &&
      questionSupportsSystemLang(q, systemLang) &&
      isIntroduced(q, 'question', q.id, seen),
  )
  const exercises: ExerciseItem[] = [
    ...symbols.map((symbol) => ({ itemType: 'symbol' as const, symbol })),
    ...questions.map((question) => ({ itemType: 'question' as const, question })),
  ]
  // 已鎖定與封存（還沒加入複習或手動封存）的卡不進複習
  const started = langs
    .flatMap((lang) => graph.words(lang))
    .filter((w) => senseCardState(states.get(reviewKey({ itemType: 'sense', itemId: w.sense.id }))) === 'reviewing')
  const words = started.filter((w) => !graph.missing(w.sense.id, systemLang).length)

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
  // 同一個詞先出最早到期的意思
  const firstDue = new Map<string, WordSense>()
  for (const w of [...dueCandidates].sort((a, b) => (stateOfWord(a)?.dueDate ?? '9999').localeCompare(stateOfWord(b)?.dueDate ?? '9999'))) {
    if (!firstDue.has(w.lexeme.id)) firstDue.set(w.lexeme.id, w)
  }
  const dueWords = dueCandidates.filter((w) => !reviewedLexemes.has(w.lexeme.id) && firstDue.get(w.lexeme.id) === w)

  const exerciseItems = exercises.map(toReviewItem)
  const wordItems: ReviewItem[] = words.map((word) => ({ kind: 'sense', word }))
  const allItems = interleave(wordItems, exerciseItems)
  // 題目優先（作者 2026-12-27）：先做題目，答對會把連到的單字往後延，那張卡今天就不用再翻。
  // 連到今天到期的卡的題目排最前面；剩下的卡與字母照舊交錯。
  const dueWordIds = new Set(dueWords.map((w) => w.sense.id))
  const savesCard = (e: ExerciseItem) => e.itemType === 'question' && senseIdsOf(e.question).some((id) => dueWordIds.has(id))
  // 自己寫的排在選的前面：同一個詞一天只更新一次，讓分量重的先算，也不會先從選項看到答案
  const picked = (e: ExerciseItem) => Number(e.itemType === 'question' && questionVerdict(e.question, true) !== 'mastered')
  const dueQuestions = dueExercises.filter((e) => e.itemType === 'question').sort((a, b) => picked(a) - picked(b))
  const dueItems = [
    ...[...dueQuestions.filter(savesCard), ...dueQuestions.filter((e) => !savesCard(e))].map(toReviewItem),
    ...interleave(
      dueWords.map((word): ReviewItem => ({ kind: 'sense', word })),
      dueExercises.filter((e) => e.itemType === 'symbol').map(toReviewItem),
    ),
  ]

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

  let reviewing = 0
  let mastered = 0
  for (const item of allItems) {
    const st = stateFor(item)
    if (!st || st.archived) continue
    reviewing++
    if (masteryOf(st) >= MAX_MASTERY_LEVEL) mastered++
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
    lockedWords: started.length - words.length,
    reviewCounts: { reviewing, due: dueItems.length, mastered },
  }
}

function localDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
