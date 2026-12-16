/**
 * 複習卡的狀態（詞庫的單字卡與內容頁的字母／題目卡共用）。
 * 一個詞義、一個字母、一道題目各是一張卡；進度存在 progress/review-states.json。
 */
import { reviewKey } from '../shared/exchange.ts'
import type { ReviewState } from '../shared/model.ts'
import { senseCardState, type CardState } from '../shared/cardState.ts'
import { isDue } from '../shared/srs.ts'

export type CardStatus = 'new' | 'learning' | 'mastered'

export const STATUS_LABELS: Record<CardStatus, string> = { new: '還沒學', learning: '學習中', mastered: '已熟練' }

/** 單字卡（卡庫）的四個狀態，見 shared/cardState.ts */
export const CARD_STATE_LABELS: Record<CardState, string> = { locked: '已鎖定', ready: '就緒', learning: '學習中', mastered: '已熟練' }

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

/** 到期日的短說明：今天、明天，或 M/D */
function dueShort(dueDate: string, today: string): string {
  if (dueDate <= today) return '今天到期'
  const tomorrow = new Date(`${today}T00:00:00`)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const t = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  if (dueDate === t) return '明天到期'
  const [, m, d] = dueDate.split('-')
  return `${Number(m)}/${Number(d)} 到期`
}

/**
 * 一個詞所有單字卡的摘要，例：「2 張卡：1 張學習中（明天到期）、1 張已熟練」。
 * 每張卡給它的進度與是否缺資料（缺系統語言的定義）；狀態依 shared/cardState.ts。
 */
export function wordCardSummary(cards: { state?: ReviewState; locked: boolean }[], today: string): string {
  const status = (c: { state?: ReviewState; locked: boolean }) => senseCardState(c.state, c.locked).status
  const learning = cards.filter((c) => status(c) === 'learning')
  const parts: string[] = []
  if (learning.length) {
    const next = learning.map((c) => c.state!.dueDate).sort()[0]
    parts.push(`${learning.length} 張學習中（${dueShort(next, today)}）`)
  }
  const mastered = cards.filter((c) => status(c) === 'mastered').length
  if (mastered) parts.push(`${mastered} 張已熟練`)
  const ready = cards.filter((c) => status(c) === 'ready').length
  if (ready) parts.push(`${ready} 張就緒`)
  const locked = cards.filter((c) => status(c) === 'locked').length
  if (locked) parts.push(`${locked} 張已鎖定`)
  return `${cards.length} 張卡：${parts.join('、')}`
}
