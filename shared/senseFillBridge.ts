/**
 * 編輯單字卡時的「AI 填寫」：替一個詞義填詞性、語體、讀音、定義、用法說明、例句與同義／反義／容易混淆（SenseEditor 的欄位）；
 * 詞和系統語言不同時，另外建議系統語言的翻譯（存檔時連成關係）。
 * 三種用法共用這裡的 Prompt 與解析：Prompt Bridge（複製 Prompt、貼回回答）、LLM API 與本機 LLM（/api/ai/fill）。
 * 這裡只組 Prompt、解析回答；填進表單後由使用者檢查、按儲存，寫入一律走 /api/import（shared/exchange.ts）。
 */
import { z } from 'zod'
import type { ValidationIssue } from './exchange.ts'
import { definitionIn, pronunciationOf, type ContentGraph } from './graph.ts'
import { languageName, PRONUNCIATION_STYLES } from './languages.ts'
import { PARTS_OF_SPEECH, REGISTERS } from './model.ts'
import { originalDefinitionRule, senseQualityRules } from './cardBridge.ts'
import { extractJson } from './questionBridge.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'
import { normalizeForm } from './similarForms.ts'

const text = z.string().trim().min(1)

/** LLM 回傳的一張卡的內容（對應編輯表單的欄位） */
export const senseFillSchema = z.object({
  /** 寫錯的值當成沒寫 */
  partOfSpeech: z.enum(PARTS_OF_SPEECH).optional().catch(undefined),
  /** 語體（正式程度，選填）；寫錯的值當成沒寫 */
  register: z.enum(REGISTERS).optional().catch(undefined),
  /** 這個意思的讀音（標音方式見 shared/languages.ts 的 PRONUNCIATION_STYLES；不需要標音的語言不寫） */
  pronunciation: text.optional().catch(undefined),
  /** 系統語言的定義（必填） */
  definition: text,
  /** 詞本身語言的定義（詞和系統語言不同語言時，選填） */
  originalDefinition: text.optional().catch(undefined),
  /** 系統語言的用法說明（選填） */
  note: text.optional().catch(undefined),
  /** 詞根／詞源（選填）：詞根、詞綴拆解或漢字詞源；沒有就留空 */
  etymology: text.optional().catch(undefined),
  /** 常見搭配詞（選填，0–5 個純短片語） */
  collocations: z.array(text).max(5).catch([]).default([]),
  examples: z
    .array(z.object({ text, translation: text.optional().catch(undefined) }))
    .max(3)
    .catch([])
    .default([]),
  /** 詞和系統語言不同時：系統語言的對應詞（只有詞），存檔時連成翻譯 */
  translations: z.array(text).max(5).catch([]).default([]),
  /** 同語言的同義詞、反義詞、容易混淆的詞（只有詞；沒有就空陣列），存檔時連成關係 */
  synonyms: z.array(text).max(5).catch([]).default([]),
  antonyms: z.array(text).max(5).catch([]).default([]),
  contrasts: z.array(text).max(5).catch([]).default([]),
  /** 同詞族：這個意思派生出來或同源的同語言詞（選填，沒有就空陣列） */
  family: z.array(text).max(5).catch([]).default([]),
})
export type SenseFill = z.infer<typeof senseFillSchema>

/** 表單目前的內容：有寫的當成參考，讓 LLM 補齊或改寫 */
export const senseFillCurrentSchema = z.object({
  partOfSpeech: z.string().max(50).optional(),
  register: z.string().max(50).optional(),
  pronunciation: z.string().max(200).optional(),
  definition: z.string().max(2000).optional(),
  originalDefinition: z.string().max(2000).optional(),
  note: z.string().max(2000).optional(),
  etymology: z.string().max(1000).optional(),
  collocations: z.array(z.string().max(300)).max(10).optional(),
  examples: z.array(z.string().max(1000)).max(10).optional(),
})
export type SenseFillCurrent = z.infer<typeof senseFillCurrentSchema>

export interface SenseFillRequest {
  senseId: string
  systemLang: string
  current?: SenseFillCurrent
  /** 使用者另外的要求，例：「例句偏商務」 */
  notes?: string
}

/** Prompt 的文字：跟著介面語言（shared/i18n.ts），規則與輸出格式兩種語言一樣 */
const P = defineMessages({
  'zh-Hant': {
    word: '詞',
    translations: (system: string) => `${system}翻譯`,
    synonyms: '同義詞',
    antonyms: '反義詞',
    contrasts: '容易混淆',
    family: '同詞族',
    current: (what: string) => `目前的${what}`,
    pos: '詞性',
    register: '語體',
    def: (lang: string) => `${lang}定義`,
    note: '補充說明',
    etymology: '詞根／詞源',
    collocations: '搭配詞',
    examples: '例句',
    others: '這個詞的其他意思（不要寫成這些意思）',
    sep: '：',
    list: '；',
    intro: (card: string, system: string) => `你是${card}老師。請替下面這張${card}單字卡填好內容，給母語是${system}的學習者。這張卡是這個詞的「一個意思」。`,
    cardHead: '## 單字卡',
    rulesHead: '## 規則',
    rules: (card: string, system: string, mono: boolean, original: string, pos: string, regs: string) => [
      `1. partOfSpeech 是這個意思的詞性，只能是 ${pos} 其中一個（成語、慣用語用 idiom，量詞用 classifier）。register 是語體：${regs}（正式、中性、口語），看不出來就不寫。`,
      `2. definition 用${system}寫，一句話講清楚這個意思，不要寫詞性。${original && `${original}目前的原文定義如果不是${card}，改寫成${card}。`}已經有定義時，沿著它的意思寫（可以改得更清楚），不要換成別的意思；只寫一個意思，不要用「或」「；」併進其他意思。`,
      `3. note 用${system}寫 1–2 句：語感、正式程度或和近義詞的差別，不要重複定義。etymology 是詞根、詞綴拆解或漢字詞源（用${system}寫 1 句，選填；沒有明確詞源就不寫，不要硬湊）。`,
      `4. collocations 0–4 個這個意思常見的固定搭配詞，用${card}寫（只寫搭配短語、不加翻譯或說明）；沒有就留空陣列，不要硬湊。examples 1–2 句，用${card}寫${mono ? '' : `，translation 是${system}翻譯`}；自然、有語境，看得出是這個意思。不要和目前的例句重複。`,
      `5. synonyms（同義詞）、antonyms（反義詞）、contrasts（容易混淆，拼法、讀音或意思相近）只寫${card}裡這個意思真的對應得到的常用詞（各 0–3 個，只寫詞、不加說明）；有的話寫，沒有就留空陣列，不要硬湊。上面已經有的不要重複；已在 synonyms 或 antonyms 出現的詞不要放進 contrasts。family（同詞族，選填）是這個意思派生出來或同詞根的${card}詞（例：liable → liability、悲 → 悲傷，0–3 個）；拼寫變體與詞形變化（過去式、複數）不算，沒有就留空陣列。`,
      '6. 只回傳一個 JSON（可以放在 ```json 區塊裡），不要其他文字。',
    ],
    pron: (style: string) => `pronunciation 是這個意思的讀音，用${style}；一詞多讀時寫這個意思的讀法。`,
    trans: (system: string) =>
      `translations 是這個意思在${system}裡的對應詞，1–3 個，只寫辭典形的詞（中文形容詞不加尾綴「的」，例：寫「謹慎」「學術」而不是「謹慎的」「學術的」）、不加說明；上面已經有的翻譯不要重複。`,
    notesHead: '## 其他要求',
    formatHead: '## 回傳格式',
    sample: (lang: string) => `…（${lang}）`,
  },
  en: {
    word: 'Word',
    translations: (system: string) => `${system} translations`,
    synonyms: 'Synonyms',
    antonyms: 'Antonyms',
    contrasts: 'Easily confused',
    family: 'Word family',
    current: (what: string) => `Current ${what}`,
    pos: 'part of speech',
    register: 'register',
    def: (lang: string) => `${lang} definition`,
    note: 'usage note',
    etymology: 'root / etymology',
    collocations: 'collocations',
    examples: 'examples',
    others: "This word's other meanings (don't write these)",
    sep: ': ',
    list: '; ',
    intro: (card: string, system: string) => `You teach ${card}. Fill in the ${card} flashcard below for a learner whose native language is ${system}. The card is one meaning of the word.`,
    cardHead: '## Flashcard',
    rulesHead: '## Rules',
    rules: (card: string, system: string, mono: boolean, original: string, pos: string, regs: string) => [
      `1. partOfSpeech is this meaning's part of speech, one of ${pos} (use idiom for idioms and set phrases, classifier for measure words). register is one of ${regs}; leave it out if unclear.`,
      `2. definition is one sentence in ${system} that makes this meaning clear, without the part of speech. ${original && `${original} If the current one isn't in ${card}, rewrite it in ${card}. `}If there is already a definition, keep its meaning (you may make it clearer); don't switch to another meaning. Write one meaning only; never join others with "or" or ";".`,
      `3. note is 1–2 sentences in ${system}: nuance, formality or how it differs from near-synonyms. Don't repeat the definition. etymology is a short root/affix breakdown or character origin in ${system} (optional; omit if none — don't force it).`,
      `4. collocations: 0–4 common collocations for this meaning in ${card} (short phrases only, no translations or notes); leave empty if none — don't force it. examples: 1–2 natural sentences in ${card}${mono ? '' : `, with translation in ${system}`}, with enough context to show this meaning. Don't repeat current examples.`,
      `5. synonyms, antonyms, and contrasts (words easily confused in spelling, pronunciation, or meaning): 0–3 commonly used ${card} words for this meaning (words only, no notes); include them only if they genuinely exist, otherwise leave an empty array — don't force it. Don't repeat ones already listed above, and do not put words already in synonyms or antonyms into contrasts. family (word family, optional): 0–3 ${card} words derived from or sharing the root of this meaning (e.g. liable → liability); spelling variants and inflections (past tense, plurals) don't count — leave empty if none.`,
      '6. Reply with a single JSON object only (a ```json block is fine), nothing else.',
    ],
    pron: (style: string) => `pronunciation is this meaning's reading in ${style}; if the word has several readings, give the one for this meaning.`,
    trans: (system: string) =>
      `translations: 1–3 ${system} words for this meaning (dictionary form only, no notes; for Chinese, omit the adjective suffix 「的」, e.g. 「謹慎」 instead of 「謹慎的」); don't repeat translations listed above.`,
    notesHead: '## Other requests',
    formatHead: '## Reply format',
    sample: (lang: string) => `… (${lang})`,
  },
})

export function buildSenseFillPrompt(graph: ContentGraph, req: SenseFillRequest, uiLang: UiLang = 'zh-Hant'): string | undefined {
  const word = graph.word(req.senseId)
  if (!word) return undefined
  const t = messagesFor(P, uiLang)
  const { lexeme } = word
  const card = languageName(lexeme.lang)
  const system = languageName(req.systemLang)
  const mono = lexeme.lang === req.systemLang
  const others = graph.sensesOf(lexeme.id).filter((s) => s.id !== req.senseId)
  const translations = mono ? [] : graph.translations(req.senseId, req.systemLang).map((w) => w.lexeme.form)
  const synonyms = graph.related(req.senseId, 'synonym').map((w) => w.lexeme.form)
  const antonyms = graph.related(req.senseId, 'antonym').map((w) => w.lexeme.form)
  const contrasts = graph.related(req.senseId, 'contrast').map((w) => w.lexeme.form)
  const family = graph.related(req.senseId, 'family').map((w) => w.lexeme.form)
  const cur = req.current ?? {}
  const has = (v?: string) => !!v?.trim()
  const pron = cur.pronunciation?.trim() || pronunciationOf(word)
  const etym = cur.etymology?.trim() || lexeme.etymology
  const pos = cur.partOfSpeech?.trim() || word.sense.partOfSpeech
  const reg = cur.register?.trim() || word.sense.register
  const style = PRONUNCIATION_STYLES[uiLang][lexeme.lang]
  const line = (label: string, value: string) => `- ${label}${t.sep}${value}`
  const context = [
    line(t.word, `${lexeme.form}${pron ? ` (${pron})` : ''}`),
    ...(pos ? [line(t.current(t.pos), pos)] : []),
    ...(reg ? [line(t.current(t.register), reg)] : []),
    ...(translations.length ? [line(t.translations(system), translations.join(' / '))] : []),
    ...(synonyms.length ? [line(t.synonyms, synonyms.join(' / '))] : []),
    ...(antonyms.length ? [line(t.antonyms, antonyms.join(' / '))] : []),
    ...(contrasts.length ? [line(t.contrasts, contrasts.join(' / '))] : []),
    ...(family.length ? [line(t.family, family.join(' / '))] : []),
    ...(has(cur.definition) ? [line(t.current(t.def(system)), cur.definition!.trim())] : []),
    ...(!mono && has(cur.originalDefinition) ? [line(t.current(t.def(card)), cur.originalDefinition!.trim())] : []),
    ...(has(cur.note) ? [line(t.current(t.note), cur.note!.trim())] : []),
    ...(has(etym) ? [line(t.current(t.etymology), etym!.trim())] : []),
    ...(cur.collocations?.some(has) ? [line(t.current(t.collocations), cur.collocations.filter(has).join(' / '))] : []),
    ...(cur.examples?.some(has) ? [line(t.current(t.examples), cur.examples.filter(has).join(' / '))] : []),
    ...(others.length
      ? [
          line(
            t.others,
            others
              .map((s) => definitionIn({ lexeme, sense: s }, req.systemLang) ?? s.definition ?? '')
              .filter(Boolean)
              .join(t.list),
          ),
        ]
      : []),
  ]
  const example: SenseFill = {
    partOfSpeech: 'verb',
    register: 'neutral',
    ...(style ? { pronunciation: '…' } : {}),
    definition: t.sample(system),
    ...(mono ? {} : { originalDefinition: t.sample(card) }),
    note: t.sample(system),
    etymology: t.sample(system),
    collocations: [t.sample(card)],
    examples: [mono ? { text: '…' } : { text: t.sample(card), translation: t.sample(system) }],
    translations: mono ? [] : [t.sample(system)],
    synonyms: [t.sample(card)],
    antonyms: [],
    contrasts: [],
    family: [],
  }
  // 單語卡沒有翻譯，回傳格式裡也不列
  if (mono) delete (example as Partial<SenseFill>).translations
  const baseRules = t.rules(card, system, mono, mono ? '' : originalDefinitionRule(lexeme.lang, uiLang), PARTS_OF_SPEECH.join(', '), REGISTERS.join(', '))
  const extra = [...(style ? [t.pron(style)] : []), ...(mono ? [] : [t.trans(system)])]
  return [
    t.intro(card, system),
    '',
    t.cardHead,
    ...context,
    '',
    t.rulesHead,
    ...baseRules,
    ...extra.map((rule, i) => `${baseRules.length + i + 1}. ${rule}`),
    '',
    ...senseQualityRules(uiLang),
    ...(req.notes?.trim() ? ['', t.notesHead, req.notes.trim()] : []),
    '',
    t.formatHead,
    '```json',
    JSON.stringify(example, null, 2),
    '```',
  ].join('\n')
}

export type SenseFillResult = { ok: true; fill: SenseFill } | { ok: false; issues: ValidationIssue[] }

/** 解析 LLM 的回答（也接受包成 { card: … } 或只有一個元素的陣列） */
export function parseSenseFillReply(input: string): SenseFillResult {
  if (!input.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(input))
  } catch (err) {
    return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
  }
  if (Array.isArray(raw)) raw = raw[0]
  if (raw && typeof raw === 'object' && 'card' in raw) raw = (raw as { card: unknown }).card
  const result = senseFillSchema.safeParse(raw)
  if (!result.success)
    return { ok: false, issues: result.error.issues.map((i) => ({ path: i.path.map(String).join('.') || '(回答)', message: i.message })) }
  const dedupe = (list: string[]) => {
    const seen = new Set<string>()
    return list.filter((f) => {
      const k = normalizeForm(f)
      if (!k || seen.has(k)) return false
      seen.add(k)
      return true
    })
  }
  const synonyms = dedupe(result.data.synonyms)
  const antonyms = dedupe(result.data.antonyms)
  const stronger = new Set([...synonyms, ...antonyms].map(normalizeForm))
  const contrasts = dedupe(result.data.contrasts).filter((f) => !stronger.has(normalizeForm(f)))
  return { ok: true, fill: { ...result.data, synonyms, antonyms, contrasts, family: dedupe(result.data.family) } }
}
