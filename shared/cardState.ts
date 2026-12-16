/**
 * 一張卡的狀態，從進度與內容推導，不另外存。單字卡（一個詞義）與字母卡用同一套（字母是另一種單字卡，沒有缺資料）。規則見 docs/specs/data-model-spec.md〈字卡與 SRS〉。
 * - 已熟練：進度標了 mastered（不論缺不缺資料，都不再複習）。
 * - 已鎖定（缺資料）：缺系統語言定義；學習中的卡缺資料時進度凍結，補齊後接著用。
 * - 已鎖定（未啟用）：沒有進度（還沒解鎖），或進度標了 locked（手動鎖回去，排程保留）。
 * - 學習中：其他，照 SM-2 排程複習。
 */
import type { ReviewState } from './model.ts'

export type CardState = 'locked' | 'learning' | 'mastered'
export type LockReason = 'inactive' | 'missing'

export function senseCardState(state: ReviewState | undefined, missing = false): { status: CardState; reason?: LockReason } {
  if (state?.mastered) return { status: 'mastered' }
  if (missing) return { status: 'locked', reason: 'missing' }
  if (!state || state.locked) return { status: 'locked', reason: 'inactive' }
  return { status: 'learning' }
}

/** 字母卡：同一套三個狀態，沒有缺資料 */
export const symbolCardState = (state: ReviewState | undefined) => senseCardState(state, false)
