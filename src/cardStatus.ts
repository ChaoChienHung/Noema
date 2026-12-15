/**
 * 複習卡的狀態（詞庫的單字卡與內容頁的字母／題目卡共用）。
 * 一個詞義、一個字母、一道題目各是一張卡；進度存在 progress/review-states.json。
 */
import { reviewKey } from '../shared/exchange.ts'
import type { ReviewState } from '../shared/model.ts'
import { isDue } from '../shared/srs.ts'

export type CardStatus = 'new' | 'learning' | 'mastered'

export const STATUS_LABELS: Record<CardStatus, string> = { new: '還沒學', learning: '學習中', mastered: '已熟練' }

export function statusOf(state: ReviewState | undefined): CardStatus {
  return !state ? 'new' : state.mastered ? 'mastered' : 'learning'
}

/** 鎖住（缺資料）的卡不算到期 */
export function dueOf(state: ReviewState | undefined, today: string, locked = false): boolean {
  return !!state && !locked && isDue(state, today)
}

/** 下次複習的說明；還沒學時是空字串。 */
export function nextReviewLabel(state: ReviewState | undefined, today: string, locked = false): string {
  if (locked) return '補齊後才會複習'
  if (!state) return ''
  if (state.mastered) return '不再複習'
  if (state.dueDate <= today) return '今天'
  return `${state.dueDate}（間隔 ${state.intervalDays} 天）`
}

export function progressMap(progress: ReviewState[]): Map<string, ReviewState> {
  return new Map(progress.map((s) => [reviewKey(s), s]))
}

export const senseKey = (senseId: string) => reviewKey({ itemType: 'sense', itemId: senseId })
