/**
 * 作答後的 AI 助教：解析一題（buildExplainPrompt／parseExplainReply）與延伸練習（buildSimilarPrompt／parseSimilarReply）。
 * Mode A（複製 Prompt、貼回）、Mode B（雲端 API）、Mode C（本機 LLM）共用這裡的 Prompt 與解析；契約見 docs/specs/ai-provider-spec.md〈題目解析與類似題〉。
 *
 * - 解析是給人看的 Markdown，不寫入 Vault。
 * - 類似題沿用出題的規則與輸出格式（shared/questionBridge.ts 的 buildQuestionPrompt），解析成題目後先作答，
 *   使用者再勾要存哪些；存檔一律走 /api/import（shared/exchange.ts）。
 * 題目可能還沒存（即時練習），所以請求帶整題內容，不帶 ID。
 */
import { z } from 'zod'
import { buildingChunks, parseBlanks, SENTENCE_BUILDING_TAG } from './exercise.ts'
import type { ValidationIssue } from './exchange.ts'
import { definitionIn, type ContentGraph } from './graph.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'
import { isKnownLanguage, languageName } from './languages.ts'
import { passageSchema, QUESTION_TYPES, questionSchema, type Passage, type Question } from './model.ts'
import { buildQuestionPrompt, extractJson, parseQuestionReply, QUESTION_TYPE_LABELS, questionsFile, type QuestionType, type ReplyResult } from './questionBridge.ts'
import { questionTextIn } from './questionText.ts'
import { senseIdsOf } from './questionLinks.ts'

/** 一次最多出幾題類似題 */
export const SIMILAR_LIMIT = 10
/** 追問的字數上限 */
export const FOLLOWUP_LIMIT = 1000
/** 學習者作答的字數上限 */
export const USER_ANSWER_LIMIT = 2000
/** 原題的文章放進 Prompt 的字數上限（太長只取開頭） */
const PASSAGE_EXCERPT = 4000

const knownLang = z.string().refine(isKnownLanguage, { message: '不在語言註冊表中的語言代碼' })

/** 作答過的一題：題目本身（可能還沒存）、它的文章、學習者的作答與對錯 */
export const answeredQuestionSchema = z.object({
  question: questionSchema,
  passage: passageSchema.optional(),
  userAnswer: z.string().max(USER_ANSWER_LIMIT).default(''),
  correct: z.boolean().optional(),
  /** 解析與說明用的語言 */
  systemLang: knownLang,
})
export type AnsweredQuestion = z.input<typeof answeredQuestionSchema>

export const explainRequestSchema = answeredQuestionSchema.extend({
  /** 學習者的追問（選填） */
  followup: z.string().max(FOLLOWUP_LIMIT).optional(),
})
export type ExplainRequest = z.input<typeof explainRequestSchema>

export const similarRequestSchema = answeredQuestionSchema.extend({
  /** 最多幾題（上限，不是目標） */
  count: z.number().int().min(1).max(SIMILAR_LIMIT),
  /** 題型；沒給就和原題一樣 */
  types: z.array(z.enum(QUESTION_TYPES)).min(1).optional(),
  notes: z.string().max(FOLLOWUP_LIMIT).optional(),
})
export type SimilarRequest = z.input<typeof similarRequestSchema>

const isBuilding = (q: Pick<Question, 'tags'>) => q.tags.includes(SENTENCE_BUILDING_TAG)

const A = defineMessages({
  'zh-Hant': {
    sep: '：',
    type: '題型',
    instruction: '作答說明',
    hint: '提示',
    prompt: '題目',
    blankNote: '（{{ }} 裡是空格的正確答案，學習者作答時看不到；| 分隔可接受的寫法）',
    options: '選項',
    answer: '正確答案',
    userAnswer: '學習者的作答',
    noAnswer: '（沒有作答）',
    right: '答對',
    wrong: '答錯',
    explanation: '題庫裡的簡短解析',
    passageHead: (title: string) => `## 原題的文章：${title}`,
    passageCut: '（以下省略）',
    wordsHead: '## 本題目標詞彙',
    word: (form: string, def?: string) => (def ? `- ${form}：${def}` : `- ${form}`),
    // 解析
    explainIntro: (learn: string) => `你是${learn}老師。學習者剛做完下面這題，請用好讀的方式解析。`,
    explainHead: '## 回答要求',
    explainLang: (system: string, learn: string) => `1. 用${system}解說；${learn}的例句與詞照原文寫，必要時附翻譯。`,
    explainRules: [
      '2. 先一句話說明正確答案為什麼對：意思、詞性與詞形、文法或搭配。',
      '3. 學習者答錯時，直接指出學習者的作答錯在哪裡、可能混淆了什麼（例：相近詞、時態、介系詞）；答對時補充容易錯的地方。',
      '4. 有選項時，逐一用一句話說明其他選項為什麼不合適。',
      '5. 補充這個詞或句型的用法重點與 1–2 個自然的例句；不要捏造不存在的用法。',
      '6. 精簡：用 Markdown 的短段落與條列，不要重抄題目，不要輸出 JSON。',
    ],
    followupRule: '0. 學習者有追問：先單獨用一小段回答追問，再做其他說明。',
    questionHead: '## 題目',
    followupHead: '## 學習者的追問',
    // 類似題
    similarIntro: (learn: string, n: number) =>
      `你是${learn}的語言測驗出題者。學習者剛做完下面的「原題」，請出最多 ${n} 題類似題，幫學習者鞏固同一個考點（題目品質優先，不夠好的不要湊數）。`,
    similarRules: (wrong: boolean) => [
      '10. 類似題考和原題相同的考點（同一個詞義、搭配、文法或句型），但換新的句子與語境；不要照抄或只改一兩個字。',
      wrong
        ? '11. 學習者這題答錯：針對作答透露的混淆設計題目（例：把選錯的詞放進能分辨的語境、或考它和正確答案的差別），由淺入深。'
        : '11. 學習者這題答對：類似題稍微提高難度或換一種用法，確認真的掌握。',
      '12. 每題都要自帶足夠的語境，不能依賴原題的文章作答；不要寫 passageId。',
    ],
    buildingRule: '13. 這是句子重組：題型用 transform，prompt 寫情境或要回應的話，answer 是正確的完整句子，用 / 切成 4–8 個詞塊（片語可以放同一塊），例：I / went to / the market / yesterday。',
    originalHead: '## 原題',
  },
  en: {
    sep: ': ',
    type: 'Type',
    instruction: 'Instructions',
    hint: 'Hint',
    prompt: 'Question',
    blankNote: '(the text inside {{ }} is the correct answer for that blank, hidden from the learner; | separates accepted forms)',
    options: 'Options',
    answer: 'Correct answer',
    userAnswer: "Learner's answer",
    noAnswer: '(no answer)',
    right: 'correct',
    wrong: 'incorrect',
    explanation: 'Brief explanation from the question bank',
    passageHead: (title: string) => `## Passage of the original question: ${title}`,
    passageCut: '(truncated)',
    wordsHead: '## Target vocabulary',
    word: (form: string, def?: string) => (def ? `- ${form}: ${def}` : `- ${form}`),
    explainIntro: (learn: string) => `You are a ${learn} teacher. The learner just answered the question below; explain it clearly.`,
    explainHead: '## Instructions',
    explainLang: (system: string, learn: string) => `1. Explain in ${system}; keep ${learn} example sentences and words as they are, with a translation when needed.`,
    explainRules: [
      '2. Start with one sentence on why the correct answer is right: meaning, part of speech and form, grammar or collocation.',
      "3. If the learner was wrong, say exactly what is wrong with their answer and what they probably confused (e.g. a similar word, tense, preposition); if they were right, point out the common pitfall.",
      '4. If there are options, say in one sentence each why the other options do not fit.',
      "5. Add the key usage points of the word or pattern and 1–2 natural example sentences; don't invent usage that doesn't exist.",
      "6. Keep it short: Markdown with short paragraphs and bullet points; don't copy the question again; don't output JSON.",
    ],
    followupRule: "0. The learner asked a follow-up: answer it first in its own short section, then explain the rest.",
    questionHead: '## Question',
    followupHead: "## Learner's follow-up",
    similarIntro: (learn: string, n: number) =>
      `You write ${learn} language tests. The learner just answered the "Original question" below. Write at most ${n} similar questions to reinforce the same point (quality first; don't pad with weak questions).`,
    similarRules: (wrong: boolean) => [
      "10. Similar questions test the same point as the original (the same meaning, collocation, grammar or pattern) in new sentences and contexts; don't copy it or change only a word or two.",
      wrong
        ? '11. The learner got it wrong: target the confusion their answer shows (e.g. put the word they chose in a context that tells them apart, or test the difference from the correct answer), from easier to harder.'
        : '11. The learner got it right: make the similar questions slightly harder or use another usage, to check they really have it.',
      "12. Each question must carry enough context on its own and must not depend on the original passage; don't write passageId.",
    ],
    buildingRule: '13. This is sentence building: use type transform; prompt is the situation or the line to reply to; answer is the correct full sentence split by / into 4–8 chunks (a phrase may stay together), e.g. I / went to / the market / yesterday.',
    originalHead: '## Original question',
  },
})

/** 正確答案寫成一行（填空題列出每一格） */
function correctAnswerText(q: Question): string {
  if (q.type === 'mcq') return q.answer ?? ''
  if (q.type === 'multi_select') return (q.answers ?? []).join(' / ')
  if (q.type === 'fill_in_blank') return parseBlanks(q.prompt).blanks.map((b, i) => `(${i + 1}) ${b.join(' | ')}`).join('  ')
  return q.answer ?? ''
}

/** 原題的描述：題型、說明、題目、選項、答案、學習者的作答 */
function describeQuestion(input: z.output<typeof answeredQuestionSchema>, uiLang: UiLang): string[] {
  const t = messagesFor(A, uiLang)
  const { question: q, systemLang } = input
  const line = (label: string, value: string) => `- ${label}${t.sep}${value}`
  const lines = [line(t.type, `${q.type}（${messagesFor(QUESTION_TYPE_LABELS, uiLang)[q.type as QuestionType]}）`)]
  const instruction = questionTextIn(q, 'instruction', systemLang)
  const hint = questionTextIn(q, 'hint', systemLang)
  if (instruction) lines.push(line(t.instruction, instruction))
  if (hint) lines.push(line(t.hint, hint))
  lines.push(line(t.prompt, q.prompt + (q.type === 'fill_in_blank' ? ` ${t.blankNote}` : '')))
  if (q.options?.length) lines.push(line(t.options, q.options.join(' / ')))
  lines.push(line(t.answer, correctAnswerText(q)))
  const status = input.correct === undefined ? '' : `（${input.correct ? t.right : t.wrong}）`
  lines.push(line(t.userAnswer, (input.userAnswer.trim() || t.noAnswer) + status))
  const explanation = questionTextIn(q, 'explanation', systemLang)
  if (explanation) lines.push(line(t.explanation, explanation))
  return lines
}

function passageSection(passage: Passage | undefined, uiLang: UiLang): string[] {
  if (!passage) return []
  const t = messagesFor(A, uiLang)
  const body = passage.body.length > PASSAGE_EXCERPT ? `${passage.body.slice(0, PASSAGE_EXCERPT)}\n${t.passageCut}` : passage.body
  return [t.passageHead(passage.title), body]
}

/** 本題目標詞彙（卡庫裡找得到的詞義）：詞與系統語言的定義 */
function wordsSection(graph: ContentGraph, q: Question, systemLang: string, uiLang: UiLang): string[] {
  const t = messagesFor(A, uiLang)
  const words = senseIdsOf(q).flatMap((sid) => {
    const word = graph.word(sid)
    return word ? [t.word(word.lexeme.form, definitionIn(word, systemLang))] : []
  })
  return words.length ? [t.wordsHead, ...words] : []
}

/** 解析一題的 Prompt：回答是給人看的 Markdown */
export function buildExplainPrompt(graph: ContentGraph, request: ExplainRequest, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(A, uiLang)
  const input = explainRequestSchema.parse(request)
  const learn = languageName(input.question.lang)
  const system = languageName(input.systemLang)
  const followup = input.followup?.trim()
  const words = wordsSection(graph, input.question, input.systemLang, uiLang)
  const passage = passageSection(input.passage, uiLang)
  return [
    t.explainIntro(learn),
    '',
    t.explainHead,
    ...(followup ? [t.followupRule] : []),
    t.explainLang(system, learn),
    ...t.explainRules,
    '',
    t.questionHead,
    ...describeQuestion(input, uiLang),
    ...(words.length ? ['', ...words] : []),
    ...(followup ? ['', t.followupHead, followup] : []),
    ...(passage.length ? ['', ...passage] : []),
  ].join('\n')
}

export type ExplainResult = { ok: true; text: string } | { ok: false; issues: ValidationIssue[] }

/**
 * 解析的回答：Markdown 文字。容許整段包在 ```markdown 區塊裡，或回 { "explanation": "…" } 的 JSON；空的就報錯。
 */
export function parseExplainReply(reply: string): ExplainResult {
  let text = reply.replace(/\r\n/g, '\n').trim()
  const fenced = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/.exec(text)
  if (fenced) text = fenced[1].trim()
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(extractJson(text)) as unknown
      const value = typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>).explanation : undefined
      if (typeof value === 'string') text = value.trim()
    } catch {
      // 不是 JSON：當成一般文字
    }
  }
  if (!text) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
  return { ok: true, text }
}

/** 類似題的題型：句子重組固定是改寫題；沒指定就和原題一樣 */
export function similarTypes(request: Pick<SimilarRequest, 'question' | 'types'>): QuestionType[] {
  const q = questionSchema.parse(request.question)
  if (isBuilding(q)) return ['transform']
  return request.types?.length ? request.types : [q.type]
}

/** 出類似題的 Prompt：沿用出題的規則與輸出格式，加上原題與針對答錯的規則 */
export function buildSimilarPrompt(graph: ContentGraph, request: SimilarRequest, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(A, uiLang)
  const input = similarRequestSchema.parse(request)
  const q = input.question
  return buildQuestionPrompt(
    graph,
    {
      senseIds: senseIdsOf(q).filter((sid) => graph.word(sid)),
      types: similarTypes(input),
      count: input.count,
      learnLang: q.lang,
      systemLang: input.systemLang,
      notes: input.notes,
      focus: {
        intro: t.similarIntro(languageName(q.lang), input.count),
        rules: [...t.similarRules(input.correct === false), ...(isBuilding(q) ? [t.buildingRule] : [])],
        sections: [[t.originalHead, ...describeQuestion(input, uiLang)].join('\n'), passageSection(input.passage, uiLang).join('\n')].filter(Boolean),
      },
    },
    uiLang,
  )
}

/**
 * 解析類似題的回答：和出題同一個解析器（parseQuestionReply），再多三件事——
 * 類似題不掛文章或集（拿掉 passageId、episodeId）、句子重組加上標籤並檢查詞塊、只接受原題的語言。
 */
export function parseSimilarReply(reply: string, request: SimilarRequest, knownSenseIds?: ReadonlySet<string>, graph?: ContentGraph): ReplyResult {
  const input = similarRequestSchema.parse(request)
  const q = input.question
  const building = isBuilding(q)
  const parsed = parseQuestionReply(reply, {
    learnLang: q.lang,
    systemLang: input.systemLang,
    knownSenseIds,
    graph,
    tags: building ? [SENTENCE_BUILDING_TAG] : [],
  })
  if (!parsed.ok) return parsed
  const issues: ValidationIssue[] = []
  const questions = parsed.questions.map((item, i) => {
    if (item.lang !== q.lang) issues.push({ path: `第 ${i + 1} 題 · lang`, message: `類似題要和原題同一個語言（${q.lang}）` })
    if (building && (item.type !== 'transform' || buildingChunks(item.answer ?? '').length < 2)) {
      issues.push({ path: `第 ${i + 1} 題 · answer`, message: '句子重組要是 transform，答案至少用 / 切成兩個詞塊' })
    }
    const rest = { ...item }
    delete rest.passageId
    delete rest.episodeId
    return rest
  })
  if (issues.length) return { ok: false, issues }
  return { ok: true, file: questionsFile(questions), questions }
}
