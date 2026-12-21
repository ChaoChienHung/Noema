/**
 * 刪除題目：題目檔與它的複習進度一起刪。題目沒有被其他內容以 ID 參照
 * （集數、文章是題目自己記 episodeId／passageId），所以文章與集數保留不動；複習紀錄（log）是歷史，不改。
 * 刪除沒有對應的匯入語意，所以另開入口；先算影響（給確認畫面），再套用。
 */
import type { ContentData, ReviewState } from './model.ts'

export interface QuestionsDeletion {
  questionIds: string[]
  /** 會一起刪掉的複習進度數 */
  reviewStates: number
}

export interface QuestionsDeletionResult {
  content: ContentData
  progress: ReviewState[]
  impact: QuestionsDeletion
}

/** 找不到任何一個 ID 就回傳 undefined（整批不刪）。 */
export function deleteQuestions(content: ContentData, progress: ReviewState[], questionIds: readonly string[]): QuestionsDeletionResult | undefined {
  const ids = new Set(questionIds)
  if (!ids.size || [...ids].some((id) => !content.questions.some((q) => q.id === id))) return undefined
  const states = progress.filter((s) => !(s.itemType === 'question' && ids.has(s.itemId)))
  return {
    impact: { questionIds: [...ids], reviewStates: progress.length - states.length },
    content: { ...content, questions: content.questions.filter((q) => !ids.has(q.id)) },
    progress: states,
  }
}
