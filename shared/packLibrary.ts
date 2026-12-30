/**
 * 內建擴充包：共用一份字庫（content/library/），每包是一張名單（content/packs/，packListSchema）。
 * 這裡是純函式：把一張名單組成可以挑選、匯入的內容，並對應到使用者卡庫裡已經有的卡。
 * 設計與規則見 docs/design/content-pack-library-design.md。讀檔在 server/contentLibrary.ts。
 */
import { isDeepStrictEqual } from './equal.ts'
import { checkReferences, sameSenseDefinition, type ValidationIssue } from './exchange.ts'
import { definitionIn } from './graph.ts'
import { emptyContent, entityKey, EXCHANGE_VERSION, normalizeRelation, type ContentData, type Lexeme, type PackList, type Sense } from './model.ts'
import { addedItems, existingIdsOf, remainingCounts, type ExistingIds } from './packSelect.ts'
import { formKey, placeholderIds, unregisteredIds } from './placeholders.ts'
import { userTags } from './tags.ts'
import { senseIdsOf, withSenseIds } from './questionLinks.ts'

export interface PackLibrary {
  content: ContentData
  packs: PackList[]
}

export interface PackView {
  /** 這一包的內容。卡庫已經有的卡換成使用者自己的那張（同一個 id），關係與題目也指向它 */
  data: ContentData & { format: 'noema'; version: typeof EXCHANGE_VERSION; contextSenses: string[] }
  /** 使用者的卡還沒有系統語言的定義：不算已加入，加入時用字庫的內容補上空的欄位 */
  fill: string[]
  /** 靠拼法對應到使用者的卡、定義又不同時，字庫原本的那張（使用者的卡 id → 字庫的卡），給「仍要加入」用 */
  twins: Record<string, Sense>
}

/** 內建包在清單上顯示的部分（不含卡片內容） */
export interface PackSummary {
  id: string
  label: Record<string, string>
  lang: string
  status: 'added' | 'partial' | 'new'
  left: { words: number; senses: number; questions: number }
}

const wordKey = (l: Lexeme) => `${l.lang}\u0000${formKey(l.form)}`

/** 內容的索引：意思、詞，以及同語言同拼法的所有意思（未註冊的詞不算） */
function indexOf(content: ContentData) {
  const lexemes = new Map(content.lexemes.map((l) => [l.id, l]))
  const senses = new Map(content.senses.map((s) => [s.id, s]))
  const outside = unregisteredIds(content)
  const byWord = new Map<string, Sense[]>()
  for (const s of content.senses) {
    const lexeme = lexemes.get(s.lexemeId)
    if (!lexeme || outside.has(lexeme.id)) continue
    const key = wordKey(lexeme)
    const list = byWord.get(key)
    if (list) list.push(s)
    else byWord.set(key, [s])
  }
  return { lexemes, senses, outside, byWord }
}

/** 字庫與名單的檢查：參照都在、名單只列字庫裡有的卡、不重複 */
export function checkLibrary({ content, packs }: PackLibrary): ValidationIssue[] {
  const issues = checkReferences(content)
  const { senses, outside } = indexOf(content)
  for (const pack of packs) {
    const seen = new Set<string>()
    pack.senses.forEach((id, i) => {
      const path = `packs.${pack.id}.senses.${i}`
      const sense = senses.get(id)
      if (!sense || outside.has(sense.lexemeId)) issues.push({ path, message: `字庫裡沒有這張卡：${id}` })
      if (seen.has(id)) issues.push({ path, message: `重複：${id}` })
      seen.add(id)
    })
  }
  return issues
}

const isBlank = (v: unknown) => v === undefined || v === '' || (Array.isArray(v) && !v.length)

/** 使用者的卡只補空的欄位：已經寫的、標籤與來源都不改；各語言的翻譯分開看 */
function fillBlanks(own: Sense, from: Sense): Sense {
  const next: Record<string, unknown> = { ...own }
  for (const [k, v] of Object.entries(from)) {
    if (k === 'id' || k === 'lexemeId' || k === 'tags' || k === 'source') continue
    if (k.endsWith('Translations')) next[k] = { ...(v as object), ...(next[k] as object | undefined) }
    else if (isBlank(next[k])) next[k] = v
  }
  return next as Sense
}

/**
 * 字庫的意思對應到 Vault 的哪個意思：ID 相同、定義完全相同（只有一個），或兩邊都只有一個意思。
 * 不用「第幾個」猜：順序不同時會把別的意思的例句、說明與關係填進來（2026-12-30）。規則和 packBuilder 一樣。
 */
export function matchingSense(sense: Sense, group: readonly Sense[], others: readonly Sense[]): Sense | undefined {
  const exact = others.find((o) => o.id === sense.id)
  if (exact) return exact
  const key = sense.definition?.trim().toLowerCase()
  const same = key ? others.filter((o) => o.definition?.trim().toLowerCase() === key) : []
  if (same.length === 1) return same[0]
  return group.length === 1 && others.length === 1 ? others[0] : undefined
}

/**
 * 準備好字庫與使用者的內容，回傳可以組出任何一包的函式。
 * 字庫的一張卡對應到使用者的哪一張：
 * 1. ID 相同；2. 兩邊這個字都只有一個意思；3. 有好幾個意思時，定義完全相同的那個；都不是就沒有對應。
 */
export function packBuilder({ content: library, packs }: PackLibrary, vault: ContentData, systemLang: string) {
  const lib = indexOf(library)
  const own = indexOf(vault)
  const ownQuestions = new Map(vault.questions.map((q) => [q.id, q]))
  const tagsOf = new Map<string, string[]>()
  for (const p of packs) for (const id of p.senses) tagsOf.set(id, [...(tagsOf.get(id) ?? []), p.tag])

  const matchOf = (sense: Sense): Sense | undefined => {
    const lexeme = lib.lexemes.get(sense.lexemeId)!
    if (lib.outside.has(lexeme.id)) return undefined
    const same = own.senses.get(sense.id)
    if (same) return same
    const key = wordKey(lexeme)
    const mine = own.byWord.get(key) ?? []
    if (mine.length === 1 && lib.byWord.get(key)?.length === 1) return mine[0]
    return mine.find((s) => sameSenseDefinition(s, sense, false))
  }

  /** asIs：這些卡不對應到使用者的卡，照字庫原樣（「仍要加入」） */
  return (pack: PackList, asIs?: ReadonlySet<string>): PackView => {
    const listed = new Set(pack.senses)
    const lexemes = new Map<string, Lexeme>()
    const senses = new Map<string, Sense>()
    const contextSenses: string[] = []
    const fill: string[] = []
    const twins: PackView['twins'] = {}
    const idOf = new Map<string, string>()

    for (const id of pack.senses) {
      const sense = lib.senses.get(id)
      if (!sense) continue
      const lexeme = lib.lexemes.get(sense.lexemeId)!
      const mine = asIs?.has(id) ? own.senses.get(id) : matchOf(sense)
      const tagged = { ...sense, tags: [...new Set([...sense.tags, ...(tagsOf.get(id) ?? [])])] }
      if (!mine) {
        idOf.set(id, id)
        lexemes.set(lexeme.id, lexeme)
        senses.set(id, tagged)
        continue
      }
      const myLexeme = own.lexemes.get(mine.lexemeId)!
      const blank = !definitionIn({ lexeme: myLexeme, sense: mine }, systemLang) && !!definitionIn({ lexeme, sense }, systemLang)
      idOf.set(id, mine.id)
      lexemes.set(myLexeme.id, myLexeme)
      if (senses.has(mine.id)) continue
      senses.set(mine.id, blank ? fillBlanks(mine, sense) : mine)
      if (blank) fill.push(mine.id)
      else if (mine.id !== id && !sameSenseDefinition(mine, sense, false)) twins[mine.id] = tagged
    }

    // 關係的另一端不在這一包：使用者有那張卡就直接連；沒有就只帶拼法（未註冊的詞）
    const endOf = (id: string): string => {
      const known = idOf.get(id)
      if (known) return known
      const sense = lib.senses.get(id)!
      const lexeme = lib.lexemes.get(sense.lexemeId)!
      const mine = matchOf(sense)
      let end = mine?.id
      if (mine) {
        const myLexeme = own.lexemes.get(mine.lexemeId)!
        lexemes.set(myLexeme.id, myLexeme)
        if (!senses.has(mine.id)) {
          senses.set(mine.id, mine)
          contextSenses.push(mine.id)
        }
      } else {
        const ids = placeholderIds(lexeme.lang, lexeme.form)
        end = ids.senseId
        if (!lexemes.has(ids.lexemeId)) {
          lexemes.set(ids.lexemeId, { id: ids.lexemeId, lang: lexeme.lang, form: lexeme.form, tags: [], createdAt: lexeme.createdAt, updatedAt: lexeme.updatedAt })
          senses.set(end, { id: end, lexemeId: ids.lexemeId, examples: [], tags: [], source: sense.source })
        }
      }
      idOf.set(id, end!)
      return end!
    }
    const relations = new Map<string, ContentData['relations'][number]>()
    for (const r of library.relations) {
      if (!listed.has(r.from) && !listed.has(r.to)) continue
      const [from, to] = [endOf(r.from), endOf(r.to)]
      if (from === to) continue
      const relation = normalizeRelation({ ...r, from, to })
      relations.set(entityKey('relations', relation), relation)
    }

    const questions = library.questions
      .filter((q) => senseIdsOf(q).length && senseIdsOf(q).every((id) => listed.has(id)))
      .map((q) => {
        const mine = ownQuestions.get(q.id)
        if (mine) return mine
        const shared = packs.filter((p) => p.id === pack.id || senseIdsOf(q).every((id) => tagsOf.get(id)?.includes(p.tag))).map((p) => p.tag)
        return withSenseIds({ ...q, tags: [...new Set([...q.tags, ...shared])] }, senseIdsOf(q).map((id) => idOf.get(id) ?? id))
      })
    const passageIds = new Set(questions.flatMap((q) => [q.passageId, ...q.links.flatMap((l) => (l.type === 'passage' ? [l.id] : []))]))
    return {
      data: {
        format: 'noema', version: EXCHANGE_VERSION, ...emptyContent(),
        lexemes: [...lexemes.values()], senses: [...senses.values()], relations: [...relations.values()],
        questions, passages: library.passages.filter((p) => passageIds.has(p.id)), contextSenses,
      },
      fill,
      twins,
    }
  }
}

/** 卡庫已有的 id；要補空欄位的卡不算已加入，才能挑 */
export function existingFor(content: ContentData, fill: readonly string[]): ExistingIds {
  const ids = existingIdsOf(content)
  if (!fill.length) return ids
  const blank = new Set(fill)
  return { ...ids, senses: new Set([...ids.senses].filter((id) => !blank.has(id))) }
}

export function packSummary(pack: PackList, view: PackView, vault: ContentData): PackSummary {
  const existing = existingFor(vault, view.fill)
  const { left, words } = remainingCounts(view.data, existing)
  const added = addedItems(view.data, existing)
  const rest = left.senses.length + left.questions.length
  const status = !rest ? 'added' : added.senses.length + added.questions.length ? 'partial' : 'new'
  return { id: pack.id, label: pack.label, lang: pack.lang, status, left: { words, senses: left.senses.length, questions: left.questions.length } }
}

/**
 * 從內建包加入、內容和字庫原版不同的卡有幾張（刪除前提醒：這些不同不會保留）。
 * 只看 ID 相同的卡；使用者多加的標籤也算，加入時帶上的包標籤不算。字庫之後更新過的卡也會不同，所以提示只說「和原版不同」。
 */
export function differsFromPack({ content: library, packs }: PackLibrary, vault: ContentData, senseIds: readonly string[]): number {
  const ids = new Set(senseIds)
  const originals = new Map(library.senses.filter((s) => ids.has(s.id)).map((s) => [s.id, s]))
  return vault.senses.filter((mine) => {
    const original = ids.has(mine.id) && originals.get(mine.id)
    if (!original) return false
    const packTags = new Set([...original.tags, ...packs.filter((p) => p.senses.includes(mine.id)).map((p) => p.tag)])
    if (userTags(mine.tags).some((t) => !packTags.has(t))) return true
    const body = ({ tags: _t, source: _s, lexemeId: _l, ...rest }: Sense) => rest
    return !isDeepStrictEqual(body(mine), body(original))
  }).length
}

/** 補空欄位的卡和使用者的卡同一個 id，匯入時會是衝突；內容已經以使用者的為主合好，直接用匯入的 */
export function fillResolutions(fill: readonly string[]): Record<string, 'incoming'> {
  return Object.fromEntries(fill.map((id) => [`senses:${id}`, 'incoming']))
}

/** 字庫存成哪些檔：詞依首字母分，關係與題目各一份；沒有內容的檔不寫 */
export function libraryFiles(content: ContentData): Map<string, Partial<ContentData>> {
  const files = new Map<string, Partial<ContentData>>()
  const nameOf = new Map<string, string>()
  const sensesOf = new Map<string, Sense[]>()
  for (const s of content.senses) sensesOf.set(s.lexemeId, [...(sensesOf.get(s.lexemeId) ?? []), s])
  for (const l of content.lexemes) {
    const first = formKey(l.form).normalize('NFD')[0] ?? ''
    const name = `${l.lang}/${/[a-z]/.test(first) ? first : 'other'}.json`
    nameOf.set(l.id, name)
    const file = files.get(name) ?? { lexemes: [], senses: [] }
    file.lexemes!.push(l)
    file.senses!.push(...(sensesOf.get(l.id) ?? []))
    files.set(name, file)
  }
  const langOf = new Map(content.lexemes.map((l) => [l.id, l.lang]))
  const senseLang = new Map(content.senses.map((s) => [s.id, langOf.get(s.lexemeId)!]))
  for (const r of content.relations) {
    const name = `${senseLang.get(r.from)}/relations.json`
    files.set(name, { relations: [...(files.get(name)?.relations ?? []), r] })
  }
  for (const q of content.questions) {
    const name = `${q.lang}/questions.json`
    files.set(name, { ...files.get(name), questions: [...(files.get(name)?.questions ?? []), q] })
  }
  for (const p of content.passages) {
    const name = `${p.lang}/questions.json`
    files.set(name, { ...files.get(name), passages: [...(files.get(name)?.passages ?? []), p] })
  }
  return files
}
