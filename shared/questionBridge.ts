/**
 * 出題的 Prompt Bridge（Mode A）：組出給外部 LLM 的出題 Prompt，並把 LLM 的回答解析成題目。
 * 解析結果是交換格式檔案，之後一律送進 /api/import（shared/exchange.ts 的單一寫入入口）；
 * 這裡只多做兩件事：剝掉 ``` 圍欄、把錯誤翻成「第幾題的哪個欄位」。
 */
import { localizeQuestion } from './questionText.ts'
import { parseExchangeFile, type ValidationIssue } from './exchange.ts'
import { definitionIn, type ContentGraph } from './graph.ts'
import { languageName } from './languages.ts'
import { ENTITY_KINDS, EXCHANGE_VERSION, QUESTION_TYPES, questionSchema, type ExchangeFile, type Question } from './model.ts'

export type QuestionType = (typeof QUESTION_TYPES)[number]

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: '選擇題',
  multi_select: '多選題',
  fill_in_blank: '填空題',
  transform: '句子改寫',
}

export interface QuestionPromptOptions {
  /** 要考的詞義（一個詞義是一個意思） */
  senseIds: string[]
  types: QuestionType[]
  /** 總題數 */
  count: number
  learnLang: string
  systemLang: string
  /** 使用者另外的要求，例：「偏向文學語境」「難度 3」 */
  notes?: string
}

/** 單一題目在 Prompt 範例裡的樣子；欄位與 questionSchema 一致（省略 id、source，由匯入補上）。 */
function exampleFor(type: QuestionType, senseId: string) {
  if (type === 'mcq') {
    return { type, hint: '…（選填）', prompt: '…', options: ['…', '…', '…', '…'], answer: '（和其中一個選項完全相同）', explanation: '…', senseIds: [senseId] }
  }
  if (type === 'multi_select') {
    return { type, hint: '…（選填）', prompt: '…', options: ['…', '…', '…', '…'], answers: ['（所有正確選項，各自和選項完全相同）'], explanation: '…', senseIds: [senseId] }
  }
  if (type === 'transform') {
    return { type, instruction: '…（說明要怎麼改）', hint: '…（選填）', prompt: '…（原句）', answer: '可接受寫法1|可接受寫法2', explanation: '…', senseIds: [senseId] }
  }
  return { type, hint: '…（選填，不包含答案）', prompt: '…{{答案}}…', explanation: '…', senseIds: [senseId] }
}

/** 組出可以直接貼到任何 LLM 的出題 Prompt。 */
export function buildQuestionPrompt(graph: ContentGraph, opts: QuestionPromptOptions): string {
  const learn = languageName(opts.learnLang)
  const system = languageName(opts.systemLang)
  const words = opts.senseIds.flatMap((sid) => {
    const word = graph.word(sid)
    if (!word) return []
    const translations =
      opts.systemLang === opts.learnLang ? '' : graph.translations(sid, opts.systemLang).map((w) => w.lexeme.form).join(' / ')
    const synonyms = graph.synonyms(sid).map((w) => w.lexeme.form).join(' / ')
    const definition = definitionIn(word, opts.systemLang)
    const parts = [`- senseId: ${sid}`, `  詞：${word.lexeme.form}`]
    if (translations) parts.push(`  ${system}：${translations}`)
    if (definition) parts.push(`  定義：${definition}`)
    if (synonyms) parts.push(`  同義詞：${synonyms}`)
    return [parts.join('\n')]
  })
  const types = opts.types.length ? opts.types : (['mcq'] as QuestionType[])
  const example = {
    format: 'noema',
    version: EXCHANGE_VERSION,
    questions: types.map((t) => exampleFor(t, opts.senseIds[0] ?? 'sense.id')),
  }

  return [
    `你是${learn}的語言測驗出題者。請根據下面的詞語，出 ${opts.count} 題練習題給學${learn}的人。`,
    '',
    '## 題型',
    ...types.map((t) => `- ${t}（${QUESTION_TYPE_LABELS[t]}）`),
    '',
    '## 規則',
    opts.learnLang === opts.systemLang
      ? `1. 全部用${learn}寫，包括 instruction（改寫題的作答說明）、hint（提示）與 explanation（簡短解析）。`
      : `1. 題目句子、選項與答案用${learn}；instruction（改寫題的作答說明）、hint（提示）與 explanation（簡短解析）用${system}。`,
    '2. 每題只考一個詞的一個意思（看定義），題幹要自然、有足夠語境；檢查答案的詞性、詞形、文法與搭配是否符合句子及該詞義，不要勉強套用不自然或不同意思的詞。不要只是字典式解釋。',
    '2-1. mcq、multi_select、fill_in_blank 不要寫 instruction（作答說明由程式依題型統一）。hint 是選填的額外線索，可說明詞性、搭配、語氣或語境；不可直接寫答案、任何可接受寫法或答案的完整拼字，也不要重複題幹。explanation 是作答後才顯示的解析，可以說明答案與用法。',
    '3. mcq：options 給 3–6 個（看題目需要，不必固定 4 個），只有一個正確；answer 必須和其中一個選項一字不差。',
    "3-1. multi_select：options 給 3–6 個，answers 列出所有正確選項（至少一個，可多個，例如某詞的所有同義詞），每個都要和選項一字不差。",
    '4. fill_in_blank：prompt 裡用 {{完整答案}} 標出空格，空格外的題幹不能出現答案或直接洩漏答案。只有確實符合句意、文法、詞性與自然用法的替代寫法才用 | 列出，第一個是標準答案；不要把不同詞性或不自然的形式當成等價答案。不要給 options 與 answer。',
    '4-1. 題幹和 hint 應提供足以推理的語境與意義線索，但不能包含答案的完整拼字；詞組和複合詞尤其要提供清楚語境。不要在題幹或 hint 手寫字首、字尾或底線：程式會根據 {{完整答案}} 自動產生字首字尾線索（例如 swimming → s__ming、down-to-earth → d__n-to-e__h），有多個可接受寫法時分別顯示。答案在 {{ }} 裡仍須完整拼寫。',
    '5. transform：prompt 是原句，instruction 說要怎麼改，answer 是改好的句子，多種寫法用 | 分隔。',
    '6. senseIds 只能填下面列出的 senseId。',
    '7. 題型盡量平均分配，題目不要重複。',
    ...(opts.notes?.trim() ? [`8. ${opts.notes.trim()}`] : []),
    '',
    '## 輸出格式',
    '只輸出一個 JSON（可以放在 ```json 區塊裡），不要輸出其他文字。格式如下（範例內容的「…」要換成真正的題目）：',
    '',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    '',
    '## 詞語',
    ...words,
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
      result.data.senseIds.forEach((sid, si) => {
        if (!opts.knownSenseIds!.has(sid)) issues.push({ path: questionLabel(i, `senseIds[${si}]`), message: `找不到詞義 ${sid}` })
      })
    }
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
  return { format: 'noema', version: EXCHANGE_VERSION, lexemes: [], senses: [], relations: [], symbols: [], stories: [], passages: [], questions }
}
