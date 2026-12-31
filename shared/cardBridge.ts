/**
 * AI 新增單字：一次請 LLM 產生多張單字卡，連同同義、反義、容易混淆與翻譯。
 * 三種執行方式共用這裡的 Prompt、zod schema 與解析：Mode A Prompt Bridge（複製 Prompt、貼回回答）、
 * Mode B 雲端 API 與 Mode C 本機 LLM（都走 /api/ai/cards，伺服器用同一個 OpenAI 相容 client）。
 *
 * - 關係的另一端用寫法（同義等是卡片語言的詞，翻譯帶 lang），不寫卡庫的 ID：AI 不知道 ID，也不該猜。
 * - 卡庫不放進 Prompt（作者確認）：回來後在本機用 searchForms 比對（matchForm），在預覽裡讓使用者決定連到哪張卡。
 * - 這裡只組 Prompt、解析回答；組成交換格式與寫入由前端預覽後送 /api/import（shared/exchange.ts）。
 * 設計見 docs/design/card-library-design.md〈AI 新增單字〉。
 */
import { z } from 'zod'
import { PARTS_OF_SPEECH, REGISTERS } from './model.ts'
import type { ValidationIssue } from './exchange.ts'
import type { ContentGraph, WordSense } from './graph.ts'
import { isKnownLanguage, languageName, PRONUNCIATION_STYLES } from './languages.ts'
import type { Lexeme } from './model.ts'
import { normalizeForm, searchForms } from './similarForms.ts'
import { extractJson } from './questionBridge.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'

/** 一次最多幾張（上限，不是目標）：太多時 LLM 容易漏寫、格式出錯或被輸出長度截斷 */
export const CARD_BATCH_LIMIT = 20
/** 素材（主題或詞清單）的長度上限 */
export const CARD_TOPIC_LIMIT = 2000

const text = z.string().trim().min(1)
const langCode = z.string().refine(isKnownLanguage, { message: '不在語言註冊表中的語言代碼' })

/** AI 回傳的一張卡（只用寫法指出關係的另一端） */
export const aiCardSchema = z.object({
  form: text,
  pronunciation: text.optional(),
  /** 詞性（選填）；寫錯的值當成沒寫，不讓整張卡失敗 */
  partOfSpeech: z.enum(PARTS_OF_SPEECH).optional().catch(undefined),
  /** 語體（選填）；寫錯的值當成沒寫 */
  register: z.enum(REGISTERS).optional().catch(undefined),
  /** 系統語言的定義（必填：有它卡片才能複習） */
  definition: text,
  /** 卡片語言的原文定義（選填；卡片語言和系統語言一樣時不用） */
  originalDefinition: text.optional(),
  /** 系統語言的用法說明（選填） */
  note: text.optional(),
  /** 詞根／詞源（選填） */
  etymology: text.optional(),
  /** 常見搭配詞（選填，0–5 個純短片語） */
  collocations: z.array(text).max(5).default([]),
  examples: z
    .array(z.object({ text, translation: text.optional() }))
    .max(3)
    .default([]),
  /** 翻譯：別的語言的詞（預設系統語言） */
  translations: z.array(z.object({ lang: langCode, form: text })).default([]),
  /** 同語言的同義、反義、容易混淆、同詞族（同詞族選填） */
  synonyms: z.array(text).default([]),
  antonyms: z.array(text).default([]),
  contrasts: z.array(text).default([]),
  family: z.array(text).default([]),
})
export type AiCard = z.infer<typeof aiCardSchema>
export const aiCardReplySchema = z.object({ cards: z.array(z.unknown()).min(1) })

export interface CardBatchRequest {
  /** 卡片語言 */
  cardLang: string
  systemLang: string
  /** 主題、素材或詞清單（一行一個詞） */
  topic: string
  /** 最多幾張（1–CARD_BATCH_LIMIT；上限，素材不夠時可以少做） */
  count: number
  /** 其他要求，例：「偏商務」「附上反義詞」 */
  notes?: string
}

/**
 * 原文定義（originalDefinition）的語言規則，AI 新增單字與 AI 填寫（senseFillBridge）共用：
 * 一定用卡片語言。只寫「用某語言寫」時，LLM 會替印尼文這類卡片寫成英文（作者回報，2026-12-26）。
 */
const ORIGINAL_DEFINITION_RULE = defineMessages({
  'zh-Hant': {
    rule: (card: string, notEnglish: boolean) =>
      `originalDefinition 是同一個定義的原文版：「原文」指這張卡的語言，也就是${card}，整句一定要用${card}寫，不可以用其他語言${notEnglish ? '（包括英文）' : ''}。`,
  },
  en: {
    rule: (card: string, notEnglish: boolean) =>
      `originalDefinition is the same definition in the card's own language, ${card}: write the whole sentence in ${card}, never in any other language${notEnglish ? ' (English included)' : ''}.`,
  },
})

export function originalDefinitionRule(cardLang: string, uiLang: UiLang): string {
  return messagesFor(ORIGINAL_DEFINITION_RULE, uiLang).rule(languageName(cardLang), cardLang !== 'en')
}

/**
 * 單字卡的品質要求，AI 新增單字、AI 填寫（senseFillBridge）與補充（enrichBridge）共用，只寫這一份。
 * 來由：全庫檢查時最常見的錯是關係與例句掛到同一個詞的別的意思、定義只有翻譯詞、兩張卡意思重疊
 * （作者決定，2026-12-30）。判斷原則見 docs/guide/sense-modeling-guide.md〈一張合格的卡〉。
 */
const SENSE_QUALITY = defineMessages({
  'zh-Hant': {
    head: '## 品質要求（每一張都要符合）',
    rules: [
      '- 定義正式、完整、詳細：像詞典的釋義，用書面語寫成完整的一句，並點明它和近義詞不同的地方（對象、方式、程度、目的或場合）。不要只寫一個翻譯詞或一串同義詞，也不要用這個詞本身來解釋自己。同時寫系統語言與原文定義時，兩個說的要是同一件事。',
      '- 意思不重疊：同一個詞的每張卡都要是不同的意思，光看定義就分得出來。只是換句話說、語氣或場合不同，不算另一個意思。',
      '- 例句、搭配詞、用法說明都要對應這張卡的定義：例句裡要用到這個詞，而且就是這個意思。',
      '- 關係逐個對照這張卡的定義，不是看詞：同義詞要是這個意思的近義詞、詞性相同，反義詞要和這個意思相反，翻譯要是這個意思的對應詞。屬於這個詞其他意思的一律不寫（例：bunk 的「床鋪」可以寫 berth，不可以寫 nonsense；nonsense 屬於「胡說」那張卡）。',
      '- 寫完後逐張檢查一次以上各點，不符合的改掉或拿掉再回傳。',
    ],
  },
  en: {
    head: '## Quality requirements (every card must meet all of them)',
    rules: [
      "- Formal, complete, detailed definitions: write one full sentence in a formal register, like a dictionary entry, and say what sets the meaning apart from near-synonyms (who or what, manner, degree, purpose or context). Never give just a translation or a list of synonyms, and don't define the word with itself. When you write both the learner's-language and the original definition, they must say the same thing.",
      '- No overlapping meanings: each card of the same word must be a different meaning, clear from the definitions alone. A rewording, or a difference only in tone or setting, is not another meaning.',
      "- Examples, collocations and usage notes must match this card's definition: the example uses the word, in exactly this meaning.",
      "- Check every related word against this card's definition, not just the word: synonyms are close in this meaning and share its part of speech, antonyms are opposite to this meaning, translations are equivalents of this meaning. Never list words that belong to the word's other meanings (e.g. for bunk \"bed\", berth is right and nonsense is wrong; nonsense belongs on the \"foolish talk\" card).",
      '- Before replying, check each card against these points and fix or remove whatever fails.',
    ],
  },
})

export function senseQualityRules(uiLang: UiLang): string[] {
  const t = messagesFor(SENSE_QUALITY, uiLang)
  return [t.head, ...t.rules]
}

/** Prompt 的文字：跟著介面語言（shared/i18n.ts）；規則與回傳格式兩種語言一樣 */
const P = defineMessages({
  'zh-Hant': {
    sample: (lang: string, optional = false) => `…（${lang}${optional ? '，選填' : ''}）`,
    intro: (card: string, system: string, n: number) =>
      `你是${card}老師。請替母語是${system}的學習者做${card}單字卡（一個意思一張），最多 ${n} 張：素材只值得做幾張就做幾張，不要為了湊數加不相關、太冷僻或重複的詞。`,
    material: '## 素材',
    noTopic: '（還沒有主題。先只用一句話問我想學什麼主題或哪些詞，等我回答後再照下面的規則產生；我說「隨便」時，由你挑日常實用的主題。）',
    rulesHead: '## 規則',
    rules: (card: string, system: string, mono: boolean, original: string, pos: string, regs: string, sys: string, style?: string) => [
      '1. 素材是詞清單時，只做清單上的詞（一個詞有幾個常用意思就做幾張，總數不超過上限）；是主題或文章時，挑最值得學的詞。',
      `2. form 是${card}的詞（辭典形，不要加冠詞或詞綴說明）；${style ? `pronunciation 用${style}；一詞多讀時寫這個意思的讀法。` : `${card}照拼寫就讀得出來，不用寫 pronunciation。`}`,
      `3. partOfSpeech 是這個意思的詞性，只能是 ${pos} 其中一個（成語、慣用語用 idiom，量詞用 classifier）。register 是這個意思的語體，只能是 ${regs} 其中一個（正式、中性、口語），沒有特別傾向就寫 neutral。definition 用${system}寫，一句話講清楚這個意思，不要在定義裡寫詞性。一張卡只放一個意思：不要用「或」「；」把兩個意思併在同一個定義（例：refractory 的「難以控制的」和「耐高溫的」是兩張卡），也不要在定義裡列領域用法。${original}`,
      `4. note 用${system}寫 1–2 句：語感、正式程度或和近義詞的差別（選填，不要重複定義）。etymology 是詞根、詞綴拆解或漢字詞源（選填，沒有明確詞源就不寫，不要硬湊）。`,
      `5. collocations 0–4 個常見搭配詞，用${card}寫（只寫搭配短語、不加翻譯或說明，沒有就留空陣列）；examples 0–2 句，用${card}寫${mono ? '' : `，translation 是${system}翻譯`}；例句要自然、能看出這個意思。`,
      `6. synonyms、antonyms、contrasts 只寫${card}裡真的常用的詞（只寫詞，不加說明）；有的話寫，沒有就留空陣列，不要硬湊。contrasts 是容易和它搞混的詞（拼法、讀音或意思相近），已在 synonyms 或 antonyms 出現的詞不要放進 contrasts。family（同詞族，選填）是這個意思派生出來或同詞根的${card}詞（例：liable → liability、悲 → 悲傷）；拼寫變體與詞形變化（過去式、複數）不算，沒有就留空陣列。`,
      `7. translations 是其他語言的對應詞，每個帶語言代碼 lang${mono ? '（這次不需要）' : `，預設 ${sys}`}；只寫辭典形的詞（中文形容詞不加尾綴「的」，例：寫「謹慎」「學術」而不是「謹慎的」「學術的」），多個對應詞各寫一筆。`,
      '8. 不要寫任何 ID，也不要猜學習者已經有哪些卡；只回傳 JSON，不要其他文字。',
    ],
    posSep: '、',
    notesHead: '## 其他要求',
    formatHead: '## 回傳格式',
  },
  en: {
    sample: (lang: string, optional = false) => `… (${lang}${optional ? ', optional' : ''})`,
    intro: (card: string, system: string, n: number) =>
      `You teach ${card}. Make ${card} flashcards (one per meaning) for a learner whose native language is ${system}, at most ${n}: make only as many as the material is worth, and never pad with unrelated, obscure or repeated words.`,
    material: '## Material',
    noTopic: '(No topic yet. First ask me, in one sentence only, what topic or which words I want to learn, and follow the rules below once I answer. If I say “anything”, pick a practical everyday topic yourself.)',
    rulesHead: '## Rules',
    rules: (card: string, system: string, mono: boolean, original: string, pos: string, regs: string, sys: string, style?: string) => [
      '1. If the material is a word list, make cards only for the words on it (one card per common meaning, within the limit); if it is a topic or passage, pick the words most worth learning.',
      `2. form is the ${card} word (dictionary form, no articles or affix notes); ${style ? `pronunciation is the reading in ${style}; if the word has several readings, give the one for this meaning.` : `${card} is read as spelled, so leave out pronunciation.`}`,
      `3. partOfSpeech is this meaning's part of speech, one of ${pos} (idiom for idioms and set phrases, classifier for measure words). register is this meaning's register, one of ${regs}; use neutral when it leans neither way. definition is one sentence in ${system} that makes the meaning clear, without the part of speech. One meaning per card: never join two meanings with "or" or ";" in one definition (e.g. refractory "hard to control" and "heat-resistant" are two cards), and don't list field-specific senses in it.${original && ` ${original}`}`,
      `4. note is 1–2 sentences in ${system}: nuance, formality or how it differs from near-synonyms (optional; don't repeat the definition). etymology is a short root/affix breakdown or character origin (optional; omit if none — don't force it).`,
      `5. collocations: 0–4 common collocations in ${card} (short phrases only, no translations or notes; empty array if none). examples: 0–2 natural sentences in ${card}${mono ? '' : `, with translation in ${system}`} that show this meaning.`,
      `6. synonyms, antonyms and contrasts list only words really used in ${card} (words only, no notes); include them only if they genuinely exist, otherwise leave an empty array — don't force it. contrasts are words easily confused with it (similar spelling, pronunciation, or meaning); do not put words already in synonyms or antonyms into contrasts. family (word family, optional) lists ${card} words derived from or sharing the root of this meaning (e.g. liable → liability); spelling variants and inflections (past tense, plurals) don't count — leave empty if none.`,
      `7. translations are equivalents in other languages, each with a language code lang${mono ? ' (not needed this time)' : `, default ${sys}`}; dictionary-form words only (for Chinese, omit the adjective suffix 「的」, e.g. 「謹慎」 instead of 「謹慎的」), one entry per equivalent.`,
      "8. Don't write any IDs or guess which cards the learner already has. Reply with JSON only, nothing else.",
    ],
    posSep: ', ',
    notesHead: '## Other requests',
    formatHead: '## Reply format',
  },
})

export function buildCardPrompt(req: CardBatchRequest, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(P, uiLang)
  const card = languageName(req.cardLang)
  const system = languageName(req.systemLang)
  const mono = req.cardLang === req.systemLang
  const style = PRONUNCIATION_STYLES[uiLang][req.cardLang]
  const example: AiCard = {
    form: '…',
    ...(style ? { pronunciation: '…' } : {}),
    partOfSpeech: 'verb',
    register: 'neutral',
    definition: t.sample(system),
    ...(mono ? {} : { originalDefinition: t.sample(card) }),
    note: t.sample(system, true),
    collocations: [t.sample(card)],
    examples: [mono ? { text: '…' } : { text: t.sample(card), translation: t.sample(system) }],
    translations: mono ? [] : [{ lang: req.systemLang, form: '…' }],
    synonyms: ['…'],
    antonyms: [],
    contrasts: ['…'],
    family: [],
  }
  return [
    t.intro(card, system, req.count),
    '',
    t.material,
    req.topic.trim().slice(0, CARD_TOPIC_LIMIT) || t.noTopic,
    '',
    t.rulesHead,
    ...t.rules(card, system, mono, mono ? '' : originalDefinitionRule(req.cardLang, uiLang), PARTS_OF_SPEECH.join(t.posSep), REGISTERS.join(t.posSep), req.systemLang, style),
    '',
    ...senseQualityRules(uiLang),
    ...(req.notes?.trim() ? ['', t.notesHead, req.notes.trim()] : []),
    '',
    t.formatHead,
    '```json',
    JSON.stringify({ cards: [example] }, null, 2),
    '```',
  ].join('\n')
}

export type CardReplyResult = { ok: true; cards: AiCard[] } | { ok: false; issues: ValidationIssue[] }

const cardLabel = (i: number, field?: string) => `第 ${i + 1} 張${field ? ` · ${field}` : ''}`

/**
 * 解析 LLM 的回答。壞掉的卡回報在哪一張、哪個欄位；整批都要對才算成功（和出題一樣，不半套寫入）。
 * 順便整理：同一批重複的卡（寫法與定義都一樣）只留一張；連到自己、重複的關係拿掉；和卡片同語言的翻譯拿掉。
 */
export function parseCardReply(input: string | unknown, opts: { cardLang: string }): CardReplyResult {
  let raw: unknown = input
  if (typeof input === 'string') {
    if (!input.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
    try {
      raw = JSON.parse(extractJson(input))
    } catch (err) {
      return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
    }
  }
  const wrapped = aiCardReplySchema.safeParse(Array.isArray(raw) ? { cards: raw } : raw)
  if (!wrapped.success) return { ok: false, issues: [{ path: 'cards', message: '找不到卡片陣列（cards）' }] }
  const issues: ValidationIssue[] = []
  const cards: AiCard[] = []
  wrapped.data.cards.forEach((item, i) => {
    const result = aiCardSchema.safeParse(item)
    if (!result.success) {
      for (const issue of result.error.issues) issues.push({ path: cardLabel(i, issue.path.map(String).join('.') || undefined), message: issue.message })
      return
    }
    const c = result.data
    const self = normalizeForm(c.form)
    const forms = (list: string[]) => {
      const seen = new Set<string>()
      return list.filter((f) => {
        const k = normalizeForm(f)
        if (!k || k === self || seen.has(k)) return false
        seen.add(k)
        return true
      })
    }
    const synonyms = forms(c.synonyms)
    const antonyms = forms(c.antonyms)
    const stronger = new Set([...synonyms, ...antonyms].map(normalizeForm))
    const card: AiCard = {
      ...c,
      synonyms,
      antonyms,
      contrasts: forms(c.contrasts).filter((f) => !stronger.has(normalizeForm(f))),
      family: forms(c.family),
      translations: c.translations.filter(
        (t, ti) => t.lang !== opts.cardLang && c.translations.findIndex((u) => u.lang === t.lang && normalizeForm(u.form) === normalizeForm(t.form)) === ti,
      ),
    }
    if (!cards.some((d) => normalizeForm(d.form) === self && d.definition === card.definition)) cards.push(card)
  })
  if (issues.length) return { ok: false, issues }
  return { ok: true, cards }
}

/** 卡庫裡和某個寫法對得上的：完全同字的意思（可以直接連）與寫法相近的詞（只是推薦） */
export interface FormMatch {
  exact: WordSense[]
  similar: Lexeme[]
}

/** 和手動新增用同一套比對（shared/similarForms.ts） */
export function matchForm(graph: ContentGraph, lang: string, form: string, similarLimit = 3): FormMatch {
  const same = graph.lexemesByForm(lang, form)
  // 已經有註冊的詞時，同拼法的未註冊詞（待確認的連結）不算一個意思
  const registered = same.filter((l) => !graph.isUnregistered(l.id))
  const exact = (registered.length ? registered : same).flatMap((lexeme) => graph.sensesOf(lexeme.id).map((sense) => ({ lexeme, sense })))
  const sameIds = new Set(same.map((l) => l.id))
  const candidates = graph.content.lexemes.filter((l) => l.lang === lang && !sameIds.has(l.id))
  const similar = searchForms(form, candidates, (l) => l.form, undefined, similarLimit)
    .filter((h) => h.rank > 0)
    .map((h) => h.item)
  return { exact, similar }
}
