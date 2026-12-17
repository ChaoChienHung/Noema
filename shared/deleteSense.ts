/**
 * 刪除一個意思（詞義）：卡庫所有操作的單位都是意思（作者決定，2026-12-17），刪除也是。
 * 一起刪的有：連到它的關係（不論存在哪個詞檔）、它的複習進度；題目、文章、練習紀錄裡指向它的 senseIds 拿掉
 * （那只是「跟哪些詞有關」，題目本身保留）。它是詞的最後一個意思時，詞也一起刪。
 * 先算影響（給確認畫面），再套用；伺服器寫入前一樣做參照檢查。
 */
import type { ContentData, PracticeSession, ReviewState } from './model.ts'

export interface SenseDeletion {
  senseId: string
  lexemeId: string
  /** 詞的寫法，給確認畫面用 */
  form: string
  /** 刪掉之後詞沒有其他意思，詞也一起刪 */
  lexemeDeleted: boolean
  /** 會一起刪掉的關係數 */
  relations: number
  /** 會一起刪掉的複習進度數 */
  reviewStates: number
  /** 會拿掉 senseIds 參照的題目、文章、練習紀錄（題目本身保留） */
  questions: number
  passages: number
  practiceSessions: number
}

export interface DeletionResult {
  content: ContentData
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  impact: SenseDeletion
}

export function deleteSense(
  content: ContentData,
  progress: ReviewState[],
  practiceSessions: PracticeSession[],
  senseId: string,
): DeletionResult | undefined {
  const sense = content.senses.find((s) => s.id === senseId)
  const lexeme = sense && content.lexemes.find((l) => l.id === sense.lexemeId)
  if (!sense || !lexeme) return undefined
  const lexemeDeleted = !content.senses.some((s) => s.lexemeId === lexeme.id && s.id !== senseId)
  const touches = (list: string[]) => list.includes(senseId)
  const strip = (list: string[]) => list.filter((id) => id !== senseId)

  const relations = content.relations.filter((r) => r.from !== senseId && r.to !== senseId)
  const states = progress.filter((s) => !(s.itemType === 'sense' && s.itemId === senseId))

  const impact: SenseDeletion = {
    senseId,
    lexemeId: lexeme.id,
    form: lexeme.form,
    lexemeDeleted,
    relations: content.relations.length - relations.length,
    reviewStates: progress.length - states.length,
    questions: content.questions.filter((q) => touches(q.senseIds)).length,
    passages: content.passages.filter((p) => touches(p.senseIds)).length,
    practiceSessions: practiceSessions.filter((s) => touches(s.senseIds)).length,
  }

  return {
    impact,
    content: {
      ...content,
      lexemes: lexemeDeleted ? content.lexemes.filter((l) => l.id !== lexeme.id) : content.lexemes,
      senses: content.senses.filter((s) => s.id !== senseId),
      relations,
      questions: content.questions.map((q) => (touches(q.senseIds) ? { ...q, senseIds: strip(q.senseIds) } : q)),
      passages: content.passages.map((p) => (touches(p.senseIds) ? { ...p, senseIds: strip(p.senseIds) } : p)),
    },
    progress: states,
    practiceSessions: practiceSessions.map((s) => (touches(s.senseIds) ? { ...s, senseIds: strip(s.senseIds) } : s)),
  }
}

/** 一次刪好幾個意思的影響（卡庫批次刪除的確認畫面）；同一條關係、同一題只算一次 */
export interface SensesDeletion {
  senseIds: string[]
  /** 意思全被刪光、所以整個詞一起刪的詞數 */
  lexemesDeleted: number
  relations: number
  reviewStates: number
  questions: number
  passages: number
  practiceSessions: number
}

export interface SensesDeletionResult extends Omit<DeletionResult, 'impact'> {
  impact: SensesDeletion
}

/** 一次刪好幾個意思：規則和 deleteSense 一樣，只寫入一次。找不到的 ID 回傳 undefined（整批不刪）。 */
export function deleteSenses(
  content: ContentData,
  progress: ReviewState[],
  practiceSessions: PracticeSession[],
  senseIds: readonly string[],
): SensesDeletionResult | undefined {
  const ids = new Set(senseIds)
  if (!ids.size || [...ids].some((id) => !content.senses.some((s) => s.id === id))) return undefined
  const senses = content.senses.filter((s) => !ids.has(s.id))
  const alive = new Set(senses.map((s) => s.lexemeId))
  const lexemes = content.lexemes.filter((l) => alive.has(l.id))
  const touches = (list: string[]) => list.some((id) => ids.has(id))
  const strip = (list: string[]) => list.filter((id) => !ids.has(id))
  const relations = content.relations.filter((r) => !ids.has(r.from) && !ids.has(r.to))
  const states = progress.filter((s) => !(s.itemType === 'sense' && ids.has(s.itemId)))
  return {
    impact: {
      senseIds: [...ids],
      lexemesDeleted: content.lexemes.length - lexemes.length,
      relations: content.relations.length - relations.length,
      reviewStates: progress.length - states.length,
      questions: content.questions.filter((q) => touches(q.senseIds)).length,
      passages: content.passages.filter((p) => touches(p.senseIds)).length,
      practiceSessions: practiceSessions.filter((s) => touches(s.senseIds)).length,
    },
    content: {
      ...content,
      lexemes,
      senses,
      relations,
      questions: content.questions.map((q) => (touches(q.senseIds) ? { ...q, senseIds: strip(q.senseIds) } : q)),
      passages: content.passages.map((p) => (touches(p.senseIds) ? { ...p, senseIds: strip(p.senseIds) } : p)),
    },
    progress: states,
    practiceSessions: practiceSessions.map((s) => (touches(s.senseIds) ? { ...s, senseIds: strip(s.senseIds) } : s)),
  }
}
