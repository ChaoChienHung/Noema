/**
 * 新增單字、補資料、建立關係時共用的小工具：組出要送進一般匯入流程的資料。
 * 一律走 /api/import（驗證 → 合併 → 參照檢查），不另開寫入入口。
 */
import type { ContentGraph } from '../shared/graph.ts'
import type { RelationType } from '../shared/model.ts'

export interface Draft {
  concepts: { id: string; tags?: string[] }[]
  lexemes: { id: string; lang: string; form: string; pronunciation?: string }[]
  senses: { id: string; lexemeId: string; conceptId: string; definition?: string; examples: { text: string }[] }[]
  relations: { from: string; type: RelationType; to: string }[]
}

export const emptyDraft = (): Draft => ({ concepts: [], lexemes: [], senses: [], relations: [] })

export const newConceptId = () => `concept.user.${crypto.randomUUID()}`

/**
 * 把某語言的詞接到概念上。同一語言已經有寫法相同的詞時沿用它（一詞多義），否則建立新詞。
 * 這個詞已經接在這個概念上時什麼都不加，回傳 false。
 */
export function attachWord(
  graph: ContentGraph,
  draft: Draft,
  conceptId: string,
  lang: string,
  form: string,
  extra: { pronunciation?: string; definition?: string; example?: string } = {},
): boolean {
  const text = form.trim()
  if (!text) return false
  const existing =
    graph.lexemesByForm(lang, text)[0] ??
    draft.lexemes.find((l) => l.lang === lang && l.form.toLowerCase() === text.toLowerCase())
  if (existing && graph.wordsFor(conceptId, lang).some((w) => w.lexeme.id === existing.id)) return false
  const lexemeId = existing?.id ?? `lex.${lang}.${crypto.randomUUID()}`
  if (!existing) {
    draft.lexemes.push({
      id: lexemeId,
      lang,
      form: text,
      ...(extra.pronunciation?.trim() ? { pronunciation: extra.pronunciation.trim() } : {}),
    })
  }
  draft.senses.push({
    id: `sense.${crypto.randomUUID()}`,
    lexemeId,
    conceptId,
    ...(extra.definition?.trim() ? { definition: extra.definition.trim() } : {}),
    examples: extra.example?.trim() ? [{ text: extra.example.trim() }] : [],
  })
  return true
}

export function toExchangeFile(draft: Draft) {
  return { format: 'noema', version: 1, ...draft }
}
