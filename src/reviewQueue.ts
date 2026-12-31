import { reviewKey } from '../shared/exchange.ts'
import { questionSupportsSystemLang } from '../shared/exercise.ts'
import type { ContentGraph, WordSense } from '../shared/graph.ts'
import type { LangSymbol, Question, ReviewState } from '../shared/model.ts'
import { followsLinked, type AnswerSummary } from '../shared/senseReview.ts'
import { isIntroduced } from '../shared/roadmap.ts'
import { senseCardState, symbolCardState } from '../shared/cardState.ts'
import { isDue, masteryOf, MAX_MASTERY_LEVEL } from '../shared/srs.ts'
import { grammarIdsOf, reviewTargets } from '../shared/questionLinks.ts'

export type ReviewFilter = 'all' | 'sense' | 'mcq' | 'multi_select' | 'fill_in_blank' | 'transform' | 'symbol'
/** 複習的題型（不含「全部」），右邊篩選欄的多選 */
export const REVIEW_TYPES = ['sense', 'symbol', 'mcq', 'multi_select', 'fill_in_blank', 'transform'] as const
export type ReviewType = (typeof REVIEW_TYPES)[number]

export type ReviewItem =
  | { kind: 'sense'; word: WordSense }
  | { kind: 'symbol'; symbol: LangSymbol }
  | { kind: 'question'; question: Question }

export interface ReviewQueue {
  /** 只從這些題型抽今天要出的項目；做完一題重算，出過的不會再出現 */
  plan: (types: readonly ReviewType[]) => ReviewItem[]
  /** all 是全部題型一起抽；其他是只選那一種題型時會出的 */
  dueByFilter: Record<ReviewFilter, ReviewItem[]>
  totalByFilter: Record<ReviewFilter, number>
  /** 今天已複習的項目數，用來畫進度條；一題考好幾個意思算一次 */
  doneTodayTotal: number
  /** 同一個詞今天已經考過（或排在前面）另一個意思，延到明天的意思數 */
  buriedWords: number
  /** 已加入複習、但缺系統語言定義而鎖住的單字卡數（例：換了系統語言）；進度留著，補上定義就回來 */
  lockedWords: number
  /** 複習統計（只算目前語言的意思、字母與沒連到意思的題目；不含閱讀測驗題組與對話／翻譯）。已熟練 = 熟練度 6，也算在複習中 */
  reviewCounts: { reviewing: number; due: number; mastered: number }
}

export function reviewItemId(item: ReviewItem): string {
  if (item.kind === 'sense') return item.word.sense.id
  if (item.kind === 'symbol') return item.symbol.id
  return item.question.id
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

/** 一樣久沒做時的先後：看起來隨機，但同一天固定，畫面重算時正在顯示的那一題不會換掉 */
function shuffleKey(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return (h ^ (h >>> 13)) >>> 0
}

/**
 * 語言篩選選到的語言（可以好幾個）今天要複習的項目。規則見 docs/specs/sense-review-spec.md。
 * - 單位是意思：到期時從單字卡和連到它的題目裡抽最久沒做的一個，一天只考一次。
 *   題目連到的意思只要有一個今天考過就不抽，所以出過的不必收回。
 * - 文法點也是單位，但沒有字卡，只從連到它的題目抽；讀過說明、加入複習後才會出（docs/specs/sense-review-spec.md〈文法點〉）。
 * - 沒連到意思或文法點的題目與字母照自己的排程。
 * - 屬於某一集的字母與題目，要先在篇章上練習過才會進複習；掛在 Passage 底下的題目留在「閱讀測驗」。
 * - 封存、沒加入複習或缺系統語言定義的單字卡不出，連到那個意思的題目照出。
 * - 同詞錯開：同一個詞今天考過另一個意思，就不出這個意思的單字卡（題目可以）。
 */
export function buildQueue(
  graph: ContentGraph,
  progress: ReviewState[],
  langs: readonly string[],
  systemLang: string,
  today: string,
  answers: readonly AnswerSummary[] = [],
): ReviewQueue {
  const states = new Map(progress.map((s) => [reviewKey(s), s]))
  const seen = new Set(states.keys())
  const lastAnswered = new Map(answers.map((a) => [reviewKey(a), a.last]))
  const senseState = (id: string) => states.get(reviewKey({ itemType: 'sense', itemId: id }))
  const questionState = (id: string) => states.get(reviewKey({ itemType: 'question', itemId: id }))
  const symbolState = (id: string) => states.get(reviewKey({ itemType: 'symbol', itemId: id }))
  const isToday = (s: ReviewState | undefined) => !!s?.lastReviewedAt && localDate(s.lastReviewedAt) === today

  /** 可以考的對象：意思都算；文法點要讀過說明、加入複習，而且沒有封存 */
  const isActive = (t: ReturnType<typeof reviewTargets>[number]) => t.itemType === 'sense' || symbolCardState(states.get(reviewKey(t))) === 'reviewing'

  const symbols = graph.content.symbols
    // 字母卡和單字卡一樣：只有複習中的卡進複習（封存的要先加入複習）
    .filter((s) => langs.includes(s.lang) && symbolCardState(symbolState(s.id)) === 'reviewing')
    .sort((a, b) => a.order - b.order)
  const questions = graph.content.questions.filter(
    (q) =>
      !q.passageId &&
      langs.includes(q.lang) &&
      questionSupportsSystemLang(q, systemLang) &&
      // 連到文法點的題目看文法點有沒有加入複習，不看集；都沒有、也沒連到意思的還不能出
      (grammarIdsOf(q).length ? reviewTargets(q).some(isActive) : isIntroduced(q, 'question', q.id, seen)),
  )
  const freeQuestions = questions.filter((q) => !followsLinked(q))
  // 已鎖定與封存（還沒加入複習或手動封存）的單字卡不出
  const started = langs.flatMap((lang) => graph.words(lang)).filter((w) => senseCardState(senseState(w.sense.id)) === 'reviewing')
  const words = started.filter((w) => !graph.missing(w.sense.id, systemLang).length)

  /** 每個意思與文法點可以怎麼考；鍵是 reviewKey */
  const senseKey = (itemId: string) => reviewKey({ itemType: 'sense', itemId })
  const units = new Map<string, { word?: WordSense; questions: { question: Question; targets: string[] }[] }>(
    words.map((word) => [senseKey(word.sense.id), { word, questions: [] }]),
  )
  for (const question of questions) {
    if (questionState(question.id)?.archived) continue
    // 沒加入複習或封存的文法點不算考點，題目仍可以用來考它連到的意思
    const targets = reviewTargets(question).filter(isActive).map(reviewKey)
    for (const key of targets) {
      const unit = units.get(key) ?? { questions: [] }
      unit.questions.push({ question, targets })
      units.set(key, unit)
    }
  }

  const testedToday = new Set(progress.filter((s) => (s.itemType === 'sense' || s.itemType === 'grammar') && isToday(s)).map(reviewKey))
  const coveredByQuestion = new Set<string>()
  let doneQuestions = 0
  for (const q of questions) {
    if (!isToday(questionState(q.id))) continue
    doneQuestions++
    for (const t of reviewTargets(q)) coveredByQuestion.add(reviewKey(t))
  }
  const doneTodayTotal =
    doneQuestions +
    symbols.filter((s) => isToday(symbolState(s.id))).length +
    words.filter((w) => testedToday.has(senseKey(w.sense.id)) && !coveredByQuestion.has(senseKey(w.sense.id))).length
  for (const key of coveredByQuestion) testedToday.add(key)

  // 還沒有進度的意思（剛出好題目）今天就可以考；封存只管單字卡，不影響意思到期
  const dueDate = (key: string) => states.get(key)?.dueDate ?? today
  const dueUnits = [...units].filter(([id]) => !testedToday.has(id) && dueDate(id) <= today).sort(([a], [b]) => dueDate(a).localeCompare(dueDate(b)))
  const lexemeOf = (key: string) => (key.startsWith('sense:') && graph.sense(key.slice('sense:'.length))?.lexemeId) || key
  const lastOf = (item: ReviewItem) => lastAnswered.get(reviewKey({ itemType: item.kind, itemId: reviewItemId(item) })) ?? ''
  const freeItems: ReviewItem[] = [
    ...symbols.filter((s) => isDue(symbolState(s.id), today)).map((symbol): ReviewItem => ({ kind: 'symbol', symbol })),
    ...freeQuestions.filter((q) => isDue(questionState(q.id), today)).map((question): ReviewItem => ({ kind: 'question', question })),
  ]

  /** 依序替每個到期的意思抽一個，並把抽到的題目考到的意思都算今天考過 */
  const draw = (types: readonly ReviewType[]) => {
    const tested = new Set(testedToday)
    const lexemes = new Set([...tested].map(lexemeOf))
    const allowed = (item: ReviewItem) => types.some((t) => matchesFilter(item, t))
    const drawn: ReviewItem[] = []
    let buried = 0
    for (const [id, unit] of dueUnits) {
      if (tested.has(id)) continue
      const options = unit.questions
        .filter((q) => q.targets.every((t) => !tested.has(t)))
        .map((q) => ({ item: { kind: 'question', question: q.question } as ReviewItem, targets: q.targets }))
      const card: ReviewItem | undefined = unit.word && { kind: 'sense', word: unit.word }
      const sameWord = lexemes.has(lexemeOf(id))
      if (card && !sameWord) options.push({ item: card, targets: [id] })
      const pick = options
        .filter((o) => allowed(o.item))
        .map((o) => ({ ...o, last: lastOf(o.item), key: shuffleKey(`${today}${o.item.kind}${reviewItemId(o.item)}`) }))
        .sort((a, b) => a.last.localeCompare(b.last) || a.key - b.key)[0]
      if (!pick) {
        if (card && sameWord && allowed(card)) buried++
        continue
      }
      drawn.push(pick.item)
      for (const s of pick.targets) {
        tested.add(s)
        lexemes.add(lexemeOf(s))
      }
    }
    return { items: interleave(drawn, freeItems.filter(allowed)), buried }
  }
  const plan = (types: readonly ReviewType[]) => draw(types).items
  const all = draw(REVIEW_TYPES)

  const allItems: ReviewItem[] = [
    ...words.map((word): ReviewItem => ({ kind: 'sense', word })),
    ...symbols.map((symbol): ReviewItem => ({ kind: 'symbol', symbol })),
    ...questions.map((question): ReviewItem => ({ kind: 'question', question })),
  ]
  const byFilter = <T>(all: T, one: (t: ReviewType) => T) =>
    ({ all, ...Object.fromEntries(REVIEW_TYPES.map((t) => [t, one(t)])) }) as Record<ReviewFilter, T>

  const scheduled = [
    ...[...units.keys()].map((key) => states.get(key)),
    ...symbols.map((s) => symbolState(s.id)),
    ...freeQuestions.map((q) => questionState(q.id)).filter((s) => !s?.archived),
  ].filter((s) => s !== undefined)

  return {
    plan,
    dueByFilter: byFilter(all.items, (t) => plan([t])),
    totalByFilter: byFilter(allItems.length, (t) => allItems.filter((item) => matchesFilter(item, t)).length),
    doneTodayTotal,
    buriedWords: all.buried,
    lockedWords: started.length - words.length,
    reviewCounts: { reviewing: scheduled.length, due: all.items.length, mastered: scheduled.filter((s) => masteryOf(s) >= MAX_MASTERY_LEVEL).length },
  }
}

function localDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
