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
/** 下次複習超過這麼多天，就問使用者要不要標成已熟練（不自動拿掉）。 */
export const GRADUATION_DAYS = 365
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

/**
 * 下次複習的基準日：scheduled 用原訂的到期日（逾期很久才複習，下次不會因為拖延被往後推），
 * actual 用實際複習的那天。第一次複習沒有原訂日，一律用今天。使用者設定，見 src/settings.ts。
 */
export const REVIEW_ANCHORS = ['scheduled', 'actual'] as const
export type ReviewAnchor = (typeof REVIEW_ANCHORS)[number]

export function review(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  rating: Rating,
  now: Date = new Date(),
  anchor: ReviewAnchor = 'scheduled',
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
    easeFactor: Math.round(nextEase * 1000) / 1000,
    intervalDays: nextInterval,
    repetitions: nextReps,
    dueDate: nextDueDate(previous, nextInterval, toDateString(now), anchor),
    lastReviewedAt: now.toISOString(),
    ...(previous?.mastered ? { mastered: true } : {}),
  }
}

/** 基準日 + 間隔；用原訂日算出來不晚於今天時改成明天。 */
function nextDueDate(previous: ReviewState | undefined, interval: number, today: string, anchor: ReviewAnchor): string {
  const base = anchor === 'scheduled' && previous?.lastReviewedAt && previous.dueDate < today ? previous.dueDate : today
  const due = addDays(base, interval)
  return due > today ? due : addDays(today, 1)
}

/** 這次複習後間隔超過一年、還沒標成已熟練：該問使用者了。 */
export function shouldAskMastered(state: ReviewState): boolean {
  return !state.mastered && state.intervalDays >= GRADUATION_DAYS
}

/**
 * 標成已熟練或取消。取消時 restart 重新計算（從頭開始、今天到期），否則接續原本的排程。
 * 從沒複習過的項目直接標成已熟練時，建立一筆今天的狀態。
 */
export function setMastered(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  mastered: boolean,
  restart = false,
  now: Date = new Date(),
): ReviewState {
  const fresh: ReviewState = {
    itemType: item.itemType,
    itemId: item.itemId,
    easeFactor: INITIAL_EASE,
    intervalDays: 0,
    repetitions: 0,
    dueDate: toDateString(now),
  }
  const { locked: _l, ...base } = previous ?? fresh
  if (mastered) return { ...base, mastered: true }
  const { mastered: _m, ...rest } = base
  return restart ? { ...fresh, ...(rest.lastReviewedAt ? { lastReviewedAt: rest.lastReviewedAt } : {}) } : rest
}

/** 沒有狀態的項目（從未複習）視為今天到期；已熟練、鎖回去的不再到期。單字卡另外要有進度才會到期（見 cardState.ts）。 */
export function isDue(state: ReviewState | undefined, today: string): boolean {
  return !state || (!state.mastered && !state.locked && state.dueDate <= today)
}

/**
 * 鎖回去或解鎖一張卡。鎖回去：排程保留，加上 locked（沒有進度就不用存）。
 * 解鎖：拿掉 locked 接著原本的排程（逾期照算）；從沒有進度的卡從頭開始、今天到期。
 */
export function setLocked(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  locked: boolean,
  now: Date = new Date(),
): ReviewState | undefined {
  if (locked) return previous ? { ...previous, locked: true } : undefined
  if (!previous) return { ...item, easeFactor: INITIAL_EASE, intervalDays: 0, repetitions: 0, dueDate: toDateString(now) }
  const { locked: _l, ...rest } = previous
  return rest
}
