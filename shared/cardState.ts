/**
 * 一張卡的狀態，從進度與內容推導，不另外存。單字卡（一個詞義）與字母卡用同一套（字母是另一種單字卡，沒有缺資料）。規則見 docs/specs/data-model-spec.md〈字卡與 SRS〉。
 * 順序是 已鎖定 → 就緒 → 學習中 → 已熟練：
 * - 已熟練：進度標了 mastered（不論缺不缺資料，都不再複習）。
 * - 已鎖定（缺資料）：缺系統語言定義，不能用；補齊後變就緒（有進度的接著原本的排程）。
 * - 已鎖定（鎖回去）：進度標了 locked，手動暫停、排程保留；解鎖後接著複習。
 * - 就緒：資料齊了、還沒有進度；可以用，但要「加入複習」才會排程。
 * - 學習中：其他，照 SM-2 排程複習。
 */
import type { ReviewState } from './model.ts'

export type CardState = 'locked' | 'ready' | 'learning' | 'mastered'
export type LockReason = 'missing' | 'paused'

export function senseCardState(state: ReviewState | undefined, missing = false): { status: CardState; reason?: LockReason } {
  if (state?.mastered) return { status: 'mastered' }
  if (missing) return { status: 'locked', reason: 'missing' }
  if (state?.locked) return { status: 'locked', reason: 'paused' }
  if (!state) return { status: 'ready' }
  return { status: 'learning' }
}

/** 字母卡：同一套三個狀態，沒有缺資料 */
export const symbolCardState = (state: ReviewState | undefined) => senseCardState(state, false)
