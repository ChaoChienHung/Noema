/**
 * 一張卡的狀態，從進度與內容推導，不另外存。單字卡（一個詞義）與字母卡用同一套（字母是另一種單字卡，沒有缺資料）。規則見 docs/specs/data-model-spec.md〈字卡與複習〉。
 * - 已鎖定：缺系統語言定義，不能用；補齊後回到原本的狀態（有進度的接著原本的排程）。
 * - 封存：還沒加入複習（沒有進度），或手動封存（進度標了 archived，排程保留）；取消封存就進複習。
 * - 複習中：其他，照 FSRS 排程複習。
 * 「已熟練」不是狀態，是熟練度 0–6 的最後一階（shared/srs.ts 的 masteryOf），不影響排程。
 */
import type { ReviewState } from './model.ts'

export type CardState = 'locked' | 'archived' | 'reviewing'

export function senseCardState(state: ReviewState | undefined, missing = false): CardState {
  if (missing) return 'locked'
  if (!state || state.archived) return 'archived'
  return 'reviewing'
}

/** 字母卡：同一套狀態，沒有缺資料 */
export const symbolCardState = (state: ReviewState | undefined) => senseCardState(state, false)
