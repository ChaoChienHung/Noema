/**
 * 複習排程（FSRS，公式在 fsrs.ts）。純函式：輸入舊狀態與評分，輸出新狀態，不碰儲存。
 */
import type { ReviewState } from './model.ts'
import { defineMessages } from './i18n.ts'
import {
  initMemory,
  intervalDays,
  MASTERY_DEFAULT_STABILITY,
  masteryLevel,
  MAX_MASTERY_LEVEL,
  nextMemory,
  type Grade,
} from './fsrs.ts'

export { MASTERY_DEFAULT_STABILITY, MAX_MASTERY_LEVEL, type Grade } from './fsrs.ts'

/** 四個評分按鈕（名稱在 GRADE_LABELS，跟著介面語言） */
export const GRADE_BUTTONS: readonly Grade[] = [1, 2, 3, 4]

export const GRADE_LABELS = defineMessages<Record<Grade, string>>({
  'zh-Hant': { 1: '忘了', 2: '困難', 3: '記得', 4: '簡單' },
  en: { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' },
})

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

/** 兩個 YYYY-MM-DD 之間差幾天（b − a） */
export function daysBetween(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000)
}

/**
 * 下次複習的基準日：scheduled 用原訂的到期日（逾期很久才複習，下次不會因為拖延被往後推），
 * actual 用實際複習的那天。第一次複習沒有原訂日，一律用今天。使用者設定，見 src/settings.ts。
 */
export const REVIEW_ANCHORS = ['scheduled', 'actual'] as const
export type ReviewAnchor = (typeof REVIEW_ANCHORS)[number]

/** 新加入複習的卡：還沒有記憶狀態，今天到期 */
/** 讀的進度重算時，說的熟練度照留 */
function keepSpeaking(previous: ReviewState | undefined): Pick<ReviewState, 'speaking'> {
  return previous?.speaking ? { speaking: previous.speaking } : {}
}

export function startState(item: Pick<ReviewState, 'itemType' | 'itemId'>, now: Date = new Date()): ReviewState {
  return { itemType: item.itemType, itemId: item.itemId, intervalDays: 0, reps: 0, dueDate: toDateString(now) }
}

/** 評分一次。距上次複習的天數用日曆天（同一天算 0，走 FSRS 的短期公式）。 */
export function review(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  grade: Grade,
  now: Date = new Date(),
  anchor: ReviewAnchor = 'scheduled',
): ReviewState {
  const today = toDateString(now)
  const memory =
    previous?.stability !== undefined && previous.difficulty !== undefined
      ? nextMemory(
          { stability: previous.stability, difficulty: previous.difficulty },
          previous.lastReviewedAt ? Math.max(0, daysBetween(toDateString(new Date(previous.lastReviewedAt)), today)) : 0,
          grade,
        )
      : initMemory(grade)
  const interval = intervalDays(memory.stability)
  return {
    itemType: item.itemType,
    itemId: item.itemId,
    ...memory,
    intervalDays: interval,
    reps: (previous?.reps ?? 0) + 1,
    dueDate: nextDueDate(previous, interval, today, anchor),
    lastReviewedAt: now.toISOString(),
    ...keepSpeaking(previous),
  }
}

/**
 * 依下次複習日決定要不要更新（字卡、題目、閱讀、實戰共用；作者 2026-12-27）：
 * - 到期（或還沒評分過）：照常評分。
 * - 還沒到期、答對：不更新，回傳 undefined；短期內反覆練同一個詞不會拉高熟練度。
 * - 還沒到期、忘了：照樣評分，下次複習日只會提前，不會往後。
 */
export function reviewIfDue(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  grade: Grade,
  now: Date = new Date(),
  anchor: ReviewAnchor = 'scheduled',
): ReviewState | undefined {
  const early = isWaiting(previous, toDateString(now))
  if (early && grade > 1) return undefined
  const next = review(previous, item, grade, now, anchor)
  return early && previous!.dueDate < next.dueDate ? { ...next, dueDate: previous!.dueDate } : next
}

/** 評分過、下次複習日還沒到：答對不會更新 */
export function isWaiting(state: ReviewState | undefined, today: string): boolean {
  return !!state && (state.lastReviewedAt !== undefined || state.stability !== undefined) && state.dueDate > today
}

/** 基準日 + 間隔；用原訂日算出來不晚於今天時改成明天。 */
function nextDueDate(previous: ReviewState | undefined, interval: number, today: string, anchor: ReviewAnchor): string {
  const base = anchor === 'scheduled' && previous?.lastReviewedAt && previous.dueDate < today ? previous.dueDate : today
  const due = addDays(base, interval)
  return due > today ? due : addDays(today, 1)
}

/** 熟練度 0–6（6 = 已熟練）。只是標記，不影響排程；已熟練的卡照樣每 180 天複習一次。 */
export function masteryOf(state: ReviewState | undefined): number {
  return state?.stability !== undefined && state.difficulty !== undefined
    ? masteryLevel({ stability: state.stability, difficulty: state.difficulty })
    : 0
}

/** 沒有狀態的項目（從未複習）視為今天到期；封存的不到期。單字卡另外要有進度才會到期（見 cardState.ts）。 */
export function isDue(state: ReviewState | undefined, today: string): boolean {
  return !state || (!state.archived && state.dueDate <= today)
}

/**
 * 封存或取消封存。封存：排程保留，加上 archived（沒有進度的題目／字母也存一筆，才不會自動出題）。
 * 取消封存：拿掉 archived 接著原本的進度（逾期照算）；沒有進度的卡從頭開始、今天到期。
 */
export function setArchived(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  archived: boolean,
  now: Date = new Date(),
): ReviewState {
  if (archived) return { ...(previous ?? startState(item, now)), archived: true }
  if (!previous) return startState(item, now)
  const { archived: _a, ...rest } = previous
  return rest
}

/**
 * 手動調整熟練度（0–6）：設定該階的預設穩定度與下次到期日（Lv.1–6 分別是 1/3/10/30/90/180 天後）；
 * 0 回到未複習（今天到期）。調整後會進入複習中（若原本封存則解除封存）。
 */
export function setMasteryLevel(
  previous: ReviewState | undefined,
  item: Pick<ReviewState, 'itemType' | 'itemId'>,
  level: number,
  now: Date = new Date(),
): ReviewState {
  const clamped = Math.max(0, Math.min(MAX_MASTERY_LEVEL, Math.round(level)))
  if (clamped === 0) return { ...startState(item, now), ...keepSpeaking(previous) }
  const stability = MASTERY_DEFAULT_STABILITY[clamped - 1]
  const difficulty = previous?.difficulty ?? 5
  const interval = intervalDays(stability)
  const today = toDateString(now)
  return {
    itemType: item.itemType,
    itemId: item.itemId,
    stability,
    difficulty,
    intervalDays: interval,
    reps: Math.max(previous?.reps ?? 0, 1),
    dueDate: addDays(today, interval),
    lastReviewedAt: now.toISOString(),
    ...keepSpeaking(previous),
  }
}
