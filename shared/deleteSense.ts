/**
 * 刪除一個意思（詞義）：卡庫所有操作的單位都是意思（作者決定，2026-12-17），刪除也是。
 * 它的複習進度一起刪；題目、文章、練習紀錄裡指向它的 senseIds 拿掉（那只是「跟哪些詞有關」，題目本身保留）。
 * 它是詞的最後一個意思時，詞也一起刪，但關係留著（作者決定，2026-12-23）：改接到同語言、同拼法的未註冊詞
 * （shared/placeholders.ts），別張卡上仍看得到，標「未新增」；重新新增這個詞時自動接回來。
 * 詞還有其他意思時，刪掉的那個意思的關係才跟著刪：關係屬於那個意思，接到別的意思會錯。
 * 先算影響（給確認畫面），再套用；伺服器寫入前一樣做參照檢查。
 */
import type { ContentData, Lexeme, PracticeSession, ReviewState, Sense, SenseRelation } from './model.ts'
import { placeholderIds, unregisteredIds } from './placeholders.ts'
import { senseIdsOf, withSenseIds } from './questionLinks.ts'

export interface SenseDeletion {
  senseId: string
  lexemeId: string
  /** 詞的寫法，給確認畫面用 */
  form: string
  /** 刪掉之後詞沒有其他意思，詞也一起刪 */
  lexemeDeleted: boolean
  /** 會一起刪掉的關係數 */
  relations: number
  /** 留下來、改接到未註冊詞的關係數 */
  relationsKept: number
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
  const result = lexeme && deleteSenses(content, progress, practiceSessions, [senseId])
  if (!result) return undefined
  const { senseIds: _ids, lexemesDeleted, ...counts } = result.impact
  return { ...result, impact: { senseId, lexemeId: lexeme.id, form: lexeme.form, lexemeDeleted: lexemesDeleted > 0, ...counts } }
}

/** 一次刪好幾個意思的影響（卡庫批次刪除的確認畫面）；同一條關係、同一題只算一次 */
export interface SensesDeletion {
  senseIds: string[]
  /** 意思全被刪光、所以整個詞一起刪的詞數 */
  lexemesDeleted: number
  relations: number
  relationsKept: number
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
  const { relations, placeholders, kept, removed } = keepRelations(content, ids, alive)
  const states = progress.filter((s) => !(s.itemType === 'sense' && ids.has(s.itemId)))
  return {
    impact: {
      senseIds: [...ids],
      lexemesDeleted: content.lexemes.length - lexemes.length,
      relations: removed,
      relationsKept: kept,
      reviewStates: progress.length - states.length,
      questions: content.questions.filter((q) => touches(senseIdsOf(q))).length,
      passages: content.passages.filter((p) => touches(p.senseIds)).length,
      practiceSessions: practiceSessions.filter((s) => touches(s.senseIds)).length,
    },
    content: {
      ...content,
      lexemes: [...lexemes, ...placeholders.map((p) => p.lexeme)],
      senses: [...senses, ...placeholders.map((p) => p.sense)],
      relations,
      questions: content.questions.map((q) => (touches(senseIdsOf(q)) ? withSenseIds(q, strip(senseIdsOf(q))) : q)),
      passages: content.passages.map((p) => (touches(p.senseIds) ? { ...p, senseIds: strip(p.senseIds) } : p)),
    },
    progress: states,
    practiceSessions: practiceSessions.map((s) => (touches(s.senseIds) ? { ...s, senseIds: strip(s.senseIds) } : s)),
  }
}

/** 刪掉 ids 之後的關係：整個詞都刪掉的那一端，改接到同拼法的未註冊詞；規則見檔頭 */
function keepRelations(content: ContentData, ids: ReadonlySet<string>, aliveLexemes: ReadonlySet<string>) {
  const lexemes = new Map(content.lexemes.map((l) => [l.id, l]))
  const senses = new Map(content.senses.map((s) => [s.id, s]))
  const unregistered = unregisteredIds(content)
  const made = new Map<string, { lexeme: Lexeme; sense: Sense }>()
  /** 這一端刪掉之後要接到哪個意思；不能留就回傳 undefined */
  const endOf = (senseId: string): string | undefined => {
    if (!ids.has(senseId)) return senseId
    const sense = senses.get(senseId)
    const lexeme = sense && lexemes.get(sense.lexemeId)
    if (!lexeme || aliveLexemes.has(lexeme.id) || unregistered.has(lexeme.id)) return undefined
    const to = placeholderIds(lexeme.lang, lexeme.form)
    // 推出來的 id 已經有了（未註冊的詞，或補過內容的同拼法卡）就直接連，沒有才建
    if (made.has(to.senseId) || (senses.has(to.senseId) && !ids.has(to.senseId))) return to.senseId
    if (aliveLexemes.has(to.lexemeId)) return undefined
    made.set(to.senseId, {
      lexeme: { id: to.lexemeId, lang: lexeme.lang, form: lexeme.form.trim(), tags: [], createdAt: lexeme.createdAt, updatedAt: lexeme.updatedAt },
      sense: { id: to.senseId, lexemeId: to.lexemeId, examples: [], tags: [], source: sense.source },
    })
    return to.senseId
  }
  const key = (r: SenseRelation) => `${[r.from, r.to].sort().join('|')}|${r.type}`
  const relations = content.relations.filter((r) => !ids.has(r.from) && !ids.has(r.to))
  const seen = new Set(relations.map(key))
  let kept = 0
  let removed = 0
  for (const r of content.relations) {
    if (!ids.has(r.from) && !ids.has(r.to)) continue
    const from = endOf(r.from)
    const to = endOf(r.to)
    if (!from || !to || from === to) {
      removed++
      continue
    }
    kept++
    const next: SenseRelation = { ...r, from, to }
    if (seen.has(key(next))) continue
    seen.add(key(next))
    relations.push(next)
  }
  // 沒有任何關係的不用建
  const used = new Set(relations.flatMap((r) => [r.from, r.to]))
  return { relations, placeholders: [...made.values()].filter((p) => used.has(p.sense.id)), kept, removed }
}
