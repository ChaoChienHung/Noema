/**
 * 出題時「想用到的詞」的選項：複習中的卡排前面；還沒到下次複習日的（答對不會更新）往後排，再依熟練度（閱讀）由低到高，
 * 同級時記憶穩定度低的先；沒有進度與封存的卡排在後面（作者 2026-12-19）。
 */
import type { ContentGraph } from '../shared/graph.ts'
import type { ReviewState } from '../shared/model.ts'
import { isWaiting, masteryOf, toDateString } from '../shared/srs.ts'
import { progressMap, senseKey, statusOf, type CardStatus } from './cardStatus.ts'
import { senseGloss } from './senseLabel.ts'
import type { Settings } from './settings.ts'

export interface WordTarget {
  senseId: string
  form: string
  gloss: string
  status: CardStatus
  reading: number
  /** 還沒到下次複習日：答對不會更新 */
  waiting: boolean
}

const STATUS_ORDER: Readonly<Record<CardStatus, number>> = { reviewing: 0, new: 1, archived: 2 }

export function weakWordTargets(graph: ContentGraph, progress: readonly ReviewState[], lang: string, settings: Settings, today = toDateString(new Date())): WordTarget[] {
  const states = progressMap([...progress])
  const rows = graph
    .words(lang)
    .filter((w) => !graph.isUnregistered(w.lexeme.id))
    .map((w) => {
      const state = states.get(senseKey(w.sense.id))
      return {
        row: { senseId: w.sense.id, form: w.lexeme.form, gloss: senseGloss(graph, w, settings), status: statusOf(state), reading: masteryOf(state), waiting: isWaiting(state, today) },
        stability: state?.stability ?? 0,
      }
    })
  rows.sort(
    (a, b) =>
      STATUS_ORDER[a.row.status] - STATUS_ORDER[b.row.status] ||
      Number(a.row.waiting) - Number(b.row.waiting) ||
      a.row.reading - b.row.reading ||
      a.stability - b.stability ||
      a.row.form.localeCompare(b.row.form),
  )
  return rows.map((r) => r.row)
}

/** 放進 Prompt 的寫法：詞（釋義），讓 LLM 知道是哪個意思 */
export const targetText = (t: WordTarget) => (t.gloss ? `${t.form}（${t.gloss}）` : t.form)
