/**
 * 套用 agent 檢查回報的一筆建議（review/<lexemeId>.json）：回傳改好的整份內容，交給參照檢查與寫入。
 * 只改建議指到的那個欄位；找不到對象（卡已經改過或刪掉）時回報原因，不猜。
 * 規則見 docs/design/vault-quarantine-design.md〈agent 檢查卡片〉。
 */
import { withNoteIn } from './graph.ts'
import { entityKey, normalizeRelation, type ContentData, type ReviewFinding, type SenseRelation } from './model.ts'

export type ApplyResult = { ok: true; content: ContentData } | { ok: false; message: string }

/** 這筆建議能不能直接套用（other、沒有建議內容的只能人工處理）。 */
export function canApply(f: ReviewFinding): boolean {
  if (f.field === 'other') return false
  if (f.field === 'relation') return f.relation !== undefined
  return f.suggestion !== undefined
}

export function applyFinding(content: ContentData, f: ReviewFinding): ApplyResult {
  if (!canApply(f)) return { ok: false, message: '這筆建議要自己修改' }
  const sense = content.senses.find((s) => s.id === f.senseId)
  if (!sense) return { ok: false, message: `找不到意思 ${f.senseId}，可能已經刪掉` }
  const value = f.suggestion?.trim() || undefined
  const lexeme = content.lexemes.find((l) => l.id === sense.lexemeId)
  if (!lexeme) return { ok: false, message: `找不到意思 ${f.senseId} 的詞` }
  let next = structuredClone(sense)

  switch (f.field) {
    case 'definition':
      next.definition = value
      break
    case 'definitionTranslation': {
      const map = { ...next.definitionTranslations }
      if (value) map[f.lang!] = value
      else delete map[f.lang!]
      next.definitionTranslations = Object.keys(map).length ? map : undefined
      break
    }
    case 'note':
      // 指定語言時改那個語言的版本（noteTranslations），沒指定是原文的 note
      next = withNoteIn({ lexeme, sense: next }, f.lang ?? lexeme.lang, value)
      break
    case 'example':
    case 'exampleTranslation': {
      const ex = next.examples[f.index!]
      if (!ex) return { ok: false, message: `第 ${f.index! + 1} 個例句不存在，可能已經改過` }
      if (f.field === 'example') {
        if (value) ex.text = value
        else next.examples.splice(f.index!, 1)
      } else {
        const map = { ...ex.translations }
        if (value) map[f.lang!] = value
        else delete map[f.lang!]
        ex.translations = Object.keys(map).length ? map : undefined
      }
      break
    }
    case 'relation':
      return applyRelation(content, sense.id, f.relation!)
  }
  return { ok: true, content: { ...content, senses: content.senses.map((s) => (s.id === sense.id ? next : s)) } }
}

function applyRelation(content: ContentData, from: string, r: NonNullable<ReviewFinding['relation']>): ApplyResult {
  const target: SenseRelation = normalizeRelation({ from, to: r.to, type: r.type })
  const key = entityKey('relations', target)
  const exists = content.relations.some((x) => entityKey('relations', x) === key)
  const without = content.relations.filter((x) => entityKey('relations', x) !== key)
  if (r.action === 'add') {
    if (exists) return { ok: false, message: '這條關係已經有了' }
    if (!content.senses.some((s) => s.id === r.to)) return { ok: false, message: `找不到另一端的意思 ${r.to}` }
    return { ok: true, content: { ...content, relations: [...content.relations, target] } }
  }
  if (!exists) return { ok: false, message: '這條關係已經不在了' }
  if (r.action === 'remove') return { ok: true, content: { ...content, relations: without } }
  const retyped = normalizeRelation({ from, to: r.to, type: r.newType! })
  if (without.some((x) => entityKey('relations', x) === entityKey('relations', retyped))) {
    return { ok: true, content: { ...content, relations: without } }
  }
  return { ok: true, content: { ...content, relations: [...without, retyped] } }
}
