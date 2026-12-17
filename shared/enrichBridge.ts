/**
 * 補充用法與例句：替已經有定義、但缺用法說明（系統語言那一份，見 graph.ts 的 noteIn）或例句的詞義，請 LLM 補上。
 * 和出題一樣有兩種用法：LLM API（/api/ai/enrich）或 Prompt Bridge（複製 Prompt、貼回回答）。
 * 這裡只組 Prompt、解析回答、把回答併進詞義；寫入一律由前端送 /api/import（shared/exchange.ts）。
 * 只補缺的：已有的用法說明不覆蓋，已有的例句保留，新例句接在後面。
 */
import type { ValidationIssue } from './exchange.ts'
import { definitionIn, noteIn, withNoteIn, type ContentGraph, type WordSense } from './graph.ts'
import { languageName } from './languages.ts'
import { EXCHANGE_VERSION, type ExchangeFile, type Sense } from './model.ts'
import { extractJson } from './questionBridge.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'

/** 一次最多送幾個詞義：太多時 LLM 容易漏寫或格式出錯 */
export const ENRICH_BATCH_LIMIT = 15

/** 要補的：有系統語言的定義（沒鎖住），但缺用法說明或例句。 */
export function needsEnrichment(word: WordSense, systemLang: string): boolean {
  return !!definitionIn(word, systemLang) && (!noteIn(word, systemLang) || word.sense.examples.length === 0)
}

export interface EnrichPromptOptions {
  senseIds: string[]
  learnLang: string
  systemLang: string
  /** 使用者另外的要求，例：「例句偏口語」 */
  notes?: string
}

/** Prompt 的文字：跟著介面語言（shared/i18n.ts）；規則與輸出格式兩種語言一樣 */
const P = defineMessages({
  'zh-Hant': {
    word: '詞', definition: '定義', ownDef: (l: string) => `${l}定義`, translations: (l: string) => `${l}翻譯`,
    hasNote: '已有補充說明（不用再寫）', hasExamples: '已有例句（不要重複）', sep: '：',
    intro: (learn: string, system: string) => `你是${learn}老師。下面每個詞義都已經有定義，請替它補上「補充說明」與例句，給母語是${system}的學習者。`,
    rulesHead: '## 規則',
    rules: (learn: string, system: string, mono: boolean) => [
      `1. note（補充說明）用${system}寫，1–2 句：語感、正式程度、常見搭配、和近義詞的差別、地區差異或詞根構詞，挑對學習者最有用的。不要重複定義。已有補充說明的詞義不用寫 note。`,
      `2. examples 給 1–2 句${learn}例句，自然、有語境，看得出這個意思（不是這個詞的其他意思）。${mono ? '' : `每句附 translation（${system}翻譯）。`}不要和已有的例句重複。`,
      '3. 只針對下面列出的 senseId，每個都要回；senseId 照抄。',
    ],
    formatHead: '## 輸出格式',
    format: '只輸出一個 JSON（可以放在 ```json 區塊裡），不要輸出其他文字：',
    sensesHead: '## 詞義',
  },
  en: {
    word: 'Word', definition: 'Definition', ownDef: (l: string) => `${l} definition`, translations: (l: string) => `${l} translations`,
    hasNote: 'Existing usage note (no need to write one)', hasExamples: "Existing examples (don't repeat)", sep: ': ',
    intro: (learn: string, system: string) => `You teach ${learn}. Each meaning below already has a definition. Add a usage note and examples for a learner whose native language is ${system}.`,
    rulesHead: '## Rules',
    rules: (learn: string, system: string, mono: boolean) => [
      `1. note (usage note) is 1–2 sentences in ${system}: nuance, formality, common collocations, how it differs from near-synonyms, regional use or word formation, whichever helps the learner most. Don't repeat the definition. Skip note for meanings that already have one.`,
      `2. examples: 1–2 natural ${learn} sentences with context that show this meaning (not the word's other meanings).${mono ? '' : ` Give each a translation in ${system}.`} Don't repeat existing examples.`,
      '3. Answer every senseId listed below and only those; copy each senseId exactly.',
    ],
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
  const words = opts.senseIds.flatMap((sid) => {
    const word = graph.word(sid)
    if (!word) return []
    const line = (label: string, value: string) => `  ${label}${t.sep}${value}`
    const parts = [`- senseId: ${sid}`, line(t.word, word.lexeme.form)]
    const definition = definitionIn(word, opts.systemLang)
    if (definition) parts.push(line(t.definition, definition))
    if (!mono && word.sense.definition && word.lexeme.lang !== opts.systemLang) parts.push(line(t.ownDef(learn), word.sense.definition))
    const translations = mono ? '' : graph.translations(sid, opts.systemLang).map((w) => w.lexeme.form).join(' / ')
    if (translations) parts.push(line(t.translations(system), translations))
    const note = noteIn(word, opts.systemLang)
    if (note) parts.push(line(t.hasNote, note))
    if (word.sense.examples.length) parts.push(line(t.hasExamples, word.sense.examples.map((e) => e.text).join(' / ')))
    return [parts.join('\n')]
  })
  const example = {
    senses: [
      {
        senseId: opts.senseIds[0] ?? 'sense.id',
        note: '…',
        examples: [mono ? { text: '…' } : { text: '…', translation: '…' }],
      },
    ],
  }
  return [
    t.intro(learn, system),
    '',
    t.rulesHead,
    ...t.rules(learn, system, mono),
    ...(opts.notes?.trim() ? [`4. ${opts.notes.trim()}`] : []),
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
  note?: string
  examples: { text: string; translation?: string }[]
}

export type EnrichReplyResult = { ok: true; items: SenseEnrichment[] } | { ok: false; issues: ValidationIssue[] }

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** 解析 LLM 的回答；只接受 allowed 裡的 senseId。 */
export function parseEnrichReply(input: string, allowed: ReadonlySet<string>): EnrichReplyResult {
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
    const examples = (Array.isArray(e.examples) ? e.examples : []).flatMap((x) => {
      const ex = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {}
      const text = str(ex.text)
      if (!text) return []
      const translation = str(ex.translation)
      return [translation ? { text, translation } : { text }]
    })
    const note = str(e.note)
    if (!note && !examples.length) return
    items.push({ senseId, ...(note ? { note } : {}), examples })
  })
  if (issues.length) return { ok: false, issues }
  if (!items.length) return { ok: false, issues: [{ path: 'senses', message: '回答裡沒有任何用法說明或例句' }] }
  return { ok: true, items }
}

/**
 * 把補充併進詞義：用法說明寫進系統語言那一份（詞和系統語言同語言時是 note），已有的不覆蓋；
 * 例句去重後接在後面，詞和系統語言不同時附上翻譯。沒有新東西的詞義回傳 undefined。
 */
export function enrichedSense(word: WordSense, item: SenseEnrichment, systemLang: string): Sense | undefined {
  const { sense } = word
  const mono = word.lexeme.lang === systemLang
  const texts = new Set(sense.examples.map((e) => e.text))
  const added = item.examples
    .filter((e) => !texts.has(e.text))
    .map((e) => (e.translation && !mono ? { text: e.text, translations: { [systemLang]: e.translation } } : { text: e.text }))
  const note = noteIn(word, systemLang) ? undefined : item.note
  if (!note && !added.length) return undefined
  const base = note ? withNoteIn(word, systemLang, note) : sense
  return { ...base, examples: [...sense.examples, ...added] }
}

/** 要寫入的交換格式檔案與覆蓋設定（以這份為準覆蓋原本的詞義）。 */
export function enrichmentFile(senses: Sense[]): { file: ExchangeFile; resolutions: Record<string, 'incoming'> } {
  return {
    file: { format: 'noema', version: EXCHANGE_VERSION, lexemes: [], senses, relations: [], symbols: [], stories: [], passages: [], questions: [] },
    resolutions: Object.fromEntries(senses.map((s) => [`senses:${s.id}`, 'incoming' as const])),
  }
}
