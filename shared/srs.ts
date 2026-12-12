/**
 * SM-2 間隔重複排程。純函式：輸入舊狀態與評分，輸出新狀態，不碰儲存。
 */
import type { ReviewState } from './model.ts'

/** 0–5 分，3 以上算記得。UI 的四個按鈕對應 again=1、hard=3、good=4、easy=5。 */
export type Rating = 0 | 1 | 2 | 3 | 4 | 5

export const RATING_BUTTONS: readonly { rating: Rating; label: string }[] = [
  { rating: 1, label: '忘了' },
  { rating: 3, label: '困難' },
  { rating: 4, label: '記得' },
  { rating: 5, label: '簡單' },
]

export const INITIAL_EASE = 2.5
export const MIN_EASE = 1.3

/** 本地日期 YYYY-MM-DD */
export function toDateString(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return toDateString(new Date(y, m - 1, d + days))
}

export function review(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId' | 'lang'>,
  rating: Rating,
  now: Date = new Date(),
): ReviewState {
  const ease = previous?.easeFactor ?? INITIAL_EASE
  const reps = previous?.repetitions ?? 0
  const interval = previous?.intervalDays ?? 0

  let nextReps: number
  let nextInterval: number
  if (rating >= 3) {
    nextReps = reps + 1
    nextInterval = reps === 0 ? 1 : reps === 1 ? 6 : Math.round(interval * ease)
  } else {
    nextReps = 0
    nextInterval = 1
  }
  const q = rating
  const nextEase = Math.max(MIN_EASE, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))

  return {
    itemType: item.itemType,
    itemId: item.itemId,
    ...(item.lang ? { lang: item.lang } : {}),
    easeFactor: Math.round(nextEase * 1000) / 1000,
    intervalDays: nextInterval,
    repetitions: nextReps,
    dueDate: addDays(toDateString(now), nextInterval),
    lastReviewedAt: now.toISOString(),
  }
}

/** 沒有狀態的項目（從未複習）視為今天到期。 */
export function isDue(state: ReviewState | undefined, today: string): boolean {
  return !state || state.dueDate <= today
}
