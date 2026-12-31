/**
 * 補充：替缺定義（鎖住的卡）、詞性、語體、讀音（要標音的語言）、用法說明（系統語言那一份，見 graph.ts 的 definitionIn、noteIn）、例句或關係的詞義，請 LLM 補上。
 * 關係（同義、反義、容易混淆、翻譯）只寫詞，前端接到卡庫裡已有的詞，沒有的建成未註冊的詞（shared/placeholders.ts）。
 * 和出題一樣有兩種用法：LLM API（/api/ai/enrich）或 Prompt Bridge（複製 Prompt、貼回回答）。
 * 這裡只組 Prompt、解析回答、把回答併進詞義；寫入一律由前端送 /api/import（shared/exchange.ts）。
 * 預設只補缺的：已有的定義與用法說明不覆蓋，已有的例句保留，新例句接在後面。
 * overwrite（使用者打開「覆蓋原本內容」）：定義、詞性、語體、讀音、用法說明與例句整份重寫；關係仍然只加不刪。
 */
import { originalDefinitionRule, senseQualityRules } from './cardBridge.ts'
import type { ValidationIssue } from './exchange.ts'
import { definitionIn, noteIn, withDefinitionIn, withNoteIn, type ContentGraph, type WordSense } from './graph.ts'
import { languageName, PRONUNCIATION_STYLES } from './languages.ts'
import { EXCHANGE_VERSION, PARTS_OF_SPEECH, REGISTERS, type ExchangeFile, type Sense } from './model.ts'
import { extractJson } from './questionBridge.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'

/** 一次最多送幾個詞義：太多時 LLM 容易漏寫或格式出錯 */
export const ENRICH_BATCH_LIMIT = 15

/** 缺系統語言的定義，也就是鎖住的卡（和 ContentGraph.missing 同一個條件） */
export function missingDefinition(word: WordSense, systemLang: string): boolean {
  return !definitionIn(word, systemLang)
}

export const META_FIELDS = ['partOfSpeech', 'register', 'pronunciation'] as const
export type MetaField = (typeof META_FIELDS)[number]

/** 沒寫的詞性、語體、讀音；照拼寫就讀得出來的語言（PRONUNCIATION_STYLES 沒列的）不算缺讀音 */
export function missingMeta(word: WordSense): MetaField[] {
  return META_FIELDS.filter((f) => !word.sense[f] && (f !== 'pronunciation' || word.lexeme.lang in PRONUNCIATION_STYLES['zh-Hant']))
}

/** 這次要 LLM 寫的詞性、語體、讀音：平常只有缺的，覆蓋時全部 */
function requestedMeta(word: WordSense, overwrite = false): MetaField[] {
  return overwrite ? META_FIELDS.filter((f) => f !== 'pronunciation' || word.lexeme.lang in PRONUNCIATION_STYLES['zh-Hant']) : missingMeta(word)
}

/** 要補的：缺系統語言的定義（鎖住的卡）、詞性、語體、讀音、用法說明、例句，或（給了 graph 時）一條關係都沒有。 */
export function needsEnrichment(word: WordSense, systemLang: string, graph?: ContentGraph): boolean {
  return missingDefinition(word, systemLang) || missingMeta(word).length > 0 || !noteIn(word, systemLang) || word.sense.examples.length === 0 || (!!graph && missingRelations(graph, word))
}

/** 某語言要補的詞義，鎖住的排在最前面（不補就不能複習）；未註冊的詞不算。overwrite：不缺的也列（可以整份重寫）。 */
export function enrichCandidates(graph: ContentGraph, lang: string, systemLang: string, overwrite = false): WordSense[] {
  const list = graph.content.lexemes
    .filter((l) => l.lang === lang && !graph.isUnregistered(l.id))
    .flatMap((lexeme) => graph.sensesOf(lexeme.id).map((sense) => ({ lexeme, sense })))
    .filter((w) => overwrite || needsEnrichment(w, systemLang, graph))
  const locked = (w: WordSense) => missingDefinition(w, systemLang)
  return [...list.filter(locked), ...list.filter((w) => !locked(w))]
}

/** 這批詞義裡鎖住的（回答一定要有定義）；overwrite 時每個都要重寫定義 */
export function lockedSenseIds(graph: ContentGraph, senseIds: readonly string[], systemLang: string, overwrite = false): Set<string> {
  if (overwrite) return new Set(senseIds)
  return new Set(senseIds.filter((id) => graph.missing(id, systemLang).length > 0))
}

/** 一條關係都沒有（同義、反義、容易混淆、翻譯都沒有） */
export function missingRelations(graph: ContentGraph, word: WordSense): boolean {
  return graph.neighbors(word.sense.id).length === 0
}

export interface EnrichPromptOptions {
  senseIds: string[]
  learnLang: string
  systemLang: string
  /** 使用者另外的要求，例：「例句偏口語」 */
  notes?: string
  /** 重寫已有的內容，不只補缺的 */
  overwrite?: boolean
}

/** Prompt 的文字：跟著介面語言（shared/i18n.ts）；規則與輸出格式兩種語言一樣 */
const P = defineMessages({
  'zh-Hant': {
    word: '詞', definition: '定義', ownDef: (l: string) => `${l}定義`, translations: (l: string) => `${l}翻譯`,
    hasNote: '已有補充說明（不用再寫）', hasExamples: '已有例句（不要重複）', sep: '：',
    hasRelations: '已有關係（不要重複）',
    noDefinition: (l: string) => `缺${l}定義，要寫 definition`, noMeta: '還要寫', hasPos: '詞性', others: '這個詞的其他意思（不要寫成這些）',
    rel: { synonym: '同義', antonym: '反義', contrast: '容易混淆', family: '同詞族', translation: '翻譯' } as Record<string, string>,
    intro: (learn: string, system: string) => `你是${learn}老師。請替下面每個詞義補上缺的定義、「補充說明」、例句與相關的詞，給母語是${system}的學習者。`,
    rulesHead: '## 規則',
    rules: (learn: string, system: string, mono: boolean) => [
      `1. note（補充說明）用${system}寫，1–2 句：語感、正式程度、常見搭配、和近義詞的差別、地區差異或詞根構詞，挑對學習者最有用的。不要重複定義。已有補充說明的詞義不用寫 note。`,
      `2. examples 給 1–2 句${learn}例句，自然、有語境，看得出這個意思（不是這個詞的其他意思）。${mono ? '' : `每句附 translation（${system}翻譯）。`}不要和已有的例句重複。`,
      `3. synonyms、antonyms、contrasts 只寫${learn}裡真的常用、而且是這個意思的詞（只寫詞，不加說明）；有的話寫，沒有就留空陣列，不要硬湊。contrasts 是容易和它搞混的詞（拼法、讀音或意思相近），已在 synonyms 或 antonyms 出現的詞不要放進 contrasts。family（同詞族，選填）是這個意思派生出來或同詞根的${learn}詞（例：liable → liability、悲 → 悲傷）；拼寫變體與詞形變化（過去式、複數）不算。已有的關係不要重複。`,
      mono ? '4. 這次不需要 translations（留空陣列）。' : `4. translations 是這個意思的${system}對應詞，只寫辭典形的詞（中文形容詞不加尾綴「的」），多個對應詞各寫一筆；已有的翻譯不要重複。`,
      '5. 只針對下面列出的 senseId，每個都要回；senseId 照抄。',
      `6. definition 用${system}寫一句，講清楚這一個意思，不寫詞性。標了「缺${system}定義」的詞義一定要寫，依列出的原文定義、例句判斷是哪個意思；其他詞義不要寫 definition。`,
    ],
    current: (what: string) => `目前的${what}`,
    note: '補充說明', examples: '例句', meta: '詞性／語體／讀音',
    introOver: (learn: string, system: string) => `你是${learn}詞典編輯。下面每個詞義的單字卡都要整份重寫，給母語是${system}的學習者。目前的內容只供判斷是哪個意思，寫得不夠正式或不準確的地方請改掉。`,
    noteOver: (system: string) => `1. note（補充說明）用${system}重寫，1–2 句：語感、正式程度、常見搭配、和近義詞的差別、地區差異或詞根構詞，挑對學習者最有用的。不要重複定義。`,
    examplesOver: (learn: string, system: string, mono: boolean) => `2. examples 給 1–2 句${learn}例句，自然、有語境，看得出這個意思。${mono ? '' : `每句附 translation（${system}翻譯）。`}會取代目前的例句；目前的例句夠好時可以照抄。`,
    definitionOver: (system: string, original: string) => `6. 每個詞義都要寫 definition，用${system}寫一句，像正式詞典的釋義：書面語、精確、完整，不用口語、不寫詞性，也不要只列同義詞。保持原本的意思，不要換成別的意思，也不要把其他意思併進來。${original}`,
    metaRule: (pos: string, regs: string, style?: string) =>
      `7. 標了「還要寫」的欄位一定要寫，沒標的不要寫。partOfSpeech 是這個意思的詞性，只能是 ${pos} 其中一個（成語、慣用語用 idiom，量詞用 classifier）。register 是語體，只能是 ${regs} 其中一個（正式、中性、口語），沒有特別傾向就寫 neutral。${style ? `pronunciation 是這個意思的讀音，用${style}；一詞多讀時寫這個意思的讀法。` : ''}`,
    formatHead: '## 輸出格式',
    format: '只輸出一個 JSON（可以放在 ```json 區塊裡），不要輸出其他文字：',
    sensesHead: '## 詞義',
  },
  en: {
    word: 'Word', definition: 'Definition', ownDef: (l: string) => `${l} definition`, translations: (l: string) => `${l} translations`,
    hasNote: 'Existing usage note (no need to write one)', hasExamples: "Existing examples (don't repeat)", sep: ': ',
    hasRelations: "Existing related words (don't repeat)",
    noDefinition: (l: string) => `no ${l} definition; write definition`, noMeta: 'Also write', hasPos: 'Part of speech', others: "This word's other meanings (don't write these)",
    rel: { synonym: 'synonym', antonym: 'antonym', contrast: 'easily confused', family: 'word family', translation: 'translation' } as Record<string, string>,
    intro: (learn: string, system: string) => `You teach ${learn}. For each meaning below, fill in the missing definition, usage note, examples and related words for a learner whose native language is ${system}.`,
    rulesHead: '## Rules',
    rules: (learn: string, system: string, mono: boolean) => [
      `1. note (usage note) is 1–2 sentences in ${system}: nuance, formality, common collocations, how it differs from near-synonyms, regional use or word formation, whichever helps the learner most. Don't repeat the definition. Skip note for meanings that already have one.`,
      `2. examples: 1–2 natural ${learn} sentences with context that show this meaning (not the word's other meanings).${mono ? '' : ` Give each a translation in ${system}.`} Don't repeat existing examples.`,
      `3. synonyms, antonyms and contrasts list only words really used in ${learn} for this meaning (words only, no notes); include them only if they genuinely exist, otherwise leave an empty array — don't force it. contrasts are words easily confused with it (similar spelling, pronunciation, or meaning); do not put words already in synonyms or antonyms into contrasts. family (word family, optional) lists ${learn} words derived from or sharing the root of this meaning (e.g. liable → liability); spelling variants and inflections (past tense, plurals) don't count. Don't repeat existing related words.`,
      mono ? '4. translations are not needed this time (empty array).' : `4. translations are ${system} equivalents of this meaning, dictionary-form words only (for Chinese, omit the adjective suffix 「的」), one entry per equivalent; don't repeat existing translations.`,
      '5. Answer every senseId listed below and only those; copy each senseId exactly.',
      `6. definition is one sentence in ${system} that makes this one meaning clear, without the part of speech. It is required for meanings marked "no ${system} definition"; use the listed original definition and examples to tell which meaning it is. Leave definition out for all others.`,
    ],
    current: (what: string) => `Current ${what}`,
    note: 'usage note', examples: 'examples', meta: 'part of speech / register / pronunciation',
    introOver: (learn: string, system: string) => `You edit a ${learn} dictionary. Rewrite the whole flashcard for each meaning below, for a learner whose native language is ${system}. The current content is only there to show which meaning it is; fix anything informal or inaccurate.`,
    noteOver: (system: string) => `1. note (usage note): rewrite it in 1–2 sentences in ${system}: nuance, formality, common collocations, how it differs from near-synonyms, regional use or word formation, whichever helps the learner most. Don't repeat the definition.`,
    examplesOver: (learn: string, system: string, mono: boolean) => `2. examples: 1–2 natural ${learn} sentences with context that show this meaning.${mono ? '' : ` Give each a translation in ${system}.`} They replace the current examples; you may keep a current one that is good enough.`,
    definitionOver: (system: string, original: string) => `6. definition is required for every meaning: one sentence in ${system}, written like a formal dictionary entry: precise, complete and in a formal register, without colloquial wording or the part of speech, and not just a list of synonyms. Keep the same meaning; don't switch to another one or merge others in.${original && ` ${original}`}`,
    metaRule: (pos: string, regs: string, style?: string) =>
      `7. Fields listed after "Also write" are required; leave them out where not listed. partOfSpeech is this meaning's part of speech, one of ${pos} (use idiom for idioms and set phrases, classifier for measure words). register is one of ${regs}; use neutral when there is no particular tendency.${style ? ` pronunciation is this meaning's reading in ${style}; if the word has several readings, give the one for this meaning.` : ''}`,
    formatHead: '## Output format',
    format: 'Output a single JSON object only (a ```json block is fine), nothing else:',
    sensesHead: '## Meanings',
  },
})

export function buildEnrichPrompt(graph: ContentGraph, opts: EnrichPromptOptions, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(P, uiLang)
  const learn = languageName(opts.learnLang)
  const system = languageName(opts.systemLang)
  const mono = opts.learnLang === opts.systemLang
  const overwrite = !!opts.overwrite
  /** 覆蓋時已有的內容標成「目前的…」，不寫「不用再寫」「不要重複」 */
  const label = (existing: string, what: string) => (overwrite ? t.current(what) : existing)
  const words = opts.senseIds.flatMap((sid) => {
    const word = graph.word(sid)
    if (!word) return []
    const line = (label: string, value: string) => `  ${label}${t.sep}${value}`
    const parts = [`- senseId: ${sid}`, line(t.word, word.lexeme.form)]
    if (word.sense.partOfSpeech) parts.push(line(t.hasPos, word.sense.partOfSpeech))
    const definition = definitionIn(word, opts.systemLang)
    if (definition) parts.push(line(label(t.definition, t.definition), definition))
    else parts.push(`  ${t.noDefinition(system)}`)
    const known = overwrite ? [word.sense.register, word.sense.pronunciation].filter(Boolean).join(' / ') : ''
    if (known) parts.push(line(t.current(t.meta), known))
    const meta = requestedMeta(word, overwrite)
    if (meta.length) parts.push(line(t.noMeta, meta.join(', ')))
    if (!mono && word.sense.definition && word.lexeme.lang !== opts.systemLang) parts.push(line(label(t.ownDef(learn), t.ownDef(learn)), word.sense.definition))
    const translations = mono ? '' : graph.translations(sid, opts.systemLang).map((w) => w.lexeme.form).join(' / ')
    if (translations) parts.push(line(t.translations(system), translations))
    const note = noteIn(word, opts.systemLang)
    if (note) parts.push(line(label(t.hasNote, t.note), note))
    if (word.sense.examples.length) parts.push(line(label(t.hasExamples, t.examples), word.sense.examples.map((e) => e.text).join(' / ')))
    const related = graph
      .neighbors(sid)
      .filter((n) => n.kind !== 'translation')
      .map((n) => `${t.rel[n.kind]} ${n.lexeme.form}`)
    if (related.length) parts.push(line(t.hasRelations, related.join(' / ')))
    // 一律附上其他意思：只補例句或關係時沒列的話，LLM 會把別的意思的同義詞寫進來（2026-12-30）
    const others = graph
      .sensesOf(word.lexeme.id)
      .filter((s) => s.id !== sid)
      .flatMap((sense) => definitionIn({ lexeme: word.lexeme, sense }, opts.systemLang) ?? sense.definition ?? [])
    if (others.length) parts.push(line(t.others, others.join(' / ')))
    return [parts.join('\n')]
  })
  const gaps = new Set(opts.senseIds.flatMap((sid) => { const word = graph.word(sid); return word ? requestedMeta(word, overwrite) : [] }))
  const rules = t.rules(learn, system, mono)
  if (overwrite) {
    rules[0] = t.noteOver(system)
    rules[1] = t.examplesOver(learn, system, mono)
    rules[5] = t.definitionOver(system, mono ? '' : originalDefinitionRule(opts.learnLang, uiLang))
  }
  const example = {
    senses: [
      {
        senseId: opts.senseIds[0] ?? 'sense.id',
        ...(lockedSenseIds(graph, opts.senseIds, opts.systemLang, overwrite).size ? { definition: '…' } : {}),
        ...(overwrite && !mono ? { originalDefinition: '…' } : {}),
        ...(gaps.has('partOfSpeech') ? { partOfSpeech: 'noun' } : {}),
        ...(gaps.has('register') ? { register: 'neutral' } : {}),
        ...(gaps.has('pronunciation') ? { pronunciation: '…' } : {}),
        note: '…',
        examples: [mono ? { text: '…' } : { text: '…', translation: '…' }],
        synonyms: ['…'],
        antonyms: [],
        contrasts: [],
        family: [],
        translations: mono ? [] : ['…'],
      },
    ],
  }
  return [
    (overwrite ? t.introOver : t.intro)(learn, system),
    '',
    t.rulesHead,
    ...rules,
    ...(gaps.size ? [t.metaRule(PARTS_OF_SPEECH.join(', '), REGISTERS.join(', '), gaps.has('pronunciation') ? PRONUNCIATION_STYLES[uiLang][opts.learnLang] : undefined)] : []),
    ...(opts.notes?.trim() ? [`${gaps.size ? 8 : 7}. ${opts.notes.trim()}`] : []),
    '',
    ...senseQualityRules(uiLang),
    '',
    t.formatHead,
    t.format,
    '',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    '',
    t.sensesHead,
    ...words,
  ].join('\n')
}

/** LLM 對一個詞義的補充 */
export interface SenseEnrichment {
  senseId: string
  /** 系統語言的定義；只有鎖住的詞義需要 */
  definition?: string
  /** 詞本身語言的定義；只有覆蓋時才用 */
  originalDefinition?: string
  /** 平常只補空的；寫錯的值當成沒寫，那張卡會留在清單裡 */
  partOfSpeech?: Sense['partOfSpeech']
  register?: Sense['register']
  pronunciation?: string
  note?: string
  examples: { text: string; translation?: string }[]
  /** 同語言的相關詞（只有詞）；翻譯是系統語言的詞 */
  synonyms?: string[]
  antonyms?: string[]
  contrasts?: string[]
  /** 同詞族（選填） */
  family?: string[]
  translations?: string[]
}

export type EnrichReplyResult = { ok: true; items: SenseEnrichment[] } | { ok: false; issues: ValidationIssue[] }

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** 解析 LLM 的回答；只接受 allowed 裡的 senseId。locked 是鎖住的詞義：回答沒寫定義就算錯，不會悄悄漏掉。 */
export function parseEnrichReply(input: string, allowed: ReadonlySet<string>, locked: ReadonlySet<string> = new Set()): EnrichReplyResult {
  if (!input.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(input))
  } catch (err) {
    return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
  }
  const list = Array.isArray(raw) ? raw : typeof raw === 'object' && raw !== null ? (raw as { senses?: unknown }).senses : undefined
  if (!Array.isArray(list) || !list.length) return { ok: false, issues: [{ path: 'senses', message: '找不到詞義陣列（senses）' }] }

  const issues: ValidationIssue[] = []
  const items: SenseEnrichment[] = []
  list.forEach((entry, i) => {
    const at = (field?: string) => `第 ${i + 1} 個${field ? ` · ${field}` : ''}`
    if (typeof entry !== 'object' || entry === null) {
      issues.push({ path: at(), message: '不是物件' })
      return
    }
    const e = entry as Record<string, unknown>
    const senseId = str(e.senseId)
    if (!senseId || !allowed.has(senseId)) {
      issues.push({ path: at('senseId'), message: senseId ? `不是這次要補的詞義：${senseId}` : '缺少 senseId' })
      return
    }
    const definition = str(e.definition)
    if (!definition && locked.has(senseId)) {
      issues.push({ path: at('definition'), message: '缺少 definition' })
      return
    }
    const originalDefinition = str(e.originalDefinition)
    const examples = (Array.isArray(e.examples) ? e.examples : []).flatMap((x) => {
      const ex = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {}
      const text = str(ex.text)
      if (!text) return []
      const translation = str(ex.translation)
      return [translation ? { text, translation } : { text }]
    })
    const note = str(e.note)
    const words = (v: unknown) => {
      const seen = new Set<string>()
      return (Array.isArray(v) ? v : []).flatMap((x) => {
        const w = str(typeof x === 'object' && x !== null ? (x as Record<string, unknown>).form : x)
        if (!w || seen.has(w.toLowerCase())) return []
        seen.add(w.toLowerCase())
        return [w]
      })
    }
    const synonyms = words(e.synonyms)
    const antonyms = words(e.antonyms)
    const stronger = new Set([...synonyms, ...antonyms].map((w) => w.toLowerCase()))
    const contrasts = words(e.contrasts).filter((w) => !stronger.has(w.toLowerCase()))
    const translations = words(e.translations)
    const family = words(e.family)
    const relations = { synonyms, antonyms, contrasts, family, translations }
    const anyRelation = Object.values(relations).some((list) => list.length)
    const partOfSpeech = PARTS_OF_SPEECH.find((p) => p === str(e.partOfSpeech))
    const register = REGISTERS.find((r) => r === str(e.register))
    const pronunciation = str(e.pronunciation)
    const meta = { ...(partOfSpeech ? { partOfSpeech } : {}), ...(register ? { register } : {}), ...(pronunciation ? { pronunciation } : {}) }
    if (!definition && !note && !examples.length && !anyRelation && !Object.keys(meta).length) return
    items.push({ senseId, ...(definition ? { definition } : {}), ...(originalDefinition ? { originalDefinition } : {}), ...meta, ...(note ? { note } : {}), examples, ...(anyRelation ? relations : {}) })
  })
  if (issues.length) return { ok: false, issues }
  if (!items.length) return { ok: false, issues: [{ path: 'senses', message: '回答裡沒有任何可以補的內容' }] }
  return { ok: true, items }
}

/**
 * 把補充併進詞義：定義只補鎖住的；詞性、語體、讀音只補空的；用法說明寫進系統語言那一份（詞和系統語言同語言時是 note），已有的不覆蓋；
 * 例句去重後接在後面，詞和系統語言不同時附上翻譯。沒有新東西的詞義回傳 undefined。
 * overwrite：回答有寫的欄位都取代原本的，沒寫的保留原本的（不會清空）。
 */
export function enrichedSense(word: WordSense, item: SenseEnrichment, systemLang: string, overwrite = false): Sense | undefined {
  if (overwrite) return rewrittenSense(word, item, systemLang)
  const { sense } = word
  const mono = word.lexeme.lang === systemLang
  const texts = new Set(sense.examples.map((e) => e.text))
  const added = item.examples
    .filter((e) => !texts.has(e.text))
    .map((e) => (e.translation && !mono ? { text: e.text, translations: { [systemLang]: e.translation } } : { text: e.text }))
  const note = noteIn(word, systemLang) ? undefined : item.note
  const definition = missingDefinition(word, systemLang) ? item.definition : undefined
  const meta = Object.fromEntries(missingMeta(word).flatMap((f) => (item[f] ? [[f, item[f]]] : [])))
  if (!definition && !note && !added.length && !Object.keys(meta).length) return undefined
  const defined = definition ? withDefinitionIn(word, systemLang, definition) : sense
  const base = note ? withNoteIn({ ...word, sense: defined }, systemLang, note) : defined
  return { ...base, ...meta, examples: [...sense.examples, ...added] }
}

function rewrittenSense(word: WordSense, item: SenseEnrichment, systemLang: string): Sense | undefined {
  const { lexeme, sense } = word
  const mono = lexeme.lang === systemLang
  let next: Sense = { ...sense }
  if (item.definition) next = withDefinitionIn({ lexeme, sense: next }, systemLang, item.definition)
  if (!mono && item.originalDefinition) next = { ...next, definition: item.originalDefinition }
  if (item.note) next = withNoteIn({ lexeme, sense: next }, systemLang, item.note)
  next = { ...next, ...Object.fromEntries(requestedMeta(word, true).flatMap((f) => (item[f] ? [[f, item[f]]] : []))) }
  if (item.examples.length) {
    const before = new Map(sense.examples.map((e) => [e.text, e]))
    next.examples = item.examples.map((e) => {
      // 照抄的例句保留其他語言的翻譯
      const kept = before.get(e.text) ?? { text: e.text }
      return e.translation && !mono ? { ...kept, translations: { ...kept.translations, [systemLang]: e.translation } } : kept
    })
  }
  const shown = (s: Sense) =>
    JSON.stringify([s.definition, definitionIn({ lexeme, sense: s }, systemLang), noteIn({ lexeme, sense: s }, systemLang), META_FIELDS.map((f) => s[f]), s.examples.map((e) => [e.text, e.translations?.[systemLang]])])
  return shown(next) === shown(sense) ? undefined : next
}

/** 要寫入的交換格式檔案與覆蓋設定（以這份為準覆蓋原本的詞義）。關係用的新詞與新關係由前端另外併進 file。 */
export function enrichmentFile(senses: Sense[]): { file: ExchangeFile; resolutions: Record<string, 'incoming'> } {
  return {
    file: { format: 'noema', version: EXCHANGE_VERSION, lexemes: [], senses, relations: [], symbols: [], grammar: [], stories: [], passages: [], questions: [] },
    resolutions: Object.fromEntries(senses.map((s) => [`senses:${s.id}`, 'incoming' as const])),
  }
}
