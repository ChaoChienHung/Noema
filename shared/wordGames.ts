/**
 * 用卡庫玩的遊戲共用的選詞：你演我猜、和人練、填字遊戲。全部在本機算，不需要 AI、也不需要連線。
 * 只用看得到定義的卡（已註冊、沒鎖住）；封存的卡不在「複習中」裡。
 */
import { definitionIn, type ContentGraph, type WordSense } from './graph.ts'
import type { ReviewState } from './model.ts'
import { isDue } from './srs.ts'

export type Random = () => number

export function shuffled<T>(items: readonly T[], random: Random = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export interface GameWord {
  word: WordSense
  /** 系統語言的定義 */
  definition: string
  /** 正在複習的卡才有；封存的沒有 */
  state?: ReviewState
}

/** 一個語言裡可以拿來玩的卡 */
export function gameWords(graph: ContentGraph, states: ReadonlyMap<string, ReviewState>, lang: string, systemLang: string): GameWord[] {
  return graph.words(lang).flatMap((word) => {
    const definition = definitionIn(word, systemLang)
    if (!definition || graph.isUnregistered(word.lexeme.id)) return []
    const state = states.get(word.sense.id)
    return [{ word, definition, ...(state && !state.archived ? { state } : {}) }]
  })
}

/** 每張卡的進度，用意思的 ID 找 */
export function senseStates(progress: readonly ReviewState[]): Map<string, ReviewState> {
  return new Map(progress.filter((s) => s.itemType === 'sense').map((s) => [s.itemId, s]))
}

/** 隨機抽幾張；同一個詞只出一個意思，不會連續看到同樣的字 */
export function drawWords(words: readonly GameWord[], count: number, random: Random = Math.random): GameWord[] {
  const seen = new Set<string>()
  const out: GameWord[] = []
  for (const w of shuffled(words, random)) {
    if (out.length >= count) break
    if (seen.has(w.word.lexeme.id)) continue
    seen.add(w.word.lexeme.id)
    out.push(w)
  }
  return out
}

/** 複習優先的順序：已到期（最早到期的先）→ 複習中（快到期的先）→ 其他卡（隨機） */
export function byReviewOrder(words: readonly GameWord[], today: string, random: Random = Math.random): GameWord[] {
  const rank = (w: GameWord) => (!w.state ? 2 : isDue(w.state, today) ? 0 : 1)
  return shuffled(words, random).sort((a, b) => rank(a) - rank(b) || (a.state?.dueDate ?? '').localeCompare(b.state?.dueDate ?? ''))
}
