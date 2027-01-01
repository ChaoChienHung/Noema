/**
 * 閱讀練習的出題 Prompt 與解析：閱讀測驗（文章＋題組）與克漏字（文章本身挖空）。
 * 即時練習與「新增練習題」的 AI 生成共用；手動新增也用同一個組裝方式（buildReadingSet），寫入仍走交換格式。
 *
 * 克漏字不另外加題型：存成一篇標了 `cloze` 的文章（內文把空格顯示成＿＿，給列表預覽）＋一題 fill_in_blank（題幹是含 {{答案}} 的全文）。
 * 句子重組也不另外加題型：標了 `sentence-building` 的改寫題（見 shared/exercise.ts 的 SENTENCE_BUILDING_TAG），不掛文章。
 *
 * 系統語言：每一題都帶著目前系統語言的 instruction（以語言為鍵），決定哪些系統語言看得到它；畫面上不顯示這個語言。
 * 文章本身沒有系統語言欄位，有這個系統語言看得到的題目才顯示（passageVisibleIn）。
 */
import { z } from 'zod'
import { defineMessages, messagesFor, uiLangOf, type UiLang } from './i18n.ts'
import { languageName } from './languages.ts'
import { BLANK_PATTERN, QUESTION_TYPES, type Passage, type Question } from './model.ts'
import type { QuestionResult } from './practiceFeedback.ts'
import { buildingChunks, DEFAULT_INSTRUCTION, SENTENCE_BUILDING_TAG, splitAlternatives } from './exercise.ts'
import { questionSupportsSystemLang } from './questionText.ts'
import { extractJson, parseQuestionReply, QUESTION_TYPE_LABELS, type QuestionType } from './questionBridge.ts'
import type { ValidationIssue } from './exchange.ts'
import type { ContentGraph } from './graph.ts'
import { senseLinks } from './questionLinks.ts'

/** 克漏字文章的標籤 */
export const CLOZE_TAG = 'cloze'

export const isCloze = (passage: Pick<Passage, 'tags'>) => passage.tags.includes(CLOZE_TAG)

export type ReadingKind = 'reading' | 'cloze' | 'building'

export interface ReadingTarget {
  senseId: string
  /** 詞（釋義） */
  text: string
}

export interface ReadingPromptOptions {
  kind: ReadingKind
  lang: string
  systemLang: string
  /** 其他要求：方向、要用到或避開的詞、程度等，原樣交給 LLM */
  notes?: string
  /** 閱讀測驗是題數，克漏字是空格數 */
  count: number
  /** 閱讀測驗的題型 */
  types?: QuestionType[]
  /** 想用到的詞；題目用 senseId 連回這些意思，作答後才知道要更新哪張卡 */
  words?: ReadingTarget[]
  /** 在哪裡作答：貼回 Noema 作答（預設），或直接在 AI 的對話裡答、最後貼回結果 */
  answerIn?: 'noema' | 'ai'
  /** 素材：用這篇文章出題（標題可以沒有，請 LLM 取一個）；沒有就請 LLM 寫一篇 */
  passage?: { title?: string; body: string }
  /** 克漏字的誘餌詞數量：放進詞庫、但哪一格都不對的詞 */
  distractors?: number
}

const P = defineMessages({
  'zh-Hant': {
    readingNew: (lang: string, system: string) => `你是 ${lang} 閱讀測驗的出題老師。請替母語是 ${system} 的學習者寫一篇短文，並依文章出題。`,
    readingOld: (lang: string, system: string) => `你是 ${lang} 閱讀測驗的出題老師。請替母語是 ${system} 的學習者依下面這篇文章出題。`,
    clozeNew: (lang: string, system: string) => `你是 ${lang} 克漏字測驗的出題老師。請替母語是 ${system} 的學習者寫一篇短文並挖空。`,
    clozeOld: (lang: string, system: string) => `你是 ${lang} 克漏字測驗的出題老師。請替母語是 ${system} 的學習者把下面這篇文章挖空。`,
    needs: '## 要求',
    anyTopic: '- 主題：不限，挑日常、有趣的題材。',
    anyLevel: '- 程度：沒有特別要求時用中級，句子自然、不要太艱澀。',
    needTitle: '- 文章沒有標題：取一個簡短的標題，放在 passage.title（body 照原文）。',
    distractors: (n: number) => `- 誘餌詞：另外給 ${n} 個 distractors，和答案的詞性、程度相近、看起來可能，但放進任何一格都不對；不要和答案重複。`,
    poolRule: '- 學習者會看到所有答案加上誘餌詞組成的詞庫，從裡面選詞填空；每格的標準答案彼此不要重複。',
    notesHead: '## 其他要求',
    count: (n: number) => `- 題數：${n} 題`,
    blanks: (n: number) => `- 空格數：${n} 個`,
    types: (list: string) => `- 題型：${list}（可以混用）`,
    words: '- 自然地用到下面「想練的詞」，盡量讓每個詞各考一次。',
    wordsHead: '## 想練的詞（senseId：詞）',
    senseRule: '- 每題的 senseIds 只填一個：這一題的答案在考的那個詞，照抄清單的 senseId；沒有考到清單裡的詞就填空陣列 []。',
    clozeSenseRule: '- 清單裡的詞優先挖成空格；senseIds 列出真的挖成空格的詞，照抄清單的 senseId。',
    testedRule: '- testedWords 填這一題的答案在考的單字或片語原形（went 填 go；不要拆成字根）；考的是理解內容、不是特定的詞時填空陣列 []。',
    clozeTestedRule: '- testedWords 列出每個空格在考的單字或片語原形（went 填 go；不要拆成字根）；只考文法的空格不用列。',
    chatHead: '## 進行方式',
    chatRules: (kind: ReadingKind, explain: string) => [
      kind === 'building' ? '1. 一次出一題：給情境和打散順序的詞塊，等我排好再出下一題。' : kind === 'cloze' ? '1. 先給挖好空格並編號的文章，以及打散順序的詞庫，等我一次填完。' : '1. 先給文章和全部題目（編號），等我一次作答。',
      '2. 我作答之前不要給答案或暗示。只有一個合理答案才出；沒作答的題目算答錯。',
      `3. 我答完後逐題批改，用${explain}簡短說明；拼錯或詞形不對算答錯。之後的追問不改變第一次作答的對錯。`,
      '4. 批改完，最後輸出一個 JSON（放在 ```json 區塊裡），讓我貼回 Noema：',
      '   - score：答對的題數（或格數）與總數',
      '   - results：每個有考到的「想練的詞」一筆；senseId 照抄清單，type 是題型，correct 是我第一次有沒有答對。沒考到的詞不要列。',
    ],
    article: '## 文章',
    rules: '## 規則',
    readingRules: (lang: string, explain: string) => [
      `1. 文章、題目的句子、選項與答案用 ${lang}；instruction 與 explanation 用${explain}。`,
      '2. 每一題都要讀懂文章才答得出來，答案在文章裡找得到根據；不要出常識就能答的題。',
      '3. 題型格式：',
      '   - mcq：prompt、options（3–4 個，長度相近、都說得通）、answer（等於其中一個選項）',
      '   - multi_select：prompt、options、answers（一個以上，都等於選項）',
      '   - fill_in_blank：prompt 是一句話，用 {{答案}} 挖空；instruction 寫直接顯示、足以判斷答案的必要線索，不洩漏完整答案；hint 是選填的額外提示。檢查其他合理答案，補充線索或重寫以消除歧義，仍合理的可接受寫法用 | 分隔',
      '   - transform（簡答）：prompt 是問題，answer 是標準答案；可接受的寫法用 | 分隔',
      '   - 每題都寫 explanation：一句話說明答案在文章哪裡。',
    ],
    clozeRules: (lang: string, explain: string) => [
      `1. 文章用 ${lang}；空格用 {{答案}}，可接受的寫法用 | 分隔（第一個是標準答案）。`,
      '2. 只挖考得出能力的地方（詞彙、搭配、文法、連接詞），答案要能從上下文唯一判斷；不要挖專有名詞或數字。',
      '3. 空格平均分布在全文，不要連著挖。',
      `4. explanation 用${explain}寫 1–3 句：這篇考了哪些重點。`,
    ],
    buildingIntro: (lang: string, system: string) => `你是 ${lang} 句子重組（sentence building）的出題老師。請替母語是 ${system} 的學習者出題：每題給一個情境（例如對方說的一句話），學習者要把打散的詞塊排成一句自然的回應。`,
    buildingRules: (lang: string, explain: string) => [
      `1. prompt（情境）與 answer 用 ${lang}；explanation 用${explain}。`,
      '2. answer 是正確的完整句子，用 / 切成 4–8 個詞塊（片語可以放同一塊），例：I / went to / the market / yesterday。',
      '3. 只有一種排法自然時只寫一個；真的有其他自然排法才用 | 接著寫（同樣的詞塊）。',
      '4. 練的是語序、文法與搭配；每題的句型不要重複。',
      '5. explanation 用一句話說明語序重點。',
    ],
    output: '只輸出 JSON（放在 ```json 區塊裡），不要其他文字：',
    explain: (lang: string) => ` ${lang} `,
    paragraphs: '段落之間用 \\n 分隔',
  },
  en: {
    readingNew: (lang: string, system: string) => `You write ${lang} reading-comprehension tests. Write a short passage for a learner whose native language is ${system}, then write questions on it.`,
    readingOld: (lang: string, system: string) => `You write ${lang} reading-comprehension tests. Write questions on the passage below for a learner whose native language is ${system}.`,
    clozeNew: (lang: string, system: string) => `You write ${lang} cloze tests. Write a short passage for a learner whose native language is ${system} and blank out words.`,
    clozeOld: (lang: string, system: string) => `You write ${lang} cloze tests. Blank out words in the passage below for a learner whose native language is ${system}.`,
    needs: '## Requirements',
    anyTopic: '- Topic: anything; pick something everyday and interesting.',
    anyLevel: '- Level: intermediate unless asked otherwise; natural sentences, not too hard.',
    needTitle: '- The passage has no title: give it a short one in passage.title (keep body as given).',
    distractors: (n: number) => `- Distractors: also give ${n} distractors — words of similar part of speech and level that look plausible but fit no blank; never repeat an answer.`,
    poolRule: '- The learner sees a word bank of all answers plus the distractors and fills the blanks from it; keep the model answers distinct.',
    notesHead: '## Other requests',
    count: (n: number) => `- Questions: ${n}`,
    blanks: (n: number) => `- Blanks: ${n}`,
    types: (list: string) => `- Question types: ${list} (mix them)`,
    words: '- Use the “Words to practise” below naturally; try to test each of them once.',
    wordsHead: '## Words to practise (senseId: word)',
    senseRule: '- Give each question exactly one senseId in senseIds: the listed word its answer tests, copied exactly; use an empty array [] if it tests none of them.',
    clozeSenseRule: '- Prefer blanking the listed words; senseIds lists the ones that really are blanks, copied exactly.',
    testedRule: '- In testedWords put the word or phrase the answer tests, in dictionary form (went → go; do not strip it to a root); use an empty array [] when the question tests comprehension rather than a specific word.',
    clozeTestedRule: '- testedWords lists the dictionary form of the word or phrase each blank tests (went → go; do not strip it to a root); leave out blanks that only test grammar.',
    chatHead: '## How to run it',
    chatRules: (kind: ReadingKind, explain: string) => [
      kind === 'building' ? '1. One item at a time: give the situation and the chunks in scrambled order, then wait for my answer.' : kind === 'cloze' ? '1. Show the passage with numbered blanks and a shuffled word bank, then wait for all my answers.' : '1. Show the passage and all the questions (numbered), then wait for all my answers.',
      '2. Give no answers or hints before I answer. Only ask what has one reasonable answer; count skipped questions as wrong.',
      `3. Then mark each answer with a brief explanation in${explain}. Misspellings and wrong word forms count as wrong. Follow-up chat never changes the result of my first answer.`,
      '4. After marking, output one JSON object (inside a ```json block) for me to paste into Noema:',
      '   - score: how many questions (or blanks) I got right, and the total',
      '   - results: one entry per listed word that was tested; copy senseId from the list, type is the question type, correct is whether my first answer was right. Leave out words that were not tested.',
    ],
    article: '## Passage',
    rules: '## Rules',
    readingRules: (lang: string, explain: string) => [
      `1. Write the passage, question sentences, options and answers in ${lang}; write instruction and explanation in${explain}.`,
      '2. Every question must need the passage to answer, with the answer grounded in the text; no general-knowledge questions.',
      '3. Formats:',
      '   - mcq: prompt, options (3–4, similar length, all plausible), answer (equal to one option)',
      '   - multi_select: prompt, options, answers (one or more, each equal to an option)',
      '   - fill_in_blank: prompt is a sentence with the answer marked {{answer}}; instruction gives a necessary visible clue without revealing the answer, and hint is optional. Check for other plausible answers, clarify or rewrite, and separate remaining accepted alternatives with |',
      '   - transform (short answer): prompt is the question, answer is the model answer; separate alternatives with |',
      '   - Give every question an explanation: one sentence on where the answer is in the passage.',
    ],
    clozeRules: (lang: string, explain: string) => [
      `1. Write the passage in ${lang}; mark blanks as {{answer}}, alternatives separated by | (the first is the model answer).`,
      '2. Only blank what tests skill (vocabulary, collocations, grammar, connectives); each answer must follow from context alone. Never blank names or numbers.',
      '3. Spread blanks through the text; never two in a row.',
      `4. Write explanation in${explain}: 1–3 sentences on what this cloze tests.`,
    ],
    buildingIntro: (lang: string, system: string) => `You write ${lang} sentence-building exercises for a learner whose native language is ${system}. Each item gives a situation (such as something the other person says); the learner puts scrambled chunks in order to form a natural reply.`,
    buildingRules: (lang: string, explain: string) => [
      `1. Write prompt (the situation) and answer in ${lang}; write explanation in${explain}.`,
      '2. answer is the correct full sentence split by / into 4–8 chunks (a phrase may stay together), e.g. I / went to / the market / yesterday.',
      '3. Give one order unless another is truly natural; then add it after | (same chunks).',
      '4. Practise word order, grammar and collocations; vary the sentence patterns.',
      '5. explanation: one sentence on the word-order point.',
    ],
    output: 'Output only JSON (inside a ```json block), with no other text:',
    explain: (lang: string) => ` ${lang}`,
    paragraphs: 'separate paragraphs with \\n',
  },
})

const nameOf = (code: string) => `${languageName(code)} (${code})`

export function buildReadingPrompt(o: ReadingPromptOptions, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(P, uiLang)
  const typeLabels = QUESTION_TYPE_LABELS[uiLang] ?? QUESTION_TYPE_LABELS['zh-Hant']
  const lang = nameOf(o.lang)
  const system = nameOf(o.systemLang)
  const explain = t.explain(o.lang === o.systemLang ? lang : system)
  // 用既有文章出題時不指定詞
  const words = o.passage && o.kind !== 'building' ? [] : (o.words ?? [])
  const wordList = words.length ? ['', t.wordsHead, ...words.map((w) => `- ${w.senseId}: ${w.text}`)] : []
  const chat = o.answerIn === 'ai'
  const chatRules = [
    '',
    t.chatHead,
    ...t.chatRules(o.kind, explain),
    '```json',
    JSON.stringify({ score: { correct: 0, total: o.count }, results: words.length ? [{ senseId: words[0].senseId, type: o.kind === 'reading' ? (o.types?.[0] ?? 'mcq') : o.kind === 'cloze' ? 'fill_in_blank' : 'transform', correct: true }] : [] }, null, 2),
    '```',
  ]
  const notes = o.notes?.trim() ? ['', t.notesHead, o.notes.trim()] : []
  if (o.kind === 'building') {
    return [
      t.buildingIntro(lang, system),
      '',
      t.needs,
      t.anyTopic,
      t.anyLevel,
      t.count(o.count),
      ...(words.length ? [t.words] : []),
      ...wordList,
      ...notes,
      ...(chat ? chatRules : [
      '',
      t.rules,
      ...t.buildingRules(lang, explain),
      ...(words.length ? [t.senseRule] : []),
      '',
      t.output,
      '```json',
      JSON.stringify({ questions: [{ prompt: '…', answer: '… / … / … / …', explanation: '…', ...(words.length ? { senseIds: [words[0].senseId] } : {}) }] }, null, 2),
      '```',
      ]),
    ].join('\n')
  }
  const cloze = o.kind === 'cloze'
  const intro = cloze ? (o.passage ? t.clozeOld : t.clozeNew) : o.passage ? t.readingOld : t.readingNew
  const needTitle = Boolean(o.passage && !o.passage.title?.trim())
  const distractors = cloze && o.distractors ? o.distractors : 0
  const example = cloze
    ? { passage: { title: '…', body: `… {{answer}} … (${t.paragraphs})` }, ...(distractors ? { distractors: ['…', '…'] } : {}), explanation: '…', ...(words.length ? { senseIds: words.slice(0, 2).map((w) => w.senseId) } : {}), testedWords: ['…'] }
    : {
        ...(o.passage && !needTitle ? {} : { passage: { title: '…', ...(o.passage ? {} : { body: `… (${t.paragraphs})` }) } }),
        questions: [{ type: 'mcq', instruction: '…', prompt: '…', options: ['…', '…', '…'], answer: '…', explanation: '…', ...(words.length ? { senseIds: [words[0].senseId] } : {}), testedWords: ['…'] }],
      }
  return [
    intro(lang, system),
    '',
    t.needs,
    ...(o.passage ? (needTitle ? [t.needTitle] : []) : [t.anyTopic, t.anyLevel]),
    cloze ? t.blanks(o.count) : t.count(o.count),
    ...(cloze ? [t.poolRule] : []),
    ...(distractors ? [t.distractors(distractors)] : []),
    ...(!cloze && o.types?.length ? [t.types(o.types.map((ty) => `${ty}（${typeLabels[ty]}）`).join('、'))] : []),
    ...(words.length ? [t.words] : []),
    ...wordList,
    ...notes,
    ...(o.passage ? ['', t.article, ...(o.passage.title?.trim() ? [`# ${o.passage.title.trim()}`] : []), o.passage.body] : []),
    ...(chat
      ? chatRules
      : [
          '',
          t.rules,
          ...(cloze ? t.clozeRules(lang, explain) : t.readingRules(lang, explain)),
          ...(words.length ? [cloze ? t.clozeSenseRule : t.senseRule] : []),
          cloze ? t.clozeTestedRule : t.testedRule,
          '',
          t.output,
          '```json',
          JSON.stringify(example, null, 2),
          '```',
        ]),
  ].join('\n')
}

const shortId = () => globalThis.crypto.randomUUID().slice(0, 8)

const READING_INSTRUCTION = defineMessages({
  'zh-Hant': { transform: '依文章回答' },
  en: { transform: 'Answer from the passage' },
})

/**
 * 沒有作答說明的題目補上系統語言的作答說明（字串，parseQuestionReply 會存成以這個系統語言為鍵）：
 * 這樣題目就標記了它屬於哪個系統語言，別的系統語言看不到。選擇、多選、填空畫面上仍顯示統一的說明。
 */
function withSystemInstruction(item: unknown, systemLang: string, building = false): unknown {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item
  const q = item as Record<string, unknown>
  if (q.instruction !== undefined && q.instruction !== '') return item
  const ui = uiLangOf(systemLang)
  const type = typeof q.type === 'string' ? q.type : ''
  const text = building
    ? messagesFor(DEFAULT_INSTRUCTION, ui).building
    : type === 'transform'
      ? messagesFor(READING_INSTRUCTION, ui).transform
      : (messagesFor(DEFAULT_INSTRUCTION, ui) as Record<string, string>)[type]
  return text ? { ...q, instruction: text } : item
}

/** 文章沒有系統語言欄位：有這個系統語言看得到的題目才顯示 */
export function passageVisibleIn(passage: Pick<Passage, 'id'>, questions: readonly Question[], systemLang: string): boolean {
  return questions.some((q) => q.passageId === passage.id && questionSupportsSystemLang(q, systemLang))
}

/** 句子重組：每題是情境＋用 / 切好詞塊的答案 */
export function buildBuildingSet(input: { lang: string; systemLang: string; items: unknown[]; source?: Question['source'] }): { ok: true; questions: Question[] } | { ok: false; issues: ValidationIssue[] } {
  if (!input.items.length) return { ok: false, issues: [{ path: 'questions', message: '沒有任何題目' }] }
  const issues: ValidationIssue[] = []
  const items = input.items.map((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const q = item as Record<string, unknown>
    if (buildingChunks(String(q.answer ?? '')).length < 2) issues.push({ path: `第 ${i + 1} 題.answer`, message: '至少要用 / 切成兩個詞塊' })
    const tags = Array.isArray(q.tags) ? (q.tags as string[]) : []
    return withSystemInstruction({ ...q, type: 'transform', tags: [...new Set([...tags, SENTENCE_BUILDING_TAG])] }, input.systemLang, true)
  })
  if (issues.length) return { ok: false, issues }
  const q = parseQuestionReply(items, { learnLang: input.lang, systemLang: input.systemLang, source: input.source ?? 'manual' })
  return q.ok ? { ok: true, questions: q.questions } : q
}

/** 新文章：ID 由程式給 */
export const newPassage = (lang: string, title: string, body: string): Passage => ({ id: `pas.${lang}.${shortId()}`, lang, title: title.trim(), body: body.trim(), senseIds: [], tags: [] })

export type ReadingSetResult = { ok: true; passage: Passage; questions: Question[] } | { ok: false; issues: ValidationIssue[] }

/**
 * 克漏字的詞庫（存在填空題的 options）：每格的標準答案＋誘餌詞，去掉重複；和任一格可接受寫法相同的誘餌詞不算。
 * 作答時詞庫顯示在文章上方，點詞就填進下一個空格。
 */
export function clozePool(body: string, distractors: readonly string[] = []): string[] {
  const blanks = [...body.matchAll(BLANK_PATTERN)].map((m) => splitAlternatives(m[1]))
  const accepted = new Set(blanks.flat().map((a) => a.toLowerCase()))
  const decoys = distractors.map((d) => d.trim()).filter((d) => d && !accepted.has(d.toLowerCase()))
  return [...new Set([...blanks.map((b) => b[0]).filter(Boolean), ...decoys])]
}

/** 克漏字：含 {{答案}} 的全文 → 一篇文章（空格顯示成＿＿）＋一題填空 */
export function buildClozeSet(input: {
  lang: string
  systemLang: string
  title: string
  body: string
  explanation?: string
  /** 誘餌詞：放進詞庫、但哪一格都不對 */
  distractors?: string[]
  /** 挖成空格的單字（意思） */
  senseIds?: string[]
  /** 空格在考的字（原形） */
  testedWords?: string[]
  graph?: ContentGraph
  source?: Question['source']
}): ReadingSetResult {
  const body = input.body.trim()
  if (!input.title.trim()) return { ok: false, issues: [{ path: 'passage.title', message: '是空的' }] }
  if (!body.match(BLANK_PATTERN)) return { ok: false, issues: [{ path: 'passage.body', message: '沒有任何 {{空格}}' }] }
  const passage: Passage = {
    id: `pas.${input.lang}.${shortId()}`,
    lang: input.lang,
    title: input.title.trim(),
    body: body.replace(BLANK_PATTERN, '＿＿'),
    senseIds: [],
    tags: [CLOZE_TAG],
  }
  const q = parseQuestionReply(
    [
      withSystemInstruction(
        {
          type: 'fill_in_blank',
          prompt: body,
          passageId: passage.id,
          options: clozePool(body, input.distractors),
          senseIds: [...new Set(input.senseIds ?? [])],
          testedWords: input.testedWords,
          ...(input.explanation?.trim() ? { explanation: input.explanation.trim() } : {}),
        },
        input.systemLang,
      ),
    ],
    { learnLang: input.lang, systemLang: input.systemLang, graph: input.graph, source: input.source ?? 'manual' },
  )
  return q.ok ? { ok: true, passage, questions: q.questions } : q
}

/** 閱讀測驗：文章（新的或既有的）＋題目（AI 回的或手動表單組的物件），題目都掛到這篇文章 */
export function buildReadingSet(input: {
  lang: string
  systemLang: string
  passage: Passage | { title: string; body: string }
  questions: unknown[]
  graph?: ContentGraph
  source?: Question['source']
}): ReadingSetResult {
  const p = input.passage
  const passage: Passage =
    'id' in p ? p : newPassage(input.lang, p.title, p.body)
  if (!passage.title || !passage.body) return { ok: false, issues: [{ path: 'passage', message: '標題或內容是空的' }] }
  if (!input.questions.length) return { ok: false, issues: [{ path: 'questions', message: '沒有任何題目' }] }
  const q = parseQuestionReply(
    input.questions.map((item) => withSystemInstruction(item && typeof item === 'object' && !Array.isArray(item) ? { ...item, passageId: passage.id } : item, input.systemLang)),
    { learnLang: input.lang, systemLang: input.systemLang, graph: input.graph, source: input.source ?? 'manual' },
  )
  return q.ok ? { ok: true, passage, questions: q.questions } : q
}

const replySchema = z.object({
  passage: z.object({ title: z.string().optional(), body: z.string().optional() }).optional(),
  distractors: z.array(z.string()).optional(),
  questions: z.array(z.unknown()).optional(),
  explanation: z.string().optional(),
  senseIds: z.array(z.string()).optional().catch(undefined),
  testedWords: z.array(z.string()).optional().catch(undefined),
})

function parseRaw(reply: string): { ok: true; value: z.infer<typeof replySchema> } | { ok: false; issues: ValidationIssue[] } {
  if (!reply.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(reply))
  } catch (err) {
    return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
  }
  // 只回一個陣列也接受（當作 questions）
  const parsed = replySchema.safeParse(Array.isArray(raw) ? { questions: raw } : raw)
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, issues: [{ path: '(回答)', message: '格式不對' }] }
}

/** AI 回的題目只留 Prompt 裡選定的詞，一題一個；其他的不猜（同一個詞有好幾個意思時分不出來） */
function linkTargets(questions: unknown[], targetIds: readonly string[] = []): unknown[] {
  return questions.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    // 連結只由這裡決定，AI 自己寫的 links 不採用
    const { senseIds: ids, links: _links, ...rest } = item as Record<string, unknown>
    return { ...rest, senseIds: (Array.isArray(ids) ? ids : []).filter((id) => targetIds.includes(id as string)).slice(0, 1) }
  })
}

const resultsSchema = z.object({
  score: z.object({ correct: z.number().int().min(0), total: z.number().int().min(1) }).refine((s) => s.correct <= s.total).optional().catch(undefined),
  results: z.array(z.unknown()),
})
const resultSchema = z.object({ senseId: z.string().min(1), type: z.enum(QUESTION_TYPES).optional().catch(undefined), correct: z.boolean() })

export interface ChatResults {
  score?: { correct: number; total: number }
  results: QuestionResult[]
  /** 格式不對或卡庫裡沒有的意思，略過幾筆 */
  skipped: number
}

/** 解析在 AI 對話裡作答後貼回的結果。克漏字有詞庫、句子重組有詞塊，和 Noema 裡作答一樣算辨認題。 */
export function parseChatResults(reply: string, o: { kind: ReadingKind; known: (senseId: string) => boolean }): ({ ok: true } & ChatResults) | { ok: false; issues: ValidationIssue[] } {
  if (!reply.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(reply))
  } catch (err) {
    return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
  }
  const parsed = resultsSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, issues: [{ path: 'results', message: '格式不對' }] }
  const results = parsed.data.results.flatMap((item): QuestionResult[] => {
    const r = resultSchema.safeParse(item)
    if (!r.success || !o.known(r.data.senseId)) return []
    const type = r.data.type ?? 'mcq'
    const recognised = o.kind !== 'reading' || type === 'mcq' || type === 'multi_select'
    return [{ question: { type, options: recognised ? ['…'] : undefined, tags: [], links: senseLinks([r.data.senseId]) }, correct: r.data.correct }]
  })
  return { ok: true, score: parsed.data.score, results, skipped: parsed.data.results.length - results.length }
}

/** 解析 AI 回的句子重組題；targetIds 是 Prompt 裡選定的詞 */
export function parseBuildingReply(reply: string, o: { lang: string; systemLang: string; targetIds?: readonly string[] }) {
  const raw = parseRaw(reply)
  if (!raw.ok) return raw
  return buildBuildingSet({ ...o, items: linkTargets(raw.value.questions ?? [], o.targetIds), source: 'ai' })
}

/** 解析 AI 回的閱讀測驗或克漏字；用既有文章時沿用那篇 */
export function parseReadingReply(
  reply: string,
  o: { kind: 'reading' | 'cloze'; lang: string; systemLang: string; passage?: Passage | { title?: string; body: string }; targetIds?: readonly string[]; graph?: ContentGraph },
): ReadingSetResult {
  const raw = parseRaw(reply)
  if (!raw.ok) return raw
  const r = raw.value
  if (o.kind === 'cloze') {
    if (!r.passage?.body) return { ok: false, issues: [{ path: 'passage', message: '找不到文章' }] }
    return buildClozeSet({
      lang: o.lang,
      systemLang: o.systemLang,
      title: o.passage?.title?.trim() || r.passage.title || '',
      body: r.passage.body,
      explanation: r.explanation,
      distractors: r.distractors,
      senseIds: r.senseIds?.filter((id) => o.targetIds?.includes(id)),
      testedWords: r.testedWords,
      graph: o.graph,
      source: 'ai',
    })
  }
  // 既有文章沿用；素材沒有標題時用 AI 取的；沒有素材就用 AI 寫的文章
  const passage =
    o.passage && 'id' in o.passage
      ? o.passage
      : o.passage
        ? { title: o.passage.title?.trim() || r.passage?.title || '', body: o.passage.body }
        : r.passage?.body
          ? { title: r.passage.title ?? '', body: r.passage.body }
          : undefined
  if (!passage) return { ok: false, issues: [{ path: 'passage', message: '找不到文章' }] }
  return buildReadingSet({ lang: o.lang, systemLang: o.systemLang, passage, questions: linkTargets(r.questions ?? [], o.targetIds), graph: o.graph, source: 'ai' })
}
