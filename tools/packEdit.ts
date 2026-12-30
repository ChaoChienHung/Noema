/**
 * 批次充實內建擴充包的純函式（指令在 tools/pack.ts，流程見 docs/workflows/pack-enrichment-workflow.md）。
 * Prompt 與回答解析都用 App 同一套 shared/ bridge；寫回前一律走 shared/exchange.ts 的驗證、合併與參照檢查。
 * 卡片寫進共用的字庫（content/library/），哪一包有哪些卡是名單（content/packs/）；規則見 shared/packLibrary.ts。不讀寫 Vault。
 */
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { buildCardPrompt, parseCardReply, type AiCard } from '../shared/cardBridge.ts'
import { buildEnrichPrompt, enrichCandidates, enrichedSense, lockedSenseIds, parseEnrichReply } from '../shared/enrichBridge.ts'
import { checkReferences, mergeContent, parseExchangeFile, type MergeReport, type ValidationIssue } from '../shared/exchange.ts'
import { ContentGraph, relationTypeOf, type RelationKind, type WordSense } from '../shared/graph.ts'
import { EXCHANGE_VERSION, emptyContent, lexemeSchema, senseSchema, type ContentData, type Lexeme, type PackList, type Question, type Sense } from '../shared/model.ts'
import { buildQuestionPrompt, extractJson, parseQuestionReply, type QuestionType } from '../shared/questionBridge.ts'
import { adoptPlaceholders, placeholderIds } from '../shared/placeholders.ts'
import { libraryFiles } from '../shared/packLibrary.ts'
import { normalizeForm } from '../shared/similarForms.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

const pack = (id: string, tag: string, zh: string, en: string): PackList =>
  ({ format: 'noema-pack', version: 1, id, label: { 'zh-Hant': zh, en }, lang: 'en', tag, senses: [] })

/** 可以建立的內建包；名單檔已經存在時以檔案為準 */
export const PACKS: Readonly<Record<string, PackList>> = Object.fromEntries([
  pack('gre', 'GRE', 'Graduate Record Examination (GRE) Vocabulary', 'Graduate Record Examination (GRE) Vocabulary'),
  pack('ielts', 'IELTS', 'IELTS Vocabulary', 'IELTS Vocabulary'),
  pack('toefl', 'TOEFL', 'TOEFL Vocabulary', 'TOEFL Vocabulary'),
  pack('junior', '國中核心單字', '國中核心單字', 'Junior High Core Vocabulary'),
  pack('senior', '高中核心單字', '高中核心單字（不含國中）', 'Senior High Core Vocabulary (junior high words not included)'),
].map((p) => [p.id, p]))

export class PackError extends Error {
  issues: ValidationIssue[]
  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message)
    this.issues = issues
  }
}

const KINDS = Object.keys(emptyContent()) as (keyof ContentData)[]

/** 讀進來的字庫；raw 記住每個項目原本的樣子，沒改到的寫回時一字不變 */
export interface LoadedLibrary {
  content: ContentData
  raw: Map<object, unknown>
}

/** json：字庫各檔接起來的交換檔（server/contentLibrary.ts 的 readLibraryJson） */
export function loadLibrary(json: Record<string, unknown>): LoadedLibrary {
  const parsed = parseExchangeFile(json)
  if (!parsed.ok) throw new PackError('字庫本身沒通過驗證', parsed.issues)
  const content = emptyContent()
  const raw = new Map<object, unknown>()
  for (const kind of KINDS) {
    ;(content[kind] as unknown[]) = parsed.value[kind]
    parsed.value[kind].forEach((item, i) => {
      const original = (json[kind] as unknown[] | undefined)?.[i]
      if (isDeepStrictEqual(item, original)) raw.set(item, original)
    })
  }
  return { content, raw }
}

const jsonText = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** 要寫的檔（相對於 content/）：字庫各檔與這一包的名單 */
export function libraryTexts(content: ContentData, raw: LoadedLibrary['raw'], pack: PackList): Map<string, string> {
  const files = new Map<string, string>()
  for (const [name, part] of libraryFiles(content)) {
    files.set(`library/${name}`, jsonText(Object.fromEntries(Object.entries(part).map(([kind, items]) => [kind, items.map((item) => raw.get(item) ?? item)]))))
  }
  files.set(`packs/${pack.id}.json`, jsonText(pack))
  return files
}

/** 這一包的卡，照名單的順序 */
const wordsOf = (graph: ContentGraph, pack: PackList): WordSense[] => pack.senses.flatMap((id) => graph.word(id) ?? [])

const questionedSenses = (content: ContentData) => new Set(content.questions.flatMap(senseIdsOf))

export function packStats(content: ContentData, pack: PackList, system: string) {
  const graph = new ContentGraph(content)
  const words = wordsOf(graph, pack)
  const listed = new Set(pack.senses)
  const relations = content.relations.filter((r) => listed.has(r.from) || listed.has(r.to))
  const outside = relations.flatMap((r) => [r.from, r.to]).filter((id) => graph.isUnregistered(graph.word(id)!.lexeme.id))
  const questioned = questionedSenses(content)
  const count = (test: (w: WordSense) => boolean) => words.filter(test).length
  return {
    words: new Set(words.map((w) => w.lexeme.id)).size,
    cards: words.length,
    questions: content.questions.filter((q) => senseIdsOf(q).every((id) => listed.has(id))).length,
    relations: relations.length,
    /** 連到的詞裡，字庫還沒有卡的 */
    outsideWords: new Set(outside).size,
    locked: count((w) => graph.missing(w.sense.id, system).length > 0),
    withoutRelations: count((w) => graph.neighbors(w.sense.id).length === 0),
    fewerThan2Examples: count((w) => w.sense.examples.length < 2),
    withoutCollocations: count((w) => !w.sense.collocations?.length),
    withoutQuestions: count((w) => !questioned.has(w.sense.id)),
  }
}

export interface SelectOptions {
  system: string
  /** 指定的詞；沒給就挑還缺的 */
  words?: string[]
  limit: number
  skip?: number
  /** cards：改挑例句少於這個數的卡 */
  minExamples?: number
}

function byForms(all: WordSense[], forms: string[]): WordSense[] {
  const keys = new Set(forms.map(normalizeForm))
  const found = all.filter((w) => keys.has(normalizeForm(w.lexeme.form)))
  const have = new Set(found.map((w) => normalizeForm(w.lexeme.form)))
  const missing = forms.filter((f) => !have.has(normalizeForm(f)))
  if (missing.length) throw new PackError(`內容包裡沒有這些詞：${missing.join('、')}（字庫已有的用 add，沒有的用 prompt … words）`)
  return found
}

/** 這一批要處理的詞義 */
export function selectSenses(content: ContentData, pack: PackList, kind: 'cards' | 'questions', opts: SelectOptions): WordSense[] {
  const graph = new ContentGraph(content)
  const all = wordsOf(graph, pack)
  let list: WordSense[]
  if (opts.words) list = byForms(all, opts.words)
  else if (kind === 'questions') {
    const questioned = questionedSenses(content)
    list = all.filter((w) => !questioned.has(w.sense.id))
  } else if (opts.minExamples !== undefined) list = all.filter((w) => w.sense.examples.length < opts.minExamples!)
  else {
    const listed = new Set(pack.senses)
    list = enrichCandidates(graph, pack.lang, opts.system).filter((w) => listed.has(w.sense.id))
  }
  const skip = opts.skip ?? 0
  return list.slice(skip, skip + opts.limit)
}

/** 難字要有比較簡單的字可以依靠 */
const ANCHOR = '關係要先符合這張卡的定義；在這個前提下，先寫比這個詞更簡單、更常見的詞（最好意思單純）；沒有真的同義或反義就不要硬寫。'

export function cardsPrompt(content: ContentData, pack: PackList, opts: SelectOptions & { notes?: string }): string {
  const senseIds = selectSenses(content, pack, 'cards', opts).map((w) => w.sense.id)
  if (!senseIds.length) throw new PackError('沒有要補的卡')
  return buildEnrichPrompt(new ContentGraph(content), { senseIds, learnLang: pack.lang, systemLang: opts.system, notes: [ANCHOR, opts.notes].filter(Boolean).join('\n') })
}

export function questionsPrompt(
  content: ContentData,
  pack: PackList,
  opts: SelectOptions & { notes?: string; types: QuestionType[]; count?: number },
): string {
  const senseIds = selectSenses(content, pack, 'questions', opts).map((w) => w.sense.id)
  if (!senseIds.length) throw new PackError('沒有要出題的卡')
  return buildQuestionPrompt(new ContentGraph(content), {
    senseIds, types: opts.types, count: opts.count ?? senseIds.length, learnLang: pack.lang, systemLang: opts.system, notes: opts.notes,
  })
}

/** 新增詞的 Prompt；這一包已有的詞略過，字庫已有的詞改用 add，不重做一張 */
export function wordsPrompt(content: ContentData, pack: PackList, opts: { system: string; words: string[]; limit: number; notes?: string }): string {
  const graph = new ContentGraph(content)
  const have = new Set(wordsOf(graph, pack).map((w) => normalizeForm(w.lexeme.form)))
  const fresh = [...new Set(opts.words)].filter((w) => !have.has(normalizeForm(w)))
  const inLibrary = fresh.filter((w) => graph.registeredForms(pack.lang, w).length)
  if (inLibrary.length) throw new PackError(`字庫已有這些詞，請用 add 加進名單：${inLibrary.join('、')}`)
  if (!fresh.length) throw new PackError('這些詞都已經在內容包裡')
  if (fresh.length > opts.limit) throw new PackError(`一次最多 ${opts.limit} 個新詞，這次有 ${fresh.length} 個，請分批`)
  const required = pack.lang === opts.system ? '每張卡至少一句例句。' : '每張卡都要寫 originalDefinition，且至少一句有翻譯的例句。'
  return buildCardPrompt({
    cardLang: pack.lang, systemLang: opts.system, topic: fresh.join('\n'), count: opts.limit, notes: [required, ANCHOR, opts.notes].filter(Boolean).join('\n'),
  })
}

/**
 * 直接修改（edits）：只寫要改的欄位，寫了就覆蓋；null 是清掉。
 * definitionTranslations、noteTranslations 依語言合併，其他語言保留；examples、collocations、tags 整欄取代。
 */
const senseEdit = senseSchema.pick({
  definition: true, definitionTranslations: true, note: true, noteTranslations: true, partOfSpeech: true,
  pronunciation: true, register: true, collocations: true, examples: true, tags: true,
}).shape
const nullable = Object.fromEntries(Object.entries(senseEdit).map(([k, s]) => {
  // 拿掉 default，否則沒寫的 examples、tags 會被補成空陣列而清掉原本的
  const base = s instanceof z.ZodDefault ? s.unwrap() : s
  return [k, (base as z.ZodType).nullable().optional()]
}))
const editSchema = z.strictObject({
  word: z.string().trim().min(1).optional(),
  senseId: z.string().optional(),
  etymology: lexemeSchema.shape.etymology.nullable(),
  ...nullable,
})

/** 匯出成可以直接改、再 apply 回去的檔案 */
export function dumpEdits(content: ContentData, pack: PackList, opts: SelectOptions) {
  const graph = new ContentGraph(content)
  const all = wordsOf(graph, pack)
  const skip = opts.skip ?? 0
  const picked = (opts.words ? byForms(all, opts.words) : all).slice(skip, skip + opts.limit)
  const ids = new Set(picked.map((w) => w.sense.id))
  return {
    edits: picked.map(({ lexeme, sense }) => ({
      word: lexeme.form,
      senseId: sense.id,
      ...(lexeme.etymology ? { etymology: lexeme.etymology } : {}),
      ...Object.fromEntries(Object.keys(senseEdit).flatMap((k) => (sense[k as keyof Sense] === undefined ? [] : [[k, sense[k as keyof Sense]]]))),
    })),
    questions: content.questions.filter((q) => q.lang === pack.lang && senseIdsOf(q).some((id) => ids.has(id))),
  }
}

export interface ApplyResult {
  content: ContentData
  pack: PackList
  /** 字庫已有同樣的卡，只加進這一包的名單 */
  listed: string[]
  report: Pick<MergeReport, 'added' | 'replaced'>
  /** 連到字庫沒有的詞：只留拼法（未註冊的詞），匯入後由卡庫裡同拼法的詞接上 */
  outsideLinks: { word: string; kind: RelationKind; form: string }[]
  /** 沒接上的關係：另一端在字庫裡有好幾個意思 */
  skippedRelations: { word: string; kind: RelationKind; form: string; reason: string }[]
  /** 已有的詞多了一個意思，請確認不是同一個意思換句話說 */
  newMeanings: string[]
  /** 字庫已有同樣題幹，略過 */
  duplicateQuestions: string[]
}

const slug = (form: string) => normalizeForm(form).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** 把一份回答或修改檔併進字庫與這一包的名單；任何一筆不對就整份丟出錯誤，不會只套用一半。 */
export function applyInput(existing: ContentData, pack: PackList, input: string, system: string, now: string): ApplyResult {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(extractJson(input)) as Record<string, unknown>
  } catch (err) {
    throw new PackError(`不是合法的 JSON：${(err as Error).message}`)
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new PackError('最外層要是物件，用 edits、cards、senses 或 questions 包起來')
  const known = ['edits', 'cards', 'senses', 'questions']
  const unknown = Object.keys(data).filter((k) => ![...known, 'format', 'version'].includes(k))
  if (unknown.length) throw new PackError(`不認得的欄位：${unknown.join('、')}（只接受 ${known.join('、')}）`)
  const has = (k: string) => {
    if (data[k] !== undefined && !Array.isArray(data[k])) throw new PackError(`${k} 必須是陣列`)
    return !!(data[k] as unknown[] | undefined)?.length
  }
  if (!known.map(has).some(Boolean)) throw new PackError('裡面沒有任何內容')

  // 改過或新增的詞與詞義；同一份檔案裡改兩次時接著上一次的結果改
  const lexemes = new Map<string, Lexeme>()
  const senses = new Map<string, Sense>()
  const incoming = emptyContent()
  const newMeanings: string[] = []
  /** 這次加進名單的卡 */
  const added: string[] = []
  const listed: string[] = []
  const issues: ValidationIssue[] = []
  const links: { from: string; word: string; kind: RelationKind; form: string }[] = []
  const graph = new ContentGraph(existing)
  const ownSenses = new Set(pack.senses)
  const senseOf = (id: string) => senses.get(id) ?? graph.word(id)?.sense
  const wordOf = (id: string): WordSense => ({ lexeme: graph.word(id)!.lexeme, sense: senseOf(id)! })
  const link = (from: string, word: string, item: Partial<Pick<AiCard, 'synonyms' | 'antonyms' | 'contrasts' | 'family'>>) => {
    const groups = { synonym: item.synonyms, antonym: item.antonyms, contrast: item.contrasts, family: item.family }
    for (const [kind, forms] of Object.entries(groups)) for (const form of forms ?? []) links.push({ from, word, kind: kind as RelationKind, form })
  }

  if (has('edits')) {
    ;(data.edits as unknown[]).forEach((item, i) => {
      const parsed = editSchema.safeParse(item)
      if (!parsed.success) {
        for (const issue of parsed.error.issues) issues.push({ path: ['edits', i, ...issue.path.map(String)].join('.'), message: issue.message })
        return
      }
      const { word, senseId, etymology, ...fields } = parsed.data
      const fail = (message: string) => issues.push({ path: `edits.${i}`, message })
      const matches = word ? graph.registeredForms(pack.lang, word).flatMap((l) => graph.sensesOf(l.id)).filter((s) => ownSenses.has(s.id)) : []
      if (!senseId && matches.length > 1) {
        fail(`${word} 有 ${matches.length} 個意思，請加上 senseId：${matches.map((s) => s.id).join('、')}`)
        return
      }
      const id = senseId ?? matches[0]?.id
      const target = id && ownSenses.has(id) ? graph.word(id) : undefined
      if (!target) return void fail(`找不到 ${senseId ?? word ?? '（word 或 senseId 至少要有一個）'}`)
      if (word && normalizeForm(word) !== normalizeForm(target.lexeme.form)) return void fail(`${senseId} 是 ${target.lexeme.form}，不是 ${word}`)
      const next: Record<string, unknown> = { ...senseOf(target.sense.id)! }
      for (const [k, v] of Object.entries(fields)) {
        if (v === null) delete next[k]
        else if (v !== undefined) next[k] = k.endsWith('Translations') ? { ...(next[k] as object | undefined), ...v } : v
      }
      senses.set(target.sense.id, next as Sense)
      if (etymology !== undefined) {
        const { etymology: _old, ...rest } = lexemes.get(target.lexeme.id) ?? target.lexeme
        lexemes.set(target.lexeme.id, { ...rest, ...(etymology ? { etymology } : {}), updatedAt: now })
      }
    })
  }

  if (has('senses')) {
    const allowed = ownSenses
    const parsed = parseEnrichReply(JSON.stringify({ senses: data.senses }), allowed, lockedSenseIds(graph, [...allowed], system))
    if (!parsed.ok) issues.push(...parsed.issues)
    else for (const item of parsed.items) {
      const word = wordOf(item.senseId)
      const next = enrichedSense(word, item, system)
      if (next) senses.set(item.senseId, next)
      link(item.senseId, word.lexeme.form, item)
    }
  }

  if (has('cards')) {
    const parsed = parseCardReply({ cards: data.cards }, { cardLang: pack.lang })
    if (!parsed.ok) issues.push(...parsed.issues)
    else {
      const mono = pack.lang === system
      const usedLexemes = new Set(existing.lexemes.map((l) => l.id))
      const usedSenses = new Set(existing.senses.map((s) => s.id))
      const created = new Map<string, Lexeme>()
      const free = (base: string, used: Set<string>, start: number, sep: string) => {
        let n = start
        let id = n < 0 ? base : `${base}${sep}${n}`
        while (used.has(id)) id = `${base}${sep}${++n}`
        used.add(id)
        return id
      }
      for (const card of parsed.cards) {
        const formId = normalizeForm(card.form)
        const old = graph.registeredForms(pack.lang, card.form)[0]
        const definitionOf = (s: Sense) => (mono ? s.definition : s.definitionTranslations?.[system])
        const same = old && graph.sensesOf(old.id).find((s) => definitionOf(s) === card.definition)
        // 卡已經在字庫（同一份回答貼兩次，或別的包做過）：不重做，只補還沒接上的關係
        if (same) {
          if (!ownSenses.has(same.id) && !added.includes(same.id)) {
            added.push(same.id)
            listed.push(card.form)
          }
          link(same.id, card.form, card)
          continue
        }
        let lexeme = old ?? created.get(formId)
        if (old) newMeanings.push(`${card.form}：${card.definition}`)
        if (!lexeme) {
          const base = `${pack.lang}.${slug(card.form) || globalThis.crypto.randomUUID().slice(0, 8)}`
          lexeme = {
            id: free(base, usedLexemes, -1, '.'), lang: pack.lang, form: card.form,
            ...(card.etymology ? { etymology: card.etymology } : {}), tags: [], createdAt: now, updatedAt: now,
          }
          created.set(formId, lexeme)
          lexemes.set(lexeme.id, lexeme)
        }
        const id = free(`s.${lexeme.id}`, usedSenses, 0, '.')
        added.push(id)
        const definition = mono ? card.definition : card.originalDefinition
        senses.set(id, {
          id, lexemeId: lexeme.id,
          ...(definition ? { definition } : {}),
          ...(mono ? {} : { definitionTranslations: { [system]: card.definition } }),
          ...(card.note ? (mono ? { note: card.note } : { noteTranslations: { [system]: card.note } }) : {}),
          ...(card.partOfSpeech ? { partOfSpeech: card.partOfSpeech } : {}),
          ...(card.register ? { register: card.register } : {}),
          ...(card.pronunciation ? { pronunciation: card.pronunciation } : {}),
          ...(card.collocations.length ? { collocations: card.collocations } : {}),
          examples: card.examples.map((e) => ({ text: e.text, ...(e.translation && !mono ? { translations: { [system]: e.translation } } : {}) })),
          // 標籤由名單決定，匯入時才加（shared/packLibrary.ts）
          tags: [], source: 'ai',
        })
        link(id, card.form, card)
      }
    }
  }

  const duplicateQuestions: string[] = []
  if (has('questions')) {
    const parsed = parseQuestionReply({ questions: data.questions }, {
      learnLang: pack.lang, systemLang: system, tags: [], knownSenseIds: new Set([...ownSenses, ...senses.keys()]),
    })
    if (!parsed.ok) issues.push(...parsed.issues)
    else {
      const keyOf = (q: Question) => `${q.type}\0${q.prompt.trim()}`
      const seen = new Map(existing.questions.map((q) => [keyOf(q), q.id]))
      for (const q of parsed.questions) {
        const dup = seen.get(keyOf(q))
        if (dup !== undefined && dup !== q.id) {
          duplicateQuestions.push(q.prompt)
          continue
        }
        seen.set(keyOf(q), q.id)
        incoming.questions.push(q)
      }
    }
  }
  if (issues.length) throw new PackError('沒通過驗證，沒有套用任何內容', issues)

  incoming.lexemes = [...lexemes.values()]
  incoming.senses = [...senses.values()]

  // 字庫裡有的詞直接接；沒有的詞只留拼法（未註冊的詞，不是卡），難字才連得到比較簡單的詞
  const outsideLinks: ApplyResult['outsideLinks'] = []
  const skippedRelations: ApplyResult['skippedRelations'] = []
  const all = new Map([...existing.lexemes, ...incoming.lexemes].map((l) => [l.id, l]))
  const sensesByForm = new Map<string, string[]>()
  for (const s of new Map([...existing.senses, ...incoming.senses].map((x) => [x.id, x])).values()) {
    if (graph.isUnregistered(s.lexemeId)) continue
    const form = normalizeForm(all.get(s.lexemeId)!.form)
    sensesByForm.set(form, [...(sensesByForm.get(form) ?? []), s.id])
  }
  const pairKey = (a: string, b: string) => [a, b].sort().join('\0')
  const linked = new Set(existing.relations.map((r) => pairKey(r.from, r.to)))
  for (const { from, word, kind, form } of links) {
    const targets = sensesByForm.get(normalizeForm(form)) ?? []
    const outside = placeholderIds(pack.lang, form)
    if (linked.has(pairKey(from, outside.senseId))) continue
    if (targets.includes(from) || targets.some((to) => linked.has(pairKey(from, to)))) continue
    if (targets.length > 1) {
      skippedRelations.push({ word, kind, form, reason: `有 ${targets.length} 個意思` })
      continue
    }
    const to = targets[0] ?? outside.senseId
    if (!targets.length) {
      outsideLinks.push({ word, kind, form })
      if (!all.has(outside.lexemeId)) {
        const lexeme: Lexeme = { id: outside.lexemeId, lang: pack.lang, form: form.trim(), tags: [], createdAt: now, updatedAt: now }
        all.set(lexeme.id, lexeme)
        incoming.lexemes.push(lexeme)
        incoming.senses.push({ id: outside.senseId, lexemeId: lexeme.id, examples: [], tags: [], source: 'ai' })
      }
    }
    linked.add(pairKey(from, to))
    incoming.relations.push({ from, type: relationTypeOf(kind), to })
  }

  const parsed = parseExchangeFile({ format: 'noema', version: EXCHANGE_VERSION, ...incoming }, now)
  if (!parsed.ok) throw new PackError('沒通過驗證，沒有套用任何內容', parsed.issues)
  const { result: merged, report } = mergeContent(existing, parsed.value, {}, 'incoming')
  // 之前只留拼法的詞這次成了字庫的卡：連到它的關係接過去
  const result = adoptPlaceholders(merged).content
  const refs = checkReferences(result)
  if (refs.length) throw new PackError('參照錯誤，沒有套用任何內容', refs)
  return { content: result, pack: { ...pack, senses: [...pack.senses, ...added] }, listed, report: { added: report.added, replaced: report.replaced }, outsideLinks, skippedRelations, newMeanings, duplicateQuestions }
}

/** 把字庫已有的詞加進名單；有好幾個意思時要用 senseIds 指定 */
export function addWords(content: ContentData, pack: PackList, words: string[], senseIds: string[] = []): { pack: PackList; listed: string[] } {
  const graph = new ContentGraph(content)
  const have = new Set(pack.senses)
  const picked: string[] = []
  const issues: ValidationIssue[] = []
  for (const id of senseIds) {
    const word = graph.word(id)
    if (!word || graph.isUnregistered(word.lexeme.id)) issues.push({ path: id, message: '字庫裡沒有這張卡' })
    else picked.push(id)
  }
  for (const word of words) {
    const senses = graph.registeredForms(pack.lang, word).flatMap((l) => graph.sensesOf(l.id))
    if (!senses.length) issues.push({ path: word, message: '字庫裡沒有這個詞，請用 prompt … words 新增' })
    else if (senses.length === 1) picked.push(senses[0].id)
    else issues.push({ path: word, message: `有 ${senses.length} 個意思，請用 --senses 指定：${senses.map((s) => `${s.id}（${s.definition ?? Object.values(s.definitionTranslations ?? {})[0] ?? ''}）`).join('、')}` })
  }
  if (issues.length) throw new PackError('沒有加入任何詞', issues)
  const listed = [...new Set(picked)].filter((id) => !have.has(id))
  return { pack: { ...pack, senses: [...pack.senses, ...listed] }, listed }
}
