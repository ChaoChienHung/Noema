/**
 * 題目的說明文字（作答說明、提示、解析）是系統語言，以語言代碼為鍵存，和卡片的定義一樣。
 * 沒有目前系統語言版本的題目是已鎖定：不出題，題庫裡標「缺資料」，補上才會出現。
 * 舊格式是字串：語言看題目的 systemLang，沒填就是不限（任何系統語言都顯示）。
 */
import type { Question, QuestionText } from './model.ts'
import { defineMessages } from './i18n.ts'

export const QUESTION_TEXT_FIELDS = ['instruction', 'hint', 'explanation'] as const
export type QuestionTextField = (typeof QUESTION_TEXT_FIELDS)[number]

export const QUESTION_TEXT_LABELS = defineMessages<Record<QuestionTextField, string>>({
  'zh-Hant': { instruction: '作答說明', hint: '提示', explanation: '解析' },
  en: { instruction: 'instructions', hint: 'hint', explanation: 'explanation' },
})

type TextHolder = Partial<Pick<Question, QuestionTextField | 'systemLang'>>

/** 某個說明欄位在這個系統語言的文字；沒給系統語言時，舊格式的字串照樣回傳 */
export function questionTextIn(q: TextHolder, field: QuestionTextField, systemLang?: string): string | undefined {
  const value: QuestionText | undefined = q[field]
  if (value === undefined) return undefined
  if (typeof value === 'string') return !systemLang || !q.systemLang || q.systemLang === systemLang ? value : undefined
  return systemLang ? value[systemLang] : undefined
}

/** 有寫、但沒有這個系統語言版本的說明欄位（有任何一個，這題就是已鎖定） */
export function questionMissing(q: TextHolder, systemLang: string): QuestionTextField[] {
  return QUESTION_TEXT_FIELDS.filter((f) => q[f] !== undefined && questionTextIn(q, f, systemLang) === undefined)
}

/** 這題在這個系統語言下能不能出題（沒有缺說明文字） */
export function questionSupportsSystemLang(q: TextHolder, systemLang: string): boolean {
  return questionMissing(q, systemLang).length === 0
}

/**
 * 把舊格式的字串搬成以語言為鍵：語言用題目的 systemLang，沒有就用 fallback（通常是目前的系統語言）。
 * 搬完拿掉 systemLang。已經是以語言為鍵的不動；什麼都沒變時回傳原物件。
 */
export function localizeQuestion<T extends TextHolder>(q: T, fallback: string): T {
  const lang = q.systemLang ?? fallback
  if (!QUESTION_TEXT_FIELDS.some((f) => typeof q[f] === 'string') && q.systemLang === undefined) return q
  const next: T = { ...q }
  for (const f of QUESTION_TEXT_FIELDS) {
    const value = q[f]
    if (typeof value === 'string') next[f] = { [lang]: value } as T[typeof f]
  }
  delete next.systemLang
  return next
}

/** 設定（或清掉，text 是空的時候）一個說明欄位在某個語言的文字；其他語言的版本保留 */
export function withQuestionText<T extends TextHolder>(q: T, field: QuestionTextField, lang: string, text: string): T {
  const base = localizeQuestion(q, lang)
  const current = (base[field] ?? {}) as Record<string, string>
  const merged = { ...current }
  if (text.trim()) merged[lang] = text.trim()
  else delete merged[lang]
  const next: T = { ...base }
  if (Object.keys(merged).length) next[field] = merged as T[typeof field]
  else delete next[field]
  return next
}
