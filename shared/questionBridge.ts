/**
 * 出題的 Prompt Bridge（Mode A）：組出給外部 LLM 的出題 Prompt，並把 LLM 的回答解析成題目。
 * 解析結果是交換格式檔案，之後一律送進 /api/import（shared/exchange.ts 的單一寫入入口）；
 * 這裡只多做兩件事：剝掉 ``` 圍欄、把錯誤翻成「第幾題的哪個欄位」。
 */
import { localizeQuestion } from './questionText.ts'
import { parseExchangeFile, type ValidationIssue } from './exchange.ts'
import { definitionIn, type ContentGraph } from './graph.ts'
import { linkTestedWords } from './testedWords.ts'
import { languageName } from './languages.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'
import { ENTITY_KINDS, EXCHANGE_VERSION, QUESTION_TYPES, questionSchema, type ExchangeFile, type Question } from './model.ts'
import { senseIdsOf } from './questionLinks.ts'

export type QuestionType = (typeof QUESTION_TYPES)[number]

export const QUESTION_TYPE_LABELS = defineMessages<Record<QuestionType, string>>({
  'zh-Hant': { mcq: '選擇題', multi_select: '多選題', fill_in_blank: '填空題', transform: '句子改寫' },
  en: { mcq: 'Multiple choice', multi_select: 'Select all', fill_in_blank: 'Fill in the blank', transform: 'Rewrite' },
})

/** 原始素材的字數上限（太長的素材 LLM 也消化不好，畫面上會說明） */
export const QUESTION_MATERIAL_LIMIT = 8000

export interface QuestionPromptOptions {
  /** 目標詞義（一個詞義是一個意思） */
  senseIds: string[]
  types: QuestionType[]
  /** 最多幾題（素材或詞不夠時可以少出，不湊數） */
  count: number
  /** 原始素材（文章、對話、筆記…）：直接放進 Prompt，題目只考素材裡有的內容 */
  material?: string
  learnLang: string
  systemLang: string
  /** 使用者另外的要求，例：「偏向文學語境」「難度 3」 */
  notes?: string
  /** 填空與改寫題可以有多個可接受的答案（用 | 列出）；預設只要一個標準答案 */
  multipleAnswers?: boolean
  /**
   * 針對一題出類似題（shared/questionCoach.ts）：取代開頭的說明，在規則最後加幾條、在 Prompt 最後加段落（原題、原題的文章）。
   * 出題規則、題型與輸出格式仍是這一份，不另外寫。
   */
  focus?: { intro: string; rules: string[]; sections: string[] }
}

/** Prompt 的文字：跟著介面語言（shared/i18n.ts）；規則、題型與輸出格式兩種語言一樣 */
const P = defineMessages({
  'zh-Hant': {
    optional: '…（選填）',
    sameAsOption: '（和其中一個選項完全相同）',
    allCorrect: '（所有正確選項，各自和選項完全相同）',
    howToRewrite: '…（說明要怎麼改）',
    original: '…（原句）',
    accepted: '可接受寫法1|可接受寫法2',
    hintNoAnswer: '…（選填，不包含答案）',
    blankClue: '必要線索（直接顯示，不包含完整答案）',
    blank: '…{{答案}}…',
    word: '詞', definition: '定義', collocations: '搭配詞', synonyms: '同義詞', sep: '：',
    intro: (learn: string, n: number) => `你是${learn}的語言測驗出題者。請根據下面的詞語，出最多 ${n} 題練習題給學${learn}的人（題目品質優先，不夠好的不要湊數）。`,
    introFree: (learn: string, n: number) => `你是${learn}的語言測驗出題者。請根據下面的規則與素材，出最多 ${n} 題練習題給學${learn}的人（素材不夠時少出，不要湊數）。`,
    materialHead: '## 素材',
    noTopic: '還沒有指定要考什麼。先只用一句話問我想練什麼主題、文法或詞，等我回答後再照上面的規則出題；我說「隨便」時，由你挑日常實用的主題。',
    materialRule: '9. 題目只考「素材」裡出現的內容（詞、片語、句型、事實），不要另外加素材沒有的東西；素材裡有拼字或文法錯誤時不要照抄，在 explanation 指出正確寫法。',
    typesHead: '## 題型',
    type: (t: string, label: string) => `- ${t}（${label}）`,
    rulesHead: '## 規則',
    monoRule: (learn: string) => `1. 全部用${learn}寫，包括 instruction（填空題的必要線索或改寫題的作答說明）、hint（提示）與 explanation（簡短解析）。`,
    biRule: (learn: string, system: string) => `1. 題目句子、選項與答案用${learn}；instruction（填空題的必要線索或改寫題的作答說明）、hint（提示）與 explanation（簡短解析）用${system}。`,
    rule2Words:
      '2. 每題只考一個詞的一個意思（看定義），題幹要自然、有足夠語境；檢查答案的詞性、詞形、文法與搭配是否符合句子及該詞義，不要勉強套用不自然或不同意思的詞。不要只是字典式解釋。',
    rule2Free:
      '2. 每題聚焦一個明確考點（可以是單字、片語、固定搭配或句型用法），題幹要自然、有足夠語境；檢查答案的詞性、詞形、文法與搭配是否符合句子，不要勉強套用不自然的用法，也不要只是字典式解釋。',
    rulesMid: [
      '2-1. mcq、multi_select 不要寫 instruction。fill_in_blank 必須用 instruction 寫直接顯示的必要線索（例如詞根、意思、詞性或詞形），不可包含完整答案或可接受的完整寫法。hint 是選填的額外線索，可說明詞性、搭配、語氣或語境；不可直接寫答案、任何可接受寫法或答案的完整拼字，也不要重複題幹。explanation 是作答後才顯示的解析，可以說明答案與用法。',
      '3. mcq：options 給 3–6 個（看題目需要，不必固定 4 個），只有一個正確；answer 必須和其中一個選項一字不差。',
      '3-1. multi_select：options 給 3–6 個，answers 列出所有正確選項（至少一個，可多個，例如某詞的所有同義詞），每個都要和選項一字不差。',
      '4. fill_in_blank：prompt 裡用 {{完整答案}} 標出空格，空格外的題幹不能出現答案或直接洩漏答案。只有確實符合句意、文法、詞性與自然用法的替代寫法才用 | 列出，第一個是標準答案；不要把不同詞性或不自然的形式當成等價答案。不要給 options 與 answer。',
      '4-1. 題幹和 instruction 必須提供足以推理的語境與意義線索，不能依賴選填的 hint，但不能包含答案的完整拼字；詞組和複合詞尤其要提供清楚語境。不要在題幹或 instruction 手寫字首、字尾或底線：程式會根據 {{完整答案}} 自動產生字首字尾線索（例如 swimming → s__ming、down-to-earth → d__n-to-e__h），有多個可接受寫法時分別顯示。答案在 {{ }} 裡仍須完整拼寫。',
      '4-2. 答案有詞形變化（過去式、完成式、第三人稱單數、複數、比較級等）時，題幹要讓詞形一看就確定：加時間詞或語境（yesterday、last week、already、every day），或在 instruction 寫明要的詞形（例：「用過去式」）。只有時態不同的句子（The noise ___ my focus.）不合格。',
      '5. transform：prompt 是原句，instruction 說要怎麼改，answer 是改好的句子，多種寫法用 | 分隔。',
    ],
    multiOn:
      '4-3. 出題時檢查是否存在其他符合語境、文法與自然用法的合理答案；有歧義就補充必要線索或重寫題目。這次允許多個答案：fill_in_blank 的 {{ }} 與 transform 的 answer 把所有自然、意思相同的可接受寫法都用 | 列出（第一個是標準答案），例如縮寫與完整寫法、同樣自然的介系詞或詞序；不自然、意思不同或少見的寫法不要列。',
    multiOff: '4-3. 出題時檢查是否存在其他符合語境、文法與自然用法的合理答案；若有，補充必要線索或重寫，仍無法排除歧義就不要出題。這次每題只要一個標準答案：fill_in_blank 的 {{ }} 與 transform 的 answer 都不要用 | 列替代寫法。',
    rule6Words: '6. 每題的 senseIds 只填一個：這一題的答案在考的那個詞，照抄下面列出的 senseId。',
    rule6Free:
      '6. senseIds 請保持空陣列 []。testedWords 填這一題的答案在考的單字或片語，寫字典裡查得到的原形（答案是 went 就填 go，mapped out 就填 map out），但不要再拆成字根（menggerakkan 就填 menggerakkan）。通常只填一個；multi_select 的正確選項本身就是在考的詞時，每個各填一個。考的是句型或事實、不是特定的詞時填空陣列 []。',
    rule7: '7. 題型盡量平均分配，題目不要重複。',
    formatHead: '## 輸出格式',
    format: '只輸出一個 JSON（可以放在 ```json 區塊裡），不要輸出其他文字。格式如下（範例內容的「…」要換成真正的題目）：',
    wordsHead: '## 詞語',
  },
  en: {
    optional: '… (optional)',
    sameAsOption: '(exactly the same as one of the options)',
    allCorrect: '(every correct option, each exactly the same as an option)',
    howToRewrite: '… (how to rewrite it)',
    original: '… (original sentence)',
    accepted: 'accepted form 1|accepted form 2',
    hintNoAnswer: '… (optional, must not contain the answer)',
    blankClue: 'Required clue (shown immediately; do not reveal the answer)',
    blank: '…{{answer}}…',
    word: 'Word', definition: 'Definition', collocations: 'Collocations', synonyms: 'Synonyms', sep: ': ',
    intro: (learn: string, n: number) => `You write ${learn} language tests. Using the words below, write at most ${n} practice questions for ${learn} learners (quality first; don't pad with weak questions).`,
    introFree: (learn: string, n: number) => `You write ${learn} language tests. Using the rules and material below, write at most ${n} practice questions for ${learn} learners (write fewer if the material runs out; don't pad).`,
    materialHead: '## Material',
    noTopic: 'Nothing to test has been specified yet. First ask me, in one sentence only, which topic, grammar or words I want to practise, and write the questions by the rules above once I answer. If I say “anything”, pick a practical everyday topic yourself.',
    materialRule: "9. Only test what appears in the Material (words, phrases, patterns, facts); don't add anything it doesn't contain. If the material has spelling or grammar mistakes, don't copy them: point out the correct form in explanation.",
    typesHead: '## Question types',
    type: (t: string, label: string) => `- ${t} (${label})`,
    rulesHead: '## Rules',
    monoRule: (learn: string) => `1. Write everything in ${learn}, including instruction (required clue for blanks or directions for rewrites), hint and explanation (brief).`,
    biRule: (learn: string, system: string) => `1. Sentences, options and answers are in ${learn}; instruction (required clue for blanks or directions for rewrites), hint and explanation (brief) are in ${system}.`,
    rule2Words:
      "2. Each question tests one meaning of one word (see its definition). Prompts must be natural, with enough context. Check that the answer's part of speech, form, grammar and collocations fit the sentence and that meaning; don't force in unnatural words or other meanings. Don't just restate a dictionary definition.",
    rule2Free:
      "2. Each question focuses on one clear target (a word, phrase, collocation or sentence pattern). Prompts must be natural, with enough context. Check that the answer's part of speech, form, grammar and collocations fit the sentence; don't force unnatural usage or just restate a dictionary definition.",
    rulesMid: [
      "2-1. Don't write instruction for mcq or multi_select. For fill_in_blank, instruction is a required, immediately visible clue (such as a root, meaning, part of speech or inflection); never reveal a full answer or accepted form. hint is an optional extra clue (part of speech, collocation, tone or context); it must not give the answer, any accepted form or its full spelling, and must not repeat the prompt. explanation is shown after answering and may explain the answer and usage.",
      '3. mcq: 3–6 options (as the question needs; not always 4), exactly one correct; answer must match one option character for character.',
      '3-1. multi_select: 3–6 options; answers lists every correct option (at least one, possibly several, e.g. all synonyms of a word), each matching an option exactly.',
      '4. fill_in_blank: mark the blank in prompt with {{full answer}}; the rest of the prompt must not contain or give away the answer. List alternatives with | only if they truly fit the meaning, grammar, part of speech and natural usage; the first is the standard answer. Don\'t treat other parts of speech or unnatural forms as equivalent. No options or answer field.',
      "4-1. The prompt and instruction must give enough context and meaning to reason it out without the optional hint, but never the answer's full spelling; give clear context especially for phrases and compounds. Don't write first/last letters or underscores yourself: the app derives letter clues from {{full answer}} (e.g. swimming → s__ming, down-to-earth → d__n-to-e__h), separately for each accepted form. Still spell the answer in full inside {{ }}.",
      "4-2. When the answer is inflected (past tense, perfect, third-person -s, plural, comparative, etc.), the prompt must pin down the form: add a time word or context (yesterday, last week, already, every day), or state the form in instruction (e.g. 'past tense'). A sentence that fits several tenses (The noise ___ my focus.) is not acceptable.",
      '5. transform: prompt is the original sentence, instruction says how to change it, answer is the rewritten sentence; separate alternatives with |.',
    ],
    multiOn:
      '4-3. Check for other contextually and grammatically plausible natural answers; add necessary clues or rewrite ambiguous questions. Multiple answers are allowed this time: in fill_in_blank {{ }} and the transform answer, list every natural accepted form with the same meaning, separated by | (the first is the standard answer), e.g. contraction and full form, equally natural prepositions or word order; leave out unnatural, different-meaning or rare forms.',
    multiOff: "4-3. Check for other contextually and grammatically plausible natural answers; add necessary clues or rewrite, and omit a question if ambiguity remains. One standard answer per question this time: don't list alternatives with | in fill_in_blank {{ }} or the transform answer.",
    rule6Words: '6. Give each question exactly one senseId in senseIds: the word its answer tests, copied from the list below.',
    rule6Free:
      '6. Keep senseIds as an empty array []. In testedWords put the word or phrase the answer tests, in its dictionary form (answer went → go, mapped out → map out), but do not strip it down to a root (menggerakkan stays menggerakkan). Usually exactly one; for multi_select, list each correct option when the options themselves are the tested words. Use an empty array [] when the question tests a sentence pattern or a fact rather than a specific word.',
    rule7: "7. Spread the question types evenly; don't repeat questions.",
    formatHead: '## Output format',
    format: 'Output a single JSON object only (a ```json block is fine), nothing else. Format (replace each “…” with real content):',
    wordsHead: '## Words',
  },
})

/** 單一題目在 Prompt 範例裡的樣子；欄位與 questionSchema 一致（省略 id、source，由匯入補上）。 */
function exampleFor(type: QuestionType, senseId: string | undefined, t: (typeof P)['en']) {
  const target = senseId ? { senseIds: [senseId] } : { senseIds: [], testedWords: ['…'] }
  if (type === 'mcq') {
    return { type, hint: t.optional, prompt: '…', options: ['…', '…', '…', '…'], answer: t.sameAsOption, explanation: '…', ...target }
  }
  if (type === 'multi_select') {
    return { type, hint: t.optional, prompt: '…', options: ['…', '…', '…', '…'], answers: [t.allCorrect], explanation: '…', ...target }
  }
  if (type === 'transform') {
    return { type, instruction: t.howToRewrite, hint: t.optional, prompt: t.original, answer: t.accepted, explanation: '…', ...target }
  }
  return { type, instruction: t.blankClue, hint: t.hintNoAnswer, prompt: t.blank, explanation: '…', ...target }
}

/** 組出可以直接貼到任何 LLM 的出題 Prompt；說明文字跟著介面語言 */
export function buildQuestionPrompt(graph: ContentGraph, opts: QuestionPromptOptions, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(P, uiLang)
  const typeLabels = messagesFor(QUESTION_TYPE_LABELS, uiLang)
  const learn = languageName(opts.learnLang)
  const system = languageName(opts.systemLang)
  const words = opts.senseIds.flatMap((sid) => {
    const word = graph.word(sid)
    if (!word) return []
    const translations =
      opts.systemLang === opts.learnLang ? '' : graph.translations(sid, opts.systemLang).map((w) => w.lexeme.form).join(' / ')
    const synonyms = graph.synonyms(sid).map((w) => w.lexeme.form).join(' / ')
    const definition = definitionIn(word, opts.systemLang)
    const collocations = (word.sense.collocations ?? []).join(' / ')
    const line = (label: string, value: string) => `  ${label}${t.sep}${value}`
    const parts = [`- senseId: ${sid}`, line(t.word, word.lexeme.form)]
    if (translations) parts.push(line(system, translations))
    if (definition) parts.push(line(t.definition, definition))
    if (collocations) parts.push(line(t.collocations, collocations))
    if (synonyms) parts.push(line(t.synonyms, synonyms))
    return [parts.join('\n')]
  })
  const types = opts.types.length ? opts.types : (['mcq'] as QuestionType[])
  const example = {
    format: 'noema',
    version: EXCHANGE_VERSION,
    questions: types.map((type) => exampleFor(type, opts.senseIds[0], t)),
  }

  const hasWords = words.length > 0
  const material = opts.material?.trim()
  return [
    opts.focus?.intro ?? (hasWords ? t.intro(learn, opts.count) : t.introFree(learn, opts.count)),
    '',
    t.typesHead,
    ...types.map((type) => t.type(type, typeLabels[type])),
    '',
    t.rulesHead,
    opts.learnLang === opts.systemLang ? t.monoRule(learn) : t.biRule(learn, system),
    hasWords ? t.rule2Words : t.rule2Free,
    ...t.rulesMid,
    opts.multipleAnswers ? t.multiOn : t.multiOff,
    hasWords ? t.rule6Words : t.rule6Free,
    t.rule7,
    ...(opts.notes?.trim() ? [`8. ${opts.notes.trim()}`] : []),
    ...(material ? [t.materialRule] : []),
    ...(opts.focus?.rules ?? []),
    '',
    t.formatHead,
    t.format,
    '',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    ...(hasWords ? ['', t.wordsHead, ...words] : []),
    ...(material ? ['', t.materialHead, material] : []),
    ...(opts.focus?.sections ?? []).flatMap((section) => ['', section]),
    ...(!hasWords && !material && !opts.notes?.trim() && !opts.focus ? ['', t.noTopic] : []),
  ].join('\n')
}

/** 從 LLM 的回答取出 JSON 文字：優先取 ``` 圍欄內，否則取第一個 { 或 [ 到最後一個 } 或 ]。 */
export function extractJson(text: string): string {
  const fence = /```[a-zA-Z]*\s*\n([\s\S]*?)```/.exec(text)
  if (fence) return fence[1].trim()
  const start = text.search(/[{[]/)
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'))
  if (start >= 0 && end > start) return text.slice(start, end + 1)
  return text.trim()
}

export interface ReplyOptions {
  /** 沒寫 lang 的題目用這個語言 */
  learnLang: string
  /** 題目的說明文字（作答說明、提示、解析）寫成字串時，存成這個系統語言的版本 */
  systemLang?: string
  /** 已知的詞義 ID；給了就先檢查 senseIds，讓錯誤指到題目上 */
  knownSenseIds?: ReadonlySet<string>
  /** 給了就把重點單字連到卡庫裡的意思（shared/testedWords.ts） */
  graph?: ContentGraph
  /** 每題都加上的標籤 */
  tags?: string[]
  /** 沒寫 source 的題目用這個來源；預設 ai */
  source?: Question['source']
}

export type ReplyResult = { ok: true; file: ExchangeFile; questions: Question[] } | { ok: false; issues: ValidationIssue[] }

const questionLabel = (i: number, field?: string) => `第 ${i + 1} 題${field ? ` · ${field}` : ''}`

const shortId = () => globalThis.crypto.randomUUID().slice(0, 8)

/**
 * 把題目（LLM 回答的文字或手動輸入的物件）解析成交換格式檔案。
 * 接受：完整交換格式、只有 { questions: [...] }、或直接一個題目陣列。只接受題目，其他種類會報錯。
 */
export function parseQuestionReply(input: string | unknown, opts: ReplyOptions): ReplyResult {
  let raw: unknown = input
  if (typeof input === 'string') {
    if (!input.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
    try {
      raw = JSON.parse(extractJson(input))
    } catch (err) {
      return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
    }
  }
  const obj: Record<string, unknown> = Array.isArray(raw) ? { questions: raw } : typeof raw === 'object' && raw !== null ? { ...(raw as object) } : {}
  if (!Array.isArray(obj.questions)) {
    return { ok: false, issues: [{ path: 'questions', message: '找不到題目陣列（questions）' }] }
  }
  if (!obj.questions.length) return { ok: false, issues: [{ path: 'questions', message: '沒有任何題目' }] }
  const others = ENTITY_KINDS.filter((k) => k !== 'questions' && Array.isArray(obj[k]) && (obj[k] as unknown[]).length)
  if (others.length) {
    return { ok: false, issues: [{ path: others.join('、'), message: '這裡只接受題目；其他內容請到「匯入」' }] }
  }

  const issues: ValidationIssue[] = []
  const questions = obj.questions.map((item, i) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      issues.push({ path: questionLabel(i), message: '不是物件' })
      return item
    }
    let q: Record<string, unknown> = { ...item }
    q.lang ??= opts.learnLang
    // AI 和手動表單把說明文字寫成字串（系統語言）；存成以語言為鍵，和卡片的定義一樣
    if (opts.systemLang) q = localizeQuestion(q as Partial<Question>, opts.systemLang) as Record<string, unknown>
    q.source ??= opts.source ?? 'ai'
    q.id ??= `q.${String(q.lang)}.${q.source}.${shortId()}`
    if (opts.tags?.length) q.tags = [...new Set([...(Array.isArray(q.tags) ? (q.tags as string[]) : []), ...opts.tags])]
    const result = questionSchema.safeParse(q)
    if (!result.success) {
      for (const issue of result.error.issues) {
        issues.push({ path: questionLabel(i, issue.path.map(String).join('.') || undefined), message: issue.message })
      }
    } else if (opts.knownSenseIds) {
      senseIdsOf(result.data).forEach((sid, si) => {
        if (!opts.knownSenseIds!.has(sid)) issues.push({ path: questionLabel(i, `senseIds[${si}]`), message: `找不到詞義 ${sid}` })
      })
    }
    if (result.success && opts.graph) return linkTestedWords(opts.graph, result.data)
    return q
  })
  if (issues.length) return { ok: false, issues }

  const parsed = parseExchangeFile({ format: 'noema', version: EXCHANGE_VERSION, questions })
  if (!parsed.ok) {
    return {
      ok: false,
      issues: parsed.issues.map((issue) => {
        const m = /^questions\[(\d+)\](?:\.(.*))?$/.exec(issue.path)
        return m ? { path: questionLabel(Number(m[1]), m[2]), message: issue.message } : issue
      }),
    }
  }
  return { ok: true, file: parsed.value, questions: parsed.value.questions }
}

/** 把多批題目合成一份交換格式檔案（手動輸入與貼回的題目一起匯入）。 */
export function questionsFile(questions: Question[]): ExchangeFile {
  return { format: 'noema', version: EXCHANGE_VERSION, lexemes: [], senses: [], relations: [], symbols: [], grammar: [], stories: [], passages: [], questions }
}
