/**
 * 交換格式的解析、參照檢查、合併與篩選。
 * 所有批次寫入（檔案匯入、AI 產生、Prompt Bridge 貼回）都走這裡，不另開旁路。
 */
import { unregisteredIds } from './placeholders.ts'
import { isDeepStrictEqual } from './equal.ts'
import { splitMultiWordLexemes } from './splitForms.ts'
import {
  SAME_LANG_RELATIONS,
  ENTITY_KINDS,
  EXCHANGE_VERSION,
  OLDEST_EXCHANGE_VERSION,
  PROGRESS_VERSION,
  emptyContent,
  entityKey,
  exchangeFileSchema,
  normalizeRelation,
  progressFileSchema,
  type ContentData,
  type EntityKind,
  type ExchangeFile,
  type PracticeSession,
  type ProgressFile,
  type ReviewState,
  type Story,
  type StoryEpisode,
} from './model.ts'
import { grammarIdsOf, senseIdsOf, withSenseIds } from './questionLinks.ts'

/** 故事裡依順序排好的所有集 */
export function storyEpisodes(story: Story): StoryEpisode[] {
  return story.chapters.flatMap((c) => c.episodes)
}

export interface ValidationIssue {
  /** 例："senses[3].lexemeId" */
  path: string
  message: string
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] }

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((acc, seg) => {
    if (typeof seg === 'number') return `${acc}[${seg}]`
    return acc ? `${acc}.${String(seg)}` : String(seg)
  }, '')
}

const TIMESTAMPED: readonly EntityKind[] = ['lexemes']
const NEEDS_ID: readonly EntityKind[] = ['lexemes', 'senses', 'symbols', 'grammar', 'stories', 'passages', 'questions']

/**
 * AI 或外部工具產生的內容常省略 id、時間戳與 source；在驗證前補上。
 * 只補缺的欄位，不改已有的值。
 */
function normalizeRaw(raw: unknown, now: string): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  const file: Record<string, unknown> = { ...(raw as Record<string, unknown>) }
  for (const kind of ENTITY_KINDS) {
    const list = file[kind]
    if (!Array.isArray(list)) continue
    file[kind] = list.map((item) => {
      if (typeof item !== 'object' || item === null) return item
      const next: Record<string, unknown> = { ...item }
      if (NEEDS_ID.includes(kind) && next.id === undefined) next.id = globalThis.crypto.randomUUID()
      if (TIMESTAMPED.includes(kind)) {
        next.createdAt ??= now
        next.updatedAt ??= next.createdAt
      }
      if (kind === 'questions' || kind === 'senses') next.source ??= 'import'
      return next
    })
  }
  return file
}

/** 舊版格式不再支援：給一句看得懂的錯誤，而不是 schema 的 literal 錯誤。 */
function unsupportedVersion(raw: unknown, accepted: string): ValidationIssue[] | undefined {
  const version = typeof raw === 'object' && raw !== null ? (raw as { version?: unknown }).version : undefined
  if (typeof version === 'number' && version < OLDEST_EXCHANGE_VERSION) {
    return [{ path: 'version', message: `version ${version} 的舊格式已不支援，只接受 version ${accepted}` }]
  }
  return undefined
}

/** 解析並驗證一份交換格式檔案（已 JSON.parse 的物件）。 */
export function parseExchangeFile(raw: unknown, now = new Date().toISOString()): ParseResult<ExchangeFile> {
  const old = unsupportedVersion(raw, `${OLDEST_EXCHANGE_VERSION}–${EXCHANGE_VERSION}`)
  if (old) return { ok: false, issues: old }
  const result = exchangeFileSchema.safeParse(normalizeRaw(raw, now))
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((i) => ({ path: formatPath(i.path) || '(檔案)', message: i.message })),
    }
  }
  const dupes = findDuplicateKeys(result.data)
  if (dupes.length) return { ok: false, issues: dupes }
  // 關係是對稱的，一律存成排序後的方向，Vault 與合併才不會把 a↔b、b↔a 當成兩筆
  const normalized = { ...result.data, relations: result.data.relations.map(normalizeRelation) }
  // 一個詞檔只放一個詞：「A、B」拆成兩個詞（見 shared/splitForms.ts）
  const { content } = splitMultiWordLexemes(normalized, now)
  const value = { ...normalized, ...content }
  return { ok: true, value }
}

/** 解析進度檔。 */
export function parseProgressFile(raw: unknown): ParseResult<ProgressFile> {
  const old = unsupportedVersion(raw, String(PROGRESS_VERSION))
  if (old) return { ok: false, issues: old }
  const result = progressFileSchema.safeParse(raw)
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((i) => ({ path: formatPath(i.path) || '(檔案)', message: i.message })),
    }
  }
  return { ok: true, value: result.data }
}

function findDuplicateKeys(content: ContentData): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  for (const kind of ENTITY_KINDS) {
    const seen = new Map<string, number>()
    content[kind].forEach((item, index) => {
      const key = entityKey(kind, item)
      const first = seen.get(key)
      if (first !== undefined) {
        issues.push({ path: `${kind}[${index}]`, message: `與 ${kind}[${first}] 的識別鍵重複：${key}` })
      } else {
        seen.set(key, index)
      }
    })
  }
  return issues
}

/** 檢查整體資料的參照完整性（通常對「合併後」的結果執行）。 */
export function checkReferences(content: ContentData): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const lexemeById = new Map(content.lexemes.map((l) => [l.id, l]))
  const senseLang = new Map(content.senses.map((s) => [s.id, lexemeById.get(s.lexemeId)?.lang]))
  const passageIds = new Set(content.passages.map((p) => p.id))
  const grammarLang = new Map(content.grammar.map((g) => [g.id, g.lang]))
  const missingSense = (path: string, sid: string) => {
    if (!senseLang.has(sid)) issues.push({ path, message: `找不到詞義 ${sid}` })
  }

  const lexemesWithSense = new Set<string>()
  content.senses.forEach((s, i) => {
    if (!lexemeById.has(s.lexemeId)) issues.push({ path: `senses[${i}].lexemeId`, message: `找不到詞 ${s.lexemeId}` })
    lexemesWithSense.add(s.lexemeId)
  })
  content.lexemes.forEach((l, i) => {
    if (!lexemesWithSense.has(l.id)) {
      issues.push({ path: `lexemes[${i}]`, message: `詞 ${l.id}（${l.form}）沒有任何詞義，至少需要一個` })
    }
  })

  content.relations.forEach((r, i) => {
    missingSense(`relations[${i}].from`, r.from)
    missingSense(`relations[${i}].to`, r.to)
    const [a, b] = [senseLang.get(r.from), senseLang.get(r.to)]
    if (a && b && SAME_LANG_RELATIONS.includes(r.type) && a !== b) {
      issues.push({ path: `relations[${i}]`, message: `${r.type} 只能連同一個語言的詞義（${a} ↔ ${b}）` })
    }
  })

  const symbolKeys = new Map<string, number>()
  content.symbols.forEach((s, i) => {
    const key = `${s.lang}:${s.symbol}`
    const first = symbolKeys.get(key)
    if (first !== undefined) {
      issues.push({ path: `symbols[${i}]`, message: `與 symbols[${first}] 重複：${s.lang} 的 ${s.symbol} 已經存在` })
    } else {
      symbolKeys.set(key, i)
    }
  })

  const episodeById = new Map<string, StoryEpisode>()
  content.stories.forEach((story, si) => {
    for (const episode of storyEpisodes(story)) {
      if (episodeById.has(episode.id)) issues.push({ path: `stories[${si}]`, message: `集 ID ${episode.id} 和其他故事重複` })
      episodeById.set(episode.id, episode)
    }
  })
  const checkEpisode = (path: string, episodeId: string | undefined, lang: string) => {
    if (episodeId === undefined) return
    const episode = episodeById.get(episodeId)
    if (!episode) issues.push({ path, message: `找不到集 ${episodeId}` })
    else if (!episode.lessons[lang]) issues.push({ path, message: `集 ${episodeId} 沒有 ${lang} 的課，不能放 ${lang} 的練習` })
  }
  content.symbols.forEach((s, i) => checkEpisode(`symbols[${i}].episodeId`, s.episodeId, s.lang))

  content.passages.forEach((p, i) => p.senseIds.forEach((sid, j) => missingSense(`passages[${i}].senseIds[${j}]`, sid)))
  content.questions.forEach((q, i) => {
    q.links.forEach((link, j) => {
      const path = `questions[${i}].links[${j}]`
      if (link.type === 'sense') missingSense(path, link.id)
      else if (link.type === 'passage') {
        if (!passageIds.has(link.id)) issues.push({ path, message: `找不到文章 ${link.id}` })
      } else if (!grammarLang.has(link.id)) issues.push({ path, message: `找不到文法點 ${link.id}` })
      else if (grammarLang.get(link.id) !== q.lang) issues.push({ path, message: `題目只能連同一個語言的文法點（${q.lang} ↔ ${grammarLang.get(link.id)}）` })
    })
    checkEpisode(`questions[${i}].episodeId`, q.episodeId, q.lang)
    if (q.passageId && !passageIds.has(q.passageId)) {
      issues.push({ path: `questions[${i}].passageId`, message: `找不到文章 ${q.passageId}` })
    }
  })
  return issues
}

export interface Conflict {
  kind: EntityKind
  key: string
  existing: unknown
  incoming: unknown
}

export type Resolution = 'existing' | 'incoming'

export interface MergeReport {
  added: Record<EntityKind, number>
  unchanged: Record<EntityKind, number>
  replaced: Record<EntityKind, number>
  conflicts: Conflict[]
}

/** 併進既有詞條或詞義的匯入項目：匯入檔的 id → 卡庫的 id */
export interface MergeRemap {
  lexemes: Record<string, string>
  senses: Record<string, string>
}

function zeroCounts(): Record<EntityKind, number> {
  return Object.fromEntries(ENTITY_KINDS.map((k) => [k, 0])) as Record<EntityKind, number>
}

/** 比較內容時忽略時間戳，避免同一份內容因匯入時間不同被當成衝突。 */
function sameContent(a: object, b: object): boolean {
  const strip = (o: object) => {
    const { createdAt: _c, updatedAt: _u, ...rest } = o as Record<string, unknown>
    return rest
  }
  return isDeepStrictEqual(strip(a), strip(b))
}

function formKey(lang: string, form: string): string {
  return `${lang}\0${form.trim().toLowerCase()}`
}

function defEntries(s: ContentData['senses'][number]): [string, string][] {
  const entries: [string, string][] = []
  if (s.definition?.trim()) entries.push(['_own', s.definition.trim()])
  for (const [lang, text] of Object.entries(s.definitionTranslations ?? {})) {
    if (text.trim()) entries.push([lang, text.trim()])
  }
  return entries
}

/** 同一個詞底下的兩個詞義是否定義完全相同（忽略前後空白）。 */
export function sameSenseDefinition(a: ContentData['senses'][number], b: ContentData['senses'][number], matchEmpty: boolean): boolean {
  const ea = new Map(defEntries(a))
  const eb = new Map(defEntries(b))
  if (ea.size === 0 && eb.size === 0) return matchEmpty
  let shared = 0
  for (const [k, va] of ea) {
    const vb = eb.get(k)
    if (vb === undefined) continue
    if (va !== vb) return false
    shared++
  }
  return shared > 0
}

/**
 * 匯入去重（跨來源／不同 ID）：
 * - 同語言、同拼寫的新 Lexeme 自動併進既有 Lexeme（不長出重複詞條）。
 * - 併進既有 Lexeme 的新 Sense：定義完全相同就復用既有 Sense（並重導關係、題目、文章的參照），否則當成同單字的新意思加入。
 */
function alignIncomingByForm(
  existing: ContentData,
  incoming: ContentData,
): { aligned: ContentData; enrichedLexemes: Map<string, ContentData['lexemes'][number]>; absorbedLexemes: number; absorbedSenses: number; remap: MergeRemap } {
  const existingLexemeIds = new Set(existing.lexemes.map((l) => l.id))
  const existingByForm = new Map<string, ContentData['lexemes'][number]>()
  const unregistered = unregisteredIds(existing)
  for (const l of existing.lexemes) {
    // 未註冊的詞（新增別的詞時順帶出現的）不吸收新詞：新增同拼法的詞就是註冊它，存檔時連結再接過去（shared/placeholders.ts）
    if (unregistered.has(l.id)) continue
    const k = formKey(l.lang, l.form)
    if (!existingByForm.has(k)) existingByForm.set(k, l)
  }

  const lexemeRemap = new Map<string, string>()
  const enrichedLexemes = new Map<string, ContentData['lexemes'][number]>()
  let absorbedLexemes = 0
  // 匯入檔裡未註冊的詞也不併進已有的詞：併進去會多一個空的意思；存檔時自動接上，有好幾個意思時留著「待確認」
  const incomingUnregistered = unregisteredIds(incoming)
  const lexemes = incoming.lexemes.filter((l) => {
    if (existingLexemeIds.has(l.id) || incomingUnregistered.has(l.id)) return true
    const match = existingByForm.get(formKey(l.lang, l.form))
    if (match) {
      lexemeRemap.set(l.id, match.id)
      // 舊詞條已有值就保留舊的，缺詞源時補上新值
      const base = enrichedLexemes.get(match.id) ?? match
      if (!base.etymology && l.etymology) {
        enrichedLexemes.set(match.id, { ...base, etymology: l.etymology })
      }
      absorbedLexemes++
      return false
    }
    return true
  })

  const existingSenseIds = new Set(existing.senses.map((s) => s.id))
  const existingSensesByLexeme = new Map<string, ContentData['senses']>()
  for (const s of existing.senses) {
    existingSensesByLexeme.set(s.lexemeId, [...(existingSensesByLexeme.get(s.lexemeId) ?? []), s])
  }

  const senseRemap = new Map<string, string>()
  let absorbedSenses = 0
  const senses: ContentData['senses'] = []
  for (const raw of incoming.senses) {
    const remappedFromOtherLexeme = lexemeRemap.has(raw.lexemeId)
    const lexemeId = lexemeRemap.get(raw.lexemeId) ?? raw.lexemeId
    const s = lexemeId === raw.lexemeId ? raw : { ...raw, lexemeId }
    if (!existingSenseIds.has(s.id)) {
      const candidates = existingSensesByLexeme.get(lexemeId) ?? []
      const match = candidates.find((c) => sameSenseDefinition(c, s, remappedFromOtherLexeme))
      if (match) {
        senseRemap.set(s.id, match.id)
        absorbedSenses++
        continue
      }
    }
    senses.push(s)
  }

  const remapSenseId = (id: string) => senseRemap.get(id) ?? id
  const seenRel = new Set<string>()
  const relations: ContentData['relations'] = []
  for (const r of incoming.relations) {
    const from = remapSenseId(r.from)
    const to = remapSenseId(r.to)
    if (from === to) continue
    const norm = normalizeRelation({ from, type: r.type, to })
    const key = entityKey('relations', norm)
    if (seenRel.has(key)) continue
    seenRel.add(key)
    relations.push(norm)
  }

  const remapSenseIds = (ids: string[]) => [...new Set(ids.map(remapSenseId))]
  const passages = senseRemap.size
    ? incoming.passages.map((p) => ({ ...p, senseIds: remapSenseIds(p.senseIds) }))
    : incoming.passages
  const questions = senseRemap.size
    ? incoming.questions.map((q) => withSenseIds(q, remapSenseIds(senseIdsOf(q))))
    : incoming.questions

  return {
    aligned: { ...incoming, lexemes, senses, relations, passages, questions },
    enrichedLexemes,
    absorbedLexemes,
    absorbedSenses,
    remap: { lexemes: Object.fromEntries(lexemeRemap), senses: Object.fromEntries(senseRemap) },
  }
}

/**
 * 以識別鍵合併：新的加入、相同的略過、不同的列為衝突。
 * 不同 ID 但同語言同拼寫的詞會先併進既有詞條（既有欄位保留，缺讀音／詞源時補上），定義相同的詞義復用既有詞義、不同則當成新意思。
 * 衝突依 resolutions[`${kind}:${key}`] 決定，未指定時用 defaultResolution（預設保留既有）。
 */
export function mergeContent(
  existing: ContentData,
  incoming: ContentData,
  resolutions: Record<string, Resolution> = {},
  defaultResolution: Resolution = 'existing',
): { result: ContentData; report: MergeReport; remap: MergeRemap } {
  const { aligned, enrichedLexemes, absorbedLexemes, absorbedSenses, remap } = alignIncomingByForm(existing, incoming)
  const result = emptyContent()
  const report: MergeReport = { added: zeroCounts(), unchanged: zeroCounts(), replaced: zeroCounts(), conflicts: [] }
  report.unchanged.lexemes += absorbedLexemes
  report.unchanged.senses += absorbedSenses
  // 未註冊的詞沒有內容可比（來源、大小寫不同不算衝突），也不能蓋掉已經補了內容的同 id 詞
  const unregistered = unregisteredIds(aligned)

  for (const kind of ENTITY_KINDS) {
    const merged = new Map<string, ContentData[typeof kind][number]>()
    for (const item of existing[kind]) {
      const key = entityKey(kind, item)
      merged.set(key, kind === 'lexemes' ? (enrichedLexemes.get(key) ?? item) : item)
    }
    for (const item of aligned[kind]) {
      const key = entityKey(kind, item)
      const current = merged.get(key)
      if (!current) {
        merged.set(key, item)
        report.added[kind]++
      } else if (
        sameContent(current, item) ||
        (kind === 'lexemes' && unregistered.has(key)) ||
        (kind === 'senses' && unregistered.has((item as ContentData['senses'][number]).lexemeId))
      ) {
        report.unchanged[kind]++
      } else {
        report.conflicts.push({ kind, key, existing: current, incoming: item })
        if ((resolutions[`${kind}:${key}`] ?? defaultResolution) === 'incoming') {
          merged.set(key, item)
          report.replaced[kind]++
        }
      }
    }
    ;(result[kind] as unknown[]) = [...merged.values()]
  }
  return { result, report, remap }
}

export interface ExportFilter {
  tag?: string
  lang?: string
}

/**
 * 依標籤與語言篩選要匯出的內容。
 * 詞依它的詞義的 tags（或詞自己的 tags）與 lang 篩選，帶上它所有的詞義；被選中的文章與題目參照到的詞義（連同詞）也一併帶上。
 * 關係只保留兩端都在匯出檔裡的，讓匯出檔自足；所以只匯出一個語言時，跨語言的翻譯不會帶出去。
 */
export function filterContent(content: ContentData, filter: ExportFilter = {}): ContentData {
  const { tag, lang } = filter
  if (!tag && !lang) return content

  // 標籤標在詞義上：有詞義帶這個標籤的詞就選進來（連同它所有的詞義）；詞本身的標籤（舊資料、系統標籤）也算
  const taggedLexemes = new Set(content.senses.filter((s) => tag && s.tags.includes(tag)).map((s) => s.lexemeId))
  const lexemeIds = new Set(
    content.lexemes
      .filter((l) => (!tag || l.tags.includes(tag) || taggedLexemes.has(l.id)) && (!lang || l.lang === lang))
      .map((l) => l.id),
  )
  const passages = content.passages.filter((p) => (!tag || p.tags.includes(tag)) && (!lang || p.lang === lang))
  const passageIds = new Set(passages.map((p) => p.id))
  const questions = content.questions.filter(
    (q) =>
      (!lang || q.lang === lang) &&
      (!tag || q.tags.includes(tag) || (q.passageId !== undefined && passageIds.has(q.passageId))),
  )
  // 題目所屬與連到的文章也要帶上
  for (const q of questions) {
    for (const id of [...(q.passageId ? [q.passageId] : []), ...q.links.flatMap((l) => (l.type === 'passage' ? [l.id] : []))]) {
      if (passageIds.has(id)) continue
      const p = content.passages.find((x) => x.id === id)
      if (p) {
        passages.push(p)
        passageIds.add(p.id)
      }
    }
  }
  // 被選中的文章與題目參照到的詞義，連同它的詞（和那個詞所有的詞義）也要帶上
  const senseById = new Map(content.senses.map((s) => [s.id, s]))
  for (const sid of [...passages.flatMap((p) => p.senseIds), ...questions.flatMap(senseIdsOf)]) {
    const sense = senseById.get(sid)
    if (sense) lexemeIds.add(sense.lexemeId)
  }

  // 文法點：符合條件的，加上被選中的題目連到的
  const linkedGrammar = new Set(questions.flatMap(grammarIdsOf))
  const grammar = content.grammar.filter((g) => linkedGrammar.has(g.id) || ((!lang || g.lang === lang) && (!tag || g.tags.includes(tag))))

  // 故事：符合標籤的、有這個語言課程的，加上被選中的字母與題目所屬的故事
  const symbols = content.symbols.filter((s) => (!lang || s.lang === lang) && (!tag || s.tags.includes(tag)))
  const usedEpisodes = new Set([...symbols, ...questions].flatMap((item) => (item.episodeId ? [item.episodeId] : [])))
  const stories = content.stories.filter(
    (story) =>
      storyEpisodes(story).some((u) => usedEpisodes.has(u.id)) ||
      ((!tag || story.tags.includes(tag)) && (!lang || storyEpisodes(story).some((u) => u.lessons[lang]))),
  )

  const senses = content.senses.filter((s) => lexemeIds.has(s.lexemeId))
  const senseIds = new Set(senses.map((s) => s.id))
  return {
    lexemes: content.lexemes.filter((l) => lexemeIds.has(l.id)),
    senses,
    relations: content.relations.filter((r) => senseIds.has(r.from) && senseIds.has(r.to)),
    symbols,
    grammar,
    stories,
    passages,
    questions,
  }
}

export function toExchangeFile(content: ContentData, now = new Date().toISOString()): ExchangeFile {
  return { format: 'noema', version: EXCHANGE_VERSION, exportedAt: now, ...content }
}

export function toProgressFile(
  reviewStates: ReviewState[],
  now = new Date().toISOString(),
  practiceSessions: PracticeSession[] = [],
): ProgressFile {
  return { format: 'noema-progress', version: PROGRESS_VERSION, exportedAt: now, reviewStates, practiceSessions }
}

export function reviewKey(s: Pick<ReviewState, 'itemType' | 'itemId'>): string {
  return `${s.itemType}:${s.itemId}`
}
