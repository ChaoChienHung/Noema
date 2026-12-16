/**
 * 刪除一個詞：詞、它所有的詞義、連到這些詞義的關係（不論存在哪個詞檔）、這些詞義的複習進度，
 * 以及題目、文章、練習紀錄裡指向它們的 senseIds（那只是「跟哪些詞有關」，拿掉不影響題目本身）。
 * 先算影響（給確認畫面），再套用；伺服器寫入前一樣做參照檢查。
 */
import type { ContentData, PracticeSession, ReviewState } from './model.ts'

export interface LexemeDeletion {
  lexemeId: string
  form: string
  senseIds: string[]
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
  impact: LexemeDeletion
}

const without = (ids: ReadonlySet<string>) => (list: string[]) => list.filter((id) => !ids.has(id))

export function deleteLexeme(
  content: ContentData,
  progress: ReviewState[],
  practiceSessions: PracticeSession[],
  lexemeId: string,
): DeletionResult | undefined {
  const lexeme = content.lexemes.find((l) => l.id === lexemeId)
  if (!lexeme) return undefined
  const senseIds = new Set(content.senses.filter((s) => s.lexemeId === lexemeId).map((s) => s.id))
  const touches = (list: string[]) => list.some((id) => senseIds.has(id))
  const strip = without(senseIds)

  const relations = content.relations.filter((r) => !senseIds.has(r.from) && !senseIds.has(r.to))
  const states = progress.filter((s) => !(s.itemType === 'sense' && senseIds.has(s.itemId)))

  const impact: LexemeDeletion = {
    lexemeId,
    form: lexeme.form,
    senseIds: [...senseIds],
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
      lexemes: content.lexemes.filter((l) => l.id !== lexemeId),
      senses: content.senses.filter((s) => !senseIds.has(s.id)),
      relations,
      questions: content.questions.map((q) => (touches(q.senseIds) ? { ...q, senseIds: strip(q.senseIds) } : q)),
      passages: content.passages.map((p) => (touches(p.senseIds) ? { ...p, senseIds: strip(p.senseIds) } : p)),
    },
    progress: states,
    practiceSessions: practiceSessions.map((s) => (touches(s.senseIds) ? { ...s, senseIds: strip(s.senseIds) } : s)),
  }
}
