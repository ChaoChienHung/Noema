/**
 * 合併兩個詞：來源詞的意思（卡）原封不動搬到目標詞底下，來源詞刪除。
 * 意思的 ID 不變，所以定義、例句、關係、題目連結與複習進度都跟著，不用改。
 * 目標詞保留寫法與讀音（沒有讀音時用來源的）；標籤合併。來源詞的 agent 檢查回報併進目標詞的回報。
 * 先算影響（給預覽），再套用；伺服器寫入前一樣做參照檢查。設計見 docs/design/card-library-design.md〈合併兩個詞〉。
 */
import type { ContentData, ReviewReport, ReviewState } from './model.ts'

export interface LexemeMerge {
  sourceId: string
  targetId: string
  sourceForm: string
  targetForm: string
  /** 搬過去的意思 */
  senseIds: string[]
  /** 目標詞原本就有的意思數 */
  targetSenses: number
  /** 搬過去的意思帶著的關係、題目、複習進度 */
  relations: number
  questions: number
  reviewStates: number
  /** 併進目標詞的檢查建議數 */
  findings: number
}

export interface MergeResult {
  content: ContentData
  impact: LexemeMerge
  /** 目標詞合併後的檢查回報（沒有就是 undefined）；來源詞的回報要刪掉 */
  targetReport?: ReviewReport
}

export type MergeError = 'missing' | 'same' | 'lang'

export function mergeLexemes(
  content: ContentData,
  progress: readonly ReviewState[],
  reviews: readonly ReviewReport[],
  sourceId: string,
  targetId: string,
  now = new Date().toISOString(),
): MergeResult | MergeError {
  if (sourceId === targetId) return 'same'
  const source = content.lexemes.find((l) => l.id === sourceId)
  const target = content.lexemes.find((l) => l.id === targetId)
  if (!source || !target) return 'missing'
  if (source.lang !== target.lang) return 'lang'

  const moving = content.senses.filter((s) => s.lexemeId === sourceId)
  const senseIds = new Set(moving.map((s) => s.id))
  const touches = (list: readonly string[]) => list.some((id) => senseIds.has(id))
  const sourceReport = reviews.find((r) => r.lexemeId === sourceId)
  const targetReport = reviews.find((r) => r.lexemeId === targetId)

  const impact: LexemeMerge = {
    sourceId,
    targetId,
    sourceForm: source.form,
    targetForm: target.form,
    senseIds: [...senseIds],
    targetSenses: content.senses.filter((s) => s.lexemeId === targetId).length,
    relations: content.relations.filter((r) => senseIds.has(r.from) || senseIds.has(r.to)).length,
    questions: content.questions.filter((q) => touches(q.senseIds)).length,
    reviewStates: progress.filter((s) => s.itemType === 'sense' && senseIds.has(s.itemId)).length,
    findings: sourceReport?.findings.length ?? 0,
  }

  const merged = {
    ...target,
    pronunciation: target.pronunciation ?? source.pronunciation,
    langData: source.langData || target.langData ? { ...source.langData, ...target.langData } : undefined,
    tags: [...new Set([...target.tags, ...source.tags])],
    updatedAt: now,
  }
  if (merged.langData === undefined) delete merged.langData
  if (merged.pronunciation === undefined) delete merged.pronunciation

  // 搬過去的意思排在目標詞原有的意思後面（編號 ①② 不變，新的接在後面）
  // 兩個詞讀音不同時，搬過去的意思帶著原本的讀音（例：exploit 動詞與名詞重音不同）
  const keepPron = source.pronunciation && merged.pronunciation !== source.pronunciation ? source.pronunciation : undefined
  const senses = [
    ...content.senses.filter((s) => !senseIds.has(s.id)),
    ...moving.map((s) => ({ ...s, lexemeId: targetId, ...(keepPron && !s.pronunciation ? { pronunciation: keepPron } : {}) })),
  ]

  const findings = [...(targetReport?.findings ?? []), ...(sourceReport?.findings ?? [])]
  return {
    impact,
    content: {
      ...content,
      lexemes: content.lexemes.filter((l) => l.id !== sourceId).map((l) => (l.id === targetId ? merged : l)),
      senses,
    },
    targetReport: findings.length
      ? {
          lexemeId: targetId,
          checkedAt: targetReport?.checkedAt ?? sourceReport!.checkedAt,
          ...((targetReport?.by ?? sourceReport?.by) ? { by: targetReport?.by ?? sourceReport?.by } : {}),
          findings,
        }
      : undefined,
  }
}
