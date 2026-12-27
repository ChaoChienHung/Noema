/**
 * 編輯詞條（卡片標題旁的鉛筆）的「AI 填寫」：檢查拼寫、填詞根／詞源。詞條的內容整個詞共用，不碰任何一個意思。
 * 三種用法共用這裡的 Prompt 與解析：Prompt Bridge、LLM API 與本機 LLM（/api/ai/fill-word）。
 * 只填進表單，由使用者檢查、按儲存後走 /api/import。單一意思的 AI 填寫在 shared/senseFillBridge.ts。
 */
import { z } from 'zod'
import type { ValidationIssue } from './exchange.ts'
import { definitionIn, type ContentGraph } from './graph.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'
import { languageName } from './languages.ts'
import { extractJson } from './questionBridge.ts'

const optionalText = z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().trim().min(1).optional())

export const wordFillSchema = z.object({
  /** 字典裡的標準拼寫；和原本一樣就照抄 */
  form: optionalText,
  etymology: optionalText,
})
export type WordFill = z.infer<typeof wordFillSchema>

export const wordFillRequestSchema = z.object({
  lexemeId: z.string().min(1),
  systemLang: z.string().min(1),
  current: z.object({ form: z.string().max(300).optional(), etymology: z.string().max(1000).optional() }).optional(),
  notes: z.string().max(1000).optional(),
})
export type WordFillRequest = z.infer<typeof wordFillRequestSchema>

const P = defineMessages({
  'zh-Hant': {
    intro: (card: string, system: string) => `你是${card}老師。請替下面這個${card}詞檢查拼寫並填詞根／詞源，給母語是${system}的學習者。`,
    wordHead: '## 詞',
    word: '- 詞：',
    meanings: '- 意思：',
    current: '- 目前的詞根／詞源：',
    list: '；',
    rulesHead: '## 規則',
    rules: (system: string) => [
      '1. form 是這個詞在字典裡的標準拼寫；目前的寫法已經正確就一字不差照抄，不要換成別的詞、同義詞或別的詞形。',
      `2. etymology 用${system}寫 1–2 句：詞根、詞綴拆解、漢字詞源或片語的由來。沒有明確、可靠的來源就填空字串，不要猜。`,
      '3. 只回傳一個 JSON（可以放在 ```json 區塊裡），不要其他文字。',
    ],
    notesHead: '## 其他要求',
    formatHead: '## 回傳格式',
  },
  en: {
    intro: (card: string, system: string) => `You teach ${card}. Check the spelling of the ${card} word below and fill in its root / etymology for a learner whose native language is ${system}.`,
    wordHead: '## Word',
    word: '- Word: ',
    meanings: '- Meanings: ',
    current: '- Current root / etymology: ',
    list: '; ',
    rulesHead: '## Rules',
    rules: (system: string) => [
      '1. form is the standard dictionary spelling of this word. If the current spelling is already right, copy it exactly; never switch to another word, synonym or inflected form.',
      `2. etymology is 1–2 sentences in ${system}: root/affix breakdown, character origin, or where the phrase comes from. Use an empty string when there is no clear, reliable origin; don't guess.`,
      '3. Reply with a single JSON object only (a ```json block is fine), nothing else.',
    ],
    notesHead: '## Other requests',
    formatHead: '## Reply format',
  },
})

export function buildWordFillPrompt(graph: ContentGraph, req: WordFillRequest, uiLang: UiLang = 'zh-Hant'): string | undefined {
  const lexeme = graph.lexeme(req.lexemeId)
  if (!lexeme) return undefined
  const t = messagesFor(P, uiLang)
  const system = languageName(req.systemLang)
  const form = req.current?.form?.trim() || lexeme.form
  const etymology = req.current?.etymology?.trim()
  const meanings = graph.sensesOf(lexeme.id).flatMap((sense) => definitionIn({ lexeme, sense }, req.systemLang) ?? sense.definition ?? [])
  return [
    t.intro(languageName(lexeme.lang), system),
    '',
    t.wordHead,
    `${t.word}${form}`,
    ...(meanings.length ? [`${t.meanings}${meanings.join(t.list)}`] : []),
    ...(etymology ? [`${t.current}${etymology}`] : []),
    '',
    t.rulesHead,
    ...t.rules(system),
    ...(req.notes?.trim() ? ['', t.notesHead, req.notes.trim()] : []),
    '',
    t.formatHead,
    '```json',
    JSON.stringify({ form, etymology: '…' }, null, 2),
    '```',
  ].join('\n')
}

export function parseWordFillReply(input: string): { ok: true; fill: WordFill } | { ok: false; issues: ValidationIssue[] } {
  if (!input.trim()) return { ok: false, issues: [{ path: '(回答)', message: '是空的' }] }
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(input))
  } catch (err) {
    return { ok: false, issues: [{ path: '(回答)', message: `不是合法的 JSON：${(err as Error).message}` }] }
  }
  const result = wordFillSchema.safeParse(Array.isArray(raw) ? raw[0] : raw)
  if (!result.success) return { ok: false, issues: result.error.issues.map((i) => ({ path: i.path.map(String).join('.') || '(回答)', message: i.message })) }
  if (!result.data.form && !result.data.etymology) return { ok: false, issues: [{ path: '(回答)', message: '沒有拼寫或詞源' }] }
  return { ok: true, fill: result.data }
}
