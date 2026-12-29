/**
 * 以意思為單位的複習（規則見 docs/specs/sense-review-spec.md）：連到意思的題目沒有自己的排程，作答只更新意思。
 */
import type { Question, ReviewState } from './model.ts'
import { reviewKey } from './exchange.ts'
import { linkedReviews, type QuestionResult } from './practiceFeedback.ts'
import { senseIdsOf } from './questionLinks.ts'
import { reviewIfDue, startState, type Grade, type ReviewAnchor } from './srs.ts'

export const followsSense = (question: Pick<Question, 'links'>): boolean => senseIdsOf(question).length > 0

/** 一個項目的作答統計（從複習紀錄算出）：次數、答錯次數、最後一次的日期 */
export interface AnswerSummary {
  itemType: ReviewState['itemType']
  itemId: string
  attempts: number
  wrong: number
  last: string
}

/** 加上一次作答 */
export function withAnswer(answers: readonly AnswerSummary[], item: Pick<ReviewState, 'itemType' | 'itemId'>, grade: Grade, last: string): AnswerSummary[] {
  const key = reviewKey(item)
  const old = answers.find((a) => reviewKey(a) === key)
  const next = { itemType: item.itemType, itemId: item.itemId, attempts: (old?.attempts ?? 0) + 1, wrong: (old?.wrong ?? 0) + Number(grade === 1), last }
  return [...answers.filter((a) => a !== old), next]
}

/**
 * 題目作答一次。前端試算與伺服器寫入共用。
 * 連到意思的題目只記下作答時間（原有的排程停用、不刪）；其他題目照自己的排程，還沒到期又答對時沒有 next。
 */
export function answerQuestion(
  question: QuestionResult['question'],
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  grade: Grade,
  progress: readonly ReviewState[],
  now: Date = new Date(),
  anchor: ReviewAnchor = 'scheduled',
): { next?: ReviewState; linked: ReviewState[] } {
  const key = reviewKey(item)
  const previous = progress.find((s) => reviewKey(s) === key)
  if (!followsSense(question)) return { next: reviewIfDue(previous, item, grade, now, anchor), linked: [] }
  return {
    next: { ...(previous ?? startState(item, now)), lastReviewedAt: now.toISOString() },
    linked: linkedReviews(question, grade, progress, now, anchor),
  }
}

/**
 * 以前進度只記在題目上的意思：用連到它的題目裡最早到期的進度補一筆，單字卡維持封存。
 * 回傳要新增的進度；意思已經有進度的不動。
 */
export function adoptQuestionProgress(questions: readonly Question[], progress: readonly ReviewState[]): ReviewState[] {
  const states = new Map(progress.map((s) => [reviewKey(s), s]))
  const adopted = new Map<string, ReviewState>()
  for (const q of questions) {
    const state = states.get(reviewKey({ itemType: 'question', itemId: q.id }))
    if (!state || state.archived || q.passageId) continue
    for (const itemId of senseIdsOf(q)) {
      const known = adopted.get(itemId)
      if (states.has(reviewKey({ itemType: 'sense', itemId })) || (known && known.dueDate <= state.dueDate)) continue
      adopted.set(itemId, { ...state, itemType: 'sense', itemId, archived: true })
    }
  }
  return [...adopted.values()]
}

/** 會照自己的日期出現的進度：拿掉連到意思的題目；單字卡封存但還有題目可考的意思照樣算 */
export function scheduledStates(questions: readonly Question[], progress: readonly ReviewState[]): ReviewState[] {
  const archived = new Set(progress.filter((s) => s.itemType === 'question' && s.archived).map((s) => s.itemId))
  const linked = new Set<string>()
  const tested = new Set<string>()
  for (const q of questions) {
    if (!followsSense(q)) continue
    linked.add(q.id)
    if (!q.passageId && !archived.has(q.id)) for (const id of senseIdsOf(q)) tested.add(id)
  }
  return progress.flatMap((s) => {
    if (s.itemType === 'question' && linked.has(s.itemId)) return []
    if (s.itemType !== 'sense' || !s.archived || !tested.has(s.itemId)) return [s]
    const { archived: _a, ...rest } = s
    return [rest]
  })
}
