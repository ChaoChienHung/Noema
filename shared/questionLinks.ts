/**
 * 題目的連結（links）：這一題在考什麼，可以是意思（sense）、文章（passage）或文法點（grammar）。
 * 規則見 docs/specs/question-link-spec.md；欄位定義與舊 `senseIds` 的轉換在 shared/model.ts。
 */
import type { Question, QuestionLink, ReviewState } from './model.ts'

type Linked = Pick<Question, 'links'>

/** 題目連到的意思 */
export const senseIdsOf = (q: Linked): string[] => q.links.flatMap((l) => (l.type === 'sense' ? [l.id] : []))

/** 意思 ID → 連結（去重） */
export const senseLinks = (ids: readonly string[]): QuestionLink[] => [...new Set(ids)].map((id) => ({ type: 'sense', id }))

/** 換掉題目連到的意思，其他種連結不動 */
export const withSenseIds = <T extends Linked>(q: T, ids: readonly string[]): T => ({
  ...q,
  links: [...senseLinks(ids), ...q.links.filter((l) => l.type !== 'sense')],
})

/** 題目連到的文法點 */
export const grammarIdsOf = (q: Linked): string[] => q.links.flatMap((l) => (l.type === 'grammar' ? [l.id] : []))

/** 換掉題目連到的文法點，其他種連結不動 */
export const withGrammarIds = <T extends Linked>(q: T, ids: readonly string[]): T => ({
  ...q,
  links: [...q.links.filter((l) => l.type !== 'grammar'), ...[...new Set(ids)].map((id): QuestionLink => ({ type: 'grammar', id }))],
})

/** 題目在考的文章 */
export const passageIdsOf = (q: Linked): string[] => q.links.flatMap((l) => (l.type === 'passage' ? [l.id] : []))

/** 換掉題目連到的文章，其他種連結不動 */
export const withPassageIds = <T extends Linked>(q: T, ids: readonly string[]): T => ({
  ...q,
  links: [...q.links.filter((l) => l.type !== 'passage'), ...[...new Set(ids)].map((id): QuestionLink => ({ type: 'passage', id }))],
})

/** 題庫列出的文章：作答時顯示的那篇（passageId），加上考的文章 */
export const shownPassageIds = (q: Pick<Question, 'links' | 'passageId'>): string[] => [...new Set([...(q.passageId ? [q.passageId] : []), ...passageIdsOf(q)])]

/** 作答會更新熟練度的對象：意思與文法點。文章沒有熟練度。 */
export const reviewTargets = (q: Linked): (Pick<ReviewState, 'itemId'> & { itemType: 'sense' | 'grammar' })[] =>
  q.links.flatMap((l) => (l.type === 'passage' ? [] : [{ itemType: l.type, itemId: l.id }]))
