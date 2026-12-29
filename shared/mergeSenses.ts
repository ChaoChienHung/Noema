/**
 * 合併同一個詞的兩個意思（作者 2026-12-19 定案）：在要拿掉的意思上選要留下的意思。
 * - 留下的意思保留自己的 ID、進度與單值欄位；留下那邊是空的欄位才用拿掉那邊的值
 *   （definitionTranslations、noteTranslations 以語言為單位補：留下那邊沒有的語言才補）。
 * - 關係、搭配詞、例句、標籤合併並去重；關係改指向留下的意思，自己連自己的拿掉。
 * - 題目、文章、練習紀錄的 senseIds 改指向留下的意思（去重）；拿掉的意思的複習進度刪掉，留下的不動。
 * - 這個詞的 agent 檢查回報裡，指向拿掉的意思的建議刪掉（欄位與例句位置已經對不上）。
 * 先算影響（給確認畫面），再套用；伺服器寫入前一樣做參照檢查。跨詞合併見 shared/mergeLexemes.ts。
 */
import { normalizeRelation, entityKey, senseSchema, type ContentData, type PracticeSession, type ReviewReport, type ReviewState, type Sense } from './model.ts'
import { senseIdsOf, withSenseIds } from './questionLinks.ts'

export interface SenseMerge {
  /** 拿掉的意思 */
  sourceId: string
  /** 留下的意思 */
  targetId: string
  lexemeId: string
  form: string
  /** 留下那邊是空的、用拿掉那邊補上的欄位（definitionTranslations.en 這種寫法表示補了一個語言） */
  filled: string[]
  /** 拿掉的意思帶過來、合併後新增的關係、搭配詞、例句、標籤數（去重後） */
  relations: number
  collocations: number
  examples: number
  tags: number
  /** 改指向留下的意思的題目、文章、練習紀錄 */
  questions: number
  passages: number
  practiceSessions: number
  /** 刪掉的複習進度（拿掉的意思的） */
  reviewStates: number
  /** 刪掉的檢查建議 */
  findings: number
}

export interface SenseMergeResult {
  content: ContentData
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  /** 這個詞合併後的檢查回報；有變動時才有值，null 代表回報刪光了 */
  report?: ReviewReport | null
  impact: SenseMerge
}

export type SenseMergeError = 'missing' | 'same' | 'lexeme'

const SINGLE_FIELDS = ['definition', 'note', 'pronunciation', 'partOfSpeech', 'register'] as const
const RECORD_FIELDS = ['definitionTranslations', 'noteTranslations'] as const

export function mergeSenses(
  content: ContentData,
  progress: readonly ReviewState[],
  practiceSessions: readonly PracticeSession[],
  reviews: readonly ReviewReport[],
  sourceId: string,
  targetId: string,
  now = new Date().toISOString(),
): SenseMergeResult | SenseMergeError {
  if (sourceId === targetId) return 'same'
  const source = content.senses.find((s) => s.id === sourceId)
  const target = content.senses.find((s) => s.id === targetId)
  const lexeme = target && content.lexemes.find((l) => l.id === target.lexemeId)
  if (!source || !target || !lexeme) return 'missing'
  if (source.lexemeId !== target.lexemeId) return 'lexeme'

  // 單值欄位：留下那邊空的才補
  const merged: Sense = { ...target }
  const filled: string[] = []
  for (const field of SINGLE_FIELDS) {
    if (merged[field] === undefined && source[field] !== undefined) {
      ;(merged as Record<string, unknown>)[field] = source[field]
      filled.push(field)
    }
  }
  for (const field of RECORD_FIELDS) {
    const add = Object.entries(source[field] ?? {}).filter(([lang]) => !(lang in (target[field] ?? {})))
    if (!add.length) continue
    merged[field] = { ...target[field], ...Object.fromEntries(add) }
    filled.push(...add.map(([lang]) => `${field}.${lang}`))
  }

  // 清單欄位：合併並去重（留下那邊的排前面）
  const collocations = [...new Set([...(target.collocations ?? []), ...(source.collocations ?? [])])]
  if (collocations.length) merged.collocations = collocations
  const examples = [...target.examples]
  for (const ex of source.examples) {
    const i = examples.findIndex((e) => e.text === ex.text)
    if (i < 0) examples.push(ex)
    else if (ex.translations) {
      // 同一句：補上留下那邊沒有的翻譯語言
      const translations = { ...ex.translations, ...examples[i].translations }
      examples[i] = { ...examples[i], translations }
    }
  }
  merged.examples = examples
  merged.tags = [...new Set([...target.tags, ...source.tags])]
  // 欄位照 schema 的順序寫出，補上的欄位不會排到最後（詞檔的 diff 才穩定）
  const kept = Object.fromEntries(
    Object.keys(senseSchema.shape)
      .filter((k) => merged[k as keyof Sense] !== undefined)
      .map((k) => [k, merged[k as keyof Sense]]),
  ) as Sense

  // 關係：改指向留下的意思，去掉自己連自己與重複
  const redirect = (id: string) => (id === sourceId ? targetId : id)
  const seen = new Set<string>()
  const relations = []
  for (const r of content.relations) {
    const next = normalizeRelation({ ...r, from: redirect(r.from), to: redirect(r.to) })
    if (next.from === next.to) continue
    const key = entityKey('relations', next)
    if (seen.has(key)) continue
    seen.add(key)
    relations.push(next)
  }
  const targetRelationsBefore = content.relations.filter((r) => r.from === targetId || r.to === targetId).length
  const targetRelationsAfter = relations.filter((r) => r.from === targetId || r.to === targetId).length

  const touches = (list: readonly string[]) => list.includes(sourceId)
  const repoint = (list: string[]) => [...new Set(list.map(redirect))]

  const states = progress.filter((s) => !(s.itemType === 'sense' && s.itemId === sourceId))

  const report = reviews.find((r) => r.lexemeId === lexeme.id)
  const keptFindings = report?.findings.filter((f) => f.senseId !== sourceId && f.relation?.to !== sourceId) ?? []
  const droppedFindings = (report?.findings.length ?? 0) - keptFindings.length

  const impact: SenseMerge = {
    sourceId,
    targetId,
    lexemeId: lexeme.id,
    form: lexeme.form,
    filled,
    relations: targetRelationsAfter - targetRelationsBefore,
    collocations: collocations.length - (target.collocations?.length ?? 0),
    examples: examples.length - target.examples.length,
    tags: kept.tags.length - target.tags.length,
    questions: content.questions.filter((q) => touches(senseIdsOf(q))).length,
    passages: content.passages.filter((p) => touches(p.senseIds)).length,
    practiceSessions: practiceSessions.filter((s) => touches(s.senseIds)).length,
    reviewStates: progress.length - states.length,
    findings: droppedFindings,
  }

  return {
    impact,
    content: {
      ...content,
      lexemes: content.lexemes.map((l) => (l.id === lexeme.id ? { ...l, updatedAt: now } : l)),
      senses: content.senses.filter((s) => s.id !== sourceId).map((s) => (s.id === targetId ? kept : s)),
      relations,
      questions: content.questions.map((q) => (touches(senseIdsOf(q)) ? withSenseIds(q, repoint(senseIdsOf(q))) : q)),
      passages: content.passages.map((p) => (touches(p.senseIds) ? { ...p, senseIds: repoint(p.senseIds) } : p)),
    },
    progress: states,
    practiceSessions: practiceSessions.map((s) => (touches(s.senseIds) ? { ...s, senseIds: repoint(s.senseIds) } : s)),
    ...(droppedFindings ? { report: keptFindings.length ? { ...report!, findings: keptFindings } : null } : {}),
  }
}
