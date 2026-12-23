/**
 * 新增單字、補資料、建立關係時共用的小工具：組出要送進一般匯入流程的資料。
 * 一律走 /api/import（驗證 → 合併 → 參照檢查），不另開寫入入口。
 */
import { isPlaceholderId, placeholderIds } from '../shared/placeholders.ts'
import { relationTypeOf, type ContentGraph, type RelationKind } from '../shared/graph.ts'
import { EXCHANGE_VERSION, normalizeRelation, type PartOfSpeech, type RelationType, type Sense, type SOURCES } from '../shared/model.ts'

type Register = NonNullable<Sense['register']>

type Source = (typeof SOURCES)[number]

export interface Draft {
  lexemes: { id: string; lang: string; form: string; etymology?: string; tags?: string[] }[]
  senses: {
    id: string
    lexemeId: string
    definition?: string
    definitionTranslations?: Record<string, string>
    note?: string
    noteTranslations?: Record<string, string>
    partOfSpeech?: PartOfSpeech
    register?: Register
    pronunciation?: string
    collocations?: string[]
    examples: { text: string; translations?: Record<string, string> }[]
    tags?: string[]
    source: Source
  }[]
  relations: { from: string; type: RelationType; to: string }[]
}

export const emptyDraft = (): Draft => ({ lexemes: [], senses: [], relations: [] })

/**
 * 關係的另一端：現有的詞義，或當場新增的詞（新的詞義，還沒有定義，是一張已鎖定的卡），
 * 或待確認（卡庫有這個詞但有好幾個意思，先連上，之後由使用者選）。
 */
export type Target = { kind: 'existing'; senseId: string } | { kind: 'new' | 'unsure'; lang: string; form: string }

/**
 * 加一個新的詞義。同一語言已經有寫法相同的詞時接在它底下（一詞多義），否則建立新詞。
 * definitions 以語言代碼為鍵：和詞同語言的放進 definition，其他語言的放進 definitionTranslations。
 * notes（用法說明）同樣：和詞同語言的放進 note，其他語言的放進 noteTranslations。
 * 回傳新詞義的 ID；form 是空白時回傳 undefined。
 */
export function addSense(
  graph: ContentGraph,
  draft: Draft,
  lang: string,
  form: string,
  extra: {
    pronunciation?: string
    etymology?: string
    partOfSpeech?: PartOfSpeech
    register?: Register
    collocations?: string[]
    definitions?: Record<string, string>
    notes?: Record<string, string>
    example?: string
    /** 例句的翻譯：語言代碼 → 文字 */
    exampleTranslations?: Record<string, string>
    source?: Source
    tags?: string[]
  } = {},
): string | undefined {
  const text = form.trim()
  if (!text) return undefined
  // 同拼法的未註冊詞不算：新增它就是註冊一個新詞，存檔時連到未註冊詞的關係會接過來（shared/placeholders.ts）
  const existing =
    graph.lexemesByForm(lang, text).find((l) => !graph.isUnregistered(l.id)) ??
    draft.lexemes.find((l) => l.lang === lang && l.form.toLowerCase() === text.toLowerCase() && !isPlaceholderId(l.id))
  const lexemeId = existing?.id ?? `lex.${lang}.${crypto.randomUUID()}`
  if (!existing) {
    draft.lexemes.push({
      id: lexemeId,
      lang,
      form: text,
      ...(extra.etymology?.trim() ? { etymology: extra.etymology.trim() } : {}),
      ...(extra.tags?.length ? { tags: extra.tags } : {}),
    })
  }
  const { definition, definitionTranslations } = splitDefinitions(lang, extra.definitions)
  const notes = splitDefinitions(lang, extra.notes)
  const id = `sense.${crypto.randomUUID()}`
  draft.senses.push({
    id,
    lexemeId,
    ...(definition ? { definition } : {}),
    ...(definitionTranslations ? { definitionTranslations } : {}),
    ...(notes.definition ? { note: notes.definition } : {}),
    ...(notes.definitionTranslations ? { noteTranslations: notes.definitionTranslations } : {}),
    ...(extra.partOfSpeech ? { partOfSpeech: extra.partOfSpeech } : {}),
    ...(extra.register ? { register: extra.register } : {}),
    ...(extra.pronunciation?.trim() ? { pronunciation: extra.pronunciation.trim() } : {}),
    ...(extra.collocations?.length ? { collocations: extra.collocations } : {}),
    examples: extra.example?.trim() ? [exampleOf(extra.example, extra.exampleTranslations)] : [],
    source: extra.source ?? 'manual',
  })
  return id
}

/**
 * 關係的另一端要接到哪個詞義：現有的直接用。
 * 新的：卡庫裡還沒有這個拼法時，建成未註冊的詞（id 由語言＋拼法推出，不進卡庫，之後新增它就自動接上）；
 * 已經有未註冊的同拼法詞就直接接它；已經有註冊的同拼法詞時，照舊在它底下加一個新的（鎖定的）意思。
 * 待確認：一律接到同拼法的未註冊詞，不加新的意思（shared/placeholders.ts）。
 */
export function resolveTarget(graph: ContentGraph, draft: Draft, target: Target, source: Source = 'manual'): string | undefined {
  if (target.kind === 'existing') return target.senseId
  const text = target.form.trim()
  if (!text) return undefined
  const same = graph.lexemesByForm(target.lang, text)
  const { lexemeId, senseId } = placeholderIds(target.lang, text)
  const waiting = same.find((l) => graph.isUnregistered(l.id))
  const registered = same.filter((l) => l !== waiting)
  if (waiting && (target.kind === 'unsure' || !registered.length)) return graph.sensesOf(waiting.id)[0]?.id
  if (registered.some((l) => l.id === lexemeId)) return target.kind === 'new' ? senseId : undefined
  if ((target.kind === 'unsure' || !registered.length) && draft.senses.some((s) => s.id === senseId)) return senseId
  const registeredInDraft = draft.lexemes.some((l) => l.lang === target.lang && l.form.toLowerCase() === text.toLowerCase())
  if (target.kind === 'new' && (registered.length || registeredInDraft)) return addSense(graph, draft, target.lang, text, { source })
  draft.lexemes.push({ id: lexemeId, lang: target.lang, form: text })
  draft.senses.push({ id: senseId, lexemeId, examples: [], source })
  return senseId
}

/** 加一條關係（對稱，存排序後的方向）；同一條或連到自己時略過。 */
export function relate(graph: ContentGraph, draft: Draft, a: string, kind: RelationKind, b: string): void {
  if (a === b || graph.hasRelation(a, kind, b)) return
  const relation = normalizeRelation({ from: a, type: relationTypeOf(kind), to: b })
  if (draft.relations.some((r) => r.from === relation.from && r.to === relation.to && r.type === relation.type)) return
  draft.relations.push(relation)
}

/** 把「語言 → 文字」分成詞本身語言的那一份與其他語言的版本（定義、用法說明共用）；空白的略過。 */
export function splitDefinitions(
  lang: string,
  definitions: Record<string, string> = {},
): { definition?: string; definitionTranslations?: Record<string, string> } {
  let definition: string | undefined
  const others: Record<string, string> = {}
  for (const [l, text] of Object.entries(definitions)) {
    const t = text.trim()
    if (!t) continue
    if (l === lang) definition = t
    else others[l] = t
  }
  return { definition, definitionTranslations: Object.keys(others).length ? others : undefined }
}

/** 例句：空白的翻譯略過，沒有翻譯就不帶 translations。 */
export function exampleOf(text: string, translations: Record<string, string> = {}): { text: string; translations?: Record<string, string> } {
  const t = Object.fromEntries(Object.entries(translations).map(([l, v]) => [l, v.trim()]).filter(([, v]) => v))
  return { text: text.trim(), ...(Object.keys(t).length ? { translations: t } : {}) }
}

export function toExchangeFile(draft: Draft) {
  return { format: 'noema', version: EXCHANGE_VERSION, ...draft }
}
