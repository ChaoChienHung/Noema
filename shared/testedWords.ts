/**
 * 題目的重點單字（testedWords）：這一題的答案在考的字，寫原形。AI 只標字、不標意思；
 * 卡庫裡這個字剛好只有一個意思時才連過去（links），連到意思的題目才會更新熟練度。
 */
import type { ContentGraph } from './graph.ts'
import type { Question } from './model.ts'
import { senseIdsOf, withSenseIds } from './questionLinks.ts'

/** 表單的一行文字 → 重點單字（逗號、頓號或換行分隔） */
export const splitTestedWords = (text: string): string[] => [...new Set(text.split(/[,，、\n]/).map((w) => w.trim()).filter(Boolean))]

const formKey = (form: string) => form.trim().toLowerCase()

/** 題目在考的字：標了的重點單字，加上連到的意思的詞；同一個字只算一次 */
export function testedForms(graph: ContentGraph, q: Pick<Question, 'testedWords' | 'links'>): string[] {
  const forms = new Map<string, string>()
  for (const form of [...senseIdsOf(q).flatMap((id) => graph.word(id)?.lexeme.form ?? []), ...(q.testedWords ?? [])]) {
    if (!forms.has(formKey(form))) forms.set(formKey(form), form.trim())
  }
  return [...forms.values()]
}

/** 把重點單字連到意思：同語言、同拼法、卡庫裡剛好一個意思才連；好幾個意思或不在卡庫就不猜 */
export function linkTestedWords(graph: ContentGraph, q: Question): Question {
  const linked = new Set(senseIdsOf(q).flatMap((id) => (graph.word(id) ? [formKey(graph.word(id)!.lexeme.form)] : [])))
  const found = (q.testedWords ?? []).flatMap((form) => {
    if (linked.has(formKey(form))) return []
    const senses = graph.registeredForms(q.lang, form).flatMap((l) => graph.sensesOf(l.id))
    return senses.length === 1 ? [senses[0].id] : []
  })
  return found.length ? withSenseIds(q, [...senseIdsOf(q), ...found]) : q
}

/**
 * 字第一次加入卡庫時，把考它的既有題目連過去（規則同 linkTestedWords）。
 * 只看這次才加入的字：原本就在卡庫的字，沒連的題目可能是使用者自己拿掉的，不動。
 */
export function linkNewlyAdded(before: ContentGraph, after: ContentGraph, questions: Question[]): Question[] {
  return questions.map((q) => {
    const added = q.testedWords?.filter((form) => !before.registeredForms(q.lang, form).length)
    if (!added?.length) return q
    const linked = linkTestedWords(after, { ...q, testedWords: added })
    return linked.links.length === q.links.length ? q : { ...q, links: linked.links }
  })
}
