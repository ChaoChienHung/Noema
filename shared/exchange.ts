/**
 * 交換格式的解析、參照檢查、合併與篩選。
 * 所有批次寫入（檔案匯入、AI 產生、Prompt Bridge 貼回）都走這裡，不另開旁路。
 */
import { isDeepStrictEqual } from './equal.ts'
import {
  ENTITY_KINDS,
  EXCHANGE_VERSION,
  emptyContent,
  entityKey,
  exchangeFileSchema,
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

/** 故事裡依順序排好的所有集 */
export function storyEpisodes(story: Story): StoryEpisode[] {
  return story.chapters.flatMap((c) => c.episodes)
}

export interface ValidationIssue {
  /** 例："lexemes[3].conceptId" */
  path: string
  message: string
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] }

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((acc, seg) => {
    if (typeof seg === 'number') return `${acc}[${seg}]`
    return acc ? `${acc}.${String(seg)}` : String(seg)
  }, '')
}

const TIMESTAMPED: readonly EntityKind[] = ['concepts', 'lexemes']
const NEEDS_ID: readonly EntityKind[] = ['concepts', 'lexemes', 'senses', 'symbols', 'stories', 'passages', 'questions']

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
      if (kind === 'questions') next.source ??= 'import'
      return next
    })
  }
  return file
}

/** 解析並驗證一份交換格式檔案（已 JSON.parse 的物件）。 */
export function parseExchangeFile(raw: unknown, now = new Date().toISOString()): ParseResult<ExchangeFile> {
  const result = exchangeFileSchema.safeParse(normalizeRaw(raw, now))
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((i) => ({ path: formatPath(i.path) || '(檔案)', message: i.message })),
    }
  }
  const dupes = findDuplicateKeys(result.data)
  if (dupes.length) return { ok: false, issues: dupes }
  return { ok: true, value: result.data }
}

export function parseProgressFile(raw: unknown): ParseResult<ProgressFile> {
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
  const conceptIds = new Set(content.concepts.map((c) => c.id))
  const lexemeIds = new Set(content.lexemes.map((l) => l.id))
  const passageIds = new Set(content.passages.map((p) => p.id))
  const missingConcept = (path: string, cid: string) => {
    if (!conceptIds.has(cid)) issues.push({ path, message: `找不到概念 ${cid}` })
  }

  content.relations.forEach((r, i) => {
    missingConcept(`relations[${i}].from`, r.from)
    missingConcept(`relations[${i}].to`, r.to)
  })
  issues.push(...findHierarchyCycles(content))

  const senseKeys = new Map<string, number>()
  const lexemesWithSense = new Set<string>()
  content.senses.forEach((s, i) => {
    if (!lexemeIds.has(s.lexemeId)) issues.push({ path: `senses[${i}].lexemeId`, message: `找不到詞 ${s.lexemeId}` })
    missingConcept(`senses[${i}].conceptId`, s.conceptId)
    lexemesWithSense.add(s.lexemeId)
    const key = `${s.lexemeId}→${s.conceptId}`
    const first = senseKeys.get(key)
    if (first !== undefined) {
      issues.push({ path: `senses[${i}]`, message: `與 senses[${first}] 重複：同一個詞連到同一個概念兩次` })
    } else {
      senseKeys.set(key, i)
    }
  })
  content.lexemes.forEach((l, i) => {
    if (!lexemesWithSense.has(l.id)) {
      issues.push({ path: `lexemes[${i}]`, message: `詞 ${l.id}（${l.form}）沒有連到任何概念，至少需要一個詞義` })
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

  content.passages.forEach((p, i) => p.conceptIds.forEach((cid, j) => missingConcept(`passages[${i}].conceptIds[${j}]`, cid)))
  content.questions.forEach((q, i) => {
    q.conceptIds.forEach((cid, j) => missingConcept(`questions[${i}].conceptIds[${j}]`, cid))
    checkEpisode(`questions[${i}].episodeId`, q.episodeId, q.lang)
    if (q.passageId && !passageIds.has(q.passageId)) {
      issues.push({ path: `questions[${i}].passageId`, message: `找不到文章 ${q.passageId}` })
    }
  })
  return issues
}

/** is_a 與 part_of 是上下層關係，不能繞成環。 */
function findHierarchyCycles(content: ContentData): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  for (const type of ['is_a', 'part_of'] as const) {
    const edges = new Map<string, string[]>()
    for (const r of content.relations) {
      if (r.type === type) edges.set(r.from, [...(edges.get(r.from) ?? []), r.to])
    }
    const state = new Map<string, 'visiting' | 'done'>()
    const visit = (node: string, path: string[]): string[] | undefined => {
      if (state.get(node) === 'done') return undefined
      if (state.get(node) === 'visiting') return [...path.slice(path.indexOf(node)), node]
      state.set(node, 'visiting')
      for (const next of edges.get(node) ?? []) {
        const cycle = visit(next, [...path, node])
        if (cycle) return cycle
      }
      state.set(node, 'done')
      return undefined
    }
    for (const node of edges.keys()) {
      const cycle = visit(node, [])
      if (cycle) {
        issues.push({ path: 'relations', message: `${type} 關係形成循環：${cycle.join(' → ')}` })
        break
      }
    }
  }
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

/**
 * 以識別鍵合併：新的加入、相同的略過、不同的列為衝突。
 * 衝突依 resolutions[`${kind}:${key}`] 決定，未指定時用 defaultResolution（預設保留既有）。
 */
export function mergeContent(
  existing: ContentData,
  incoming: ContentData,
  resolutions: Record<string, Resolution> = {},
  defaultResolution: Resolution = 'existing',
): { result: ContentData; report: MergeReport } {
  const result = emptyContent()
  const report: MergeReport = { added: zeroCounts(), unchanged: zeroCounts(), replaced: zeroCounts(), conflicts: [] }

  for (const kind of ENTITY_KINDS) {
    const merged = new Map<string, ContentData[typeof kind][number]>()
    for (const item of existing[kind]) merged.set(entityKey(kind, item), item)
    for (const item of incoming[kind]) {
      const key = entityKey(kind, item)
      const current = merged.get(key)
      if (!current) {
        merged.set(key, item)
        report.added[kind]++
      } else if (sameContent(current, item)) {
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
  return { result, report }
}

export interface ExportFilter {
  tag?: string
  lang?: string
}

/**
 * 依標籤與語言篩選要匯出的內容。
 * 被選中的文章與題目參照到的概念會一併帶上；只帶出連到這些概念的詞義與詞，讓匯出檔自足。
 */
export function filterContent(content: ContentData, filter: ExportFilter = {}): ContentData {
  const { tag, lang } = filter
  if (!tag && !lang) return content

  const conceptIds = new Set(content.concepts.filter((c) => !tag || c.tags.includes(tag)).map((c) => c.id))
  const passages = content.passages.filter((p) => (!tag || p.tags.includes(tag)) && (!lang || p.lang === lang))
  const passageIds = new Set(passages.map((p) => p.id))
  const questions = content.questions.filter(
    (q) =>
      (!lang || q.lang === lang) &&
      (!tag || q.tags.includes(tag) || (q.passageId !== undefined && passageIds.has(q.passageId))),
  )
  // 題目所屬的文章也要帶上
  for (const q of questions) {
    if (q.passageId && !passageIds.has(q.passageId)) {
      const p = content.passages.find((x) => x.id === q.passageId)
      if (p) {
        passages.push(p)
        passageIds.add(p.id)
      }
    }
  }
  // 被選中的文章與題目參照到的概念也要帶上
  for (const item of [...passages, ...questions]) item.conceptIds.forEach((cid) => conceptIds.add(cid))

  // 故事：符合標籤的、有這個語言課程的，加上被選中的字母與題目所屬的故事
  const symbols = content.symbols.filter((s) => (!lang || s.lang === lang) && (!tag || s.tags.includes(tag)))
  const usedEpisodes = new Set([...symbols, ...questions].flatMap((item) => (item.episodeId ? [item.episodeId] : [])))
  const stories = content.stories.filter(
    (story) =>
      storyEpisodes(story).some((u) => usedEpisodes.has(u.id)) ||
      ((!tag || story.tags.includes(tag)) && (!lang || storyEpisodes(story).some((u) => u.lessons[lang]))),
  )

  const lexemeById = new Map(content.lexemes.map((l) => [l.id, l]))
  const senses = content.senses.filter((s) => {
    const lex = lexemeById.get(s.lexemeId)
    return conceptIds.has(s.conceptId) && lex !== undefined && (!lang || lex.lang === lang)
  })
  const lexemeIds = new Set(senses.map((s) => s.lexemeId))
  return {
    concepts: content.concepts.filter((c) => conceptIds.has(c.id)),
    relations: content.relations.filter((r) => conceptIds.has(r.from) && conceptIds.has(r.to)),
    lexemes: content.lexemes.filter((l) => lexemeIds.has(l.id)),
    senses,
    symbols,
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
  return { format: 'noema-progress', version: EXCHANGE_VERSION, exportedAt: now, reviewStates, practiceSessions }
}

export function reviewKey(s: Pick<ReviewState, 'itemType' | 'itemId' | 'lang'>): string {
  return s.lang ? `${s.itemType}:${s.itemId}:${s.lang}` : `${s.itemType}:${s.itemId}`
}
