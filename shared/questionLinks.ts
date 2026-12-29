/**
 * 題目的連結（links）：這一題在考什麼，可以是意思（sense）或文章（passage）。
 * 規則見 docs/specs/question-link-spec.md；欄位定義與舊 `senseIds` 的轉換在 shared/model.ts。
 */
import type { Question, QuestionLink } from './model.ts'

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
