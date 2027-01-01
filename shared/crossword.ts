/**
 * 填字遊戲：從卡庫挑詞、排版面、算評分。規則見 docs/specs/word-games-spec.md。
 */
import type { Grade } from './fsrs.ts'
import type { GameWord, Random } from './wordGames.ts'

const LETTERS = /^\p{L}{3,}$/u
const normal = (text: string) => text.normalize('NFC').toLocaleLowerCase()

export interface Clue {
  /** 挖空的例句；例句裡找不到一模一樣的寫法時沒有 */
  sentence?: string
  definition: string
}

/** 例句裡的答案換成底線。字尾有變化的（run → ran）找不到，就只用定義；變化形也會露出答案，所以整句不用。 */
export function blankSentence(text: string, answer: string): string | undefined {
  const escaped = answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const blanked = text.normalize('NFC').replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu'), '____')
  return blanked.includes('____') && !normal(blanked).includes(answer) ? blanked : undefined
}

export interface Entry {
  answer: string
  clue: Clue
  source: GameWord
}

/** 可以出題的詞：只有字母、3 個字以上、放得進格子；同樣的拼法只留第一個（一次只考一個意思） */
export function crosswordEntries(words: readonly GameWord[], size: number): Entry[] {
  const seen = new Set<string>()
  return words.flatMap((source) => {
    const answer = normal(source.word.lexeme.form.trim())
    if (!LETTERS.test(answer) || [...answer].length > size || seen.has(answer)) return []
    seen.add(answer)
    const sentence = source.word.sense.examples.map((e) => blankSentence(e.text, answer)).find(Boolean)
    return [{ answer, clue: { ...(sentence ? { sentence } : {}), definition: source.definition }, source }]
  })
}

export interface Placed extends Entry {
  row: number
  col: number
  down: boolean
  /** 題號；同一格開始的橫、直兩題共用 */
  number: number
}

export interface Puzzle {
  rows: number
  cols: number
  /** 依題號排，橫的在前 */
  words: Placed[]
}

export const cellKey = (row: number, col: number) => `${row},${col}`

export function cellsOf(w: Pick<Placed, 'answer' | 'row' | 'col' | 'down'>): string[] {
  return [...w.answer].map((_, i) => cellKey(w.row + (w.down ? i : 0), w.col + (w.down ? 0 : i)))
}

type Spot = { row: number; col: number; down: boolean }

/** 一次排版：依序把詞交叉放上去，放不下的跳過 */
function layout(entries: readonly Entry[], count: number, size: number, random: Random): (Entry & Spot)[] {
  const cells = new Map<string, { letter: string; across: boolean; down: boolean }>()
  const placed: (Entry & Spot)[] = []
  let box = { top: 0, left: 0, bottom: 0, right: 0 }
  const grown = (answer: string, s: Spot) => {
    const len = [...answer].length - 1
    return {
      top: Math.min(box.top, s.row),
      left: Math.min(box.left, s.col),
      bottom: Math.max(box.bottom, s.row + (s.down ? len : 0)),
      right: Math.max(box.right, s.col + (s.down ? 0 : len)),
    }
  }
  const put = (e: Entry, s: Spot) => {
    box = placed.length ? grown(e.answer, s) : { top: s.row, left: s.col, bottom: s.row + (s.down ? [...e.answer].length - 1 : 0), right: s.col + (s.down ? 0 : [...e.answer].length - 1) }
    placed.push({ ...e, ...s })
    const keys = cellsOf({ ...e, ...s })
    ;[...e.answer].forEach((letter, i) => {
      const old = cells.get(keys[i])
      cells.set(keys[i], { letter, across: !!old?.across || !s.down, down: !!old?.down || s.down })
    })
  }
  /** 放在這裡合不合規則；回傳交叉幾次，0 是不行 */
  const crossings = (answer: string, s: Spot): number => {
    const letters = [...answer]
    const at = (i: number, side = 0) => cells.get(s.down ? cellKey(s.row + i, s.col + side) : cellKey(s.row + side, s.col + i))
    if (at(-1) || at(letters.length)) return 0
    const b = grown(answer, s)
    if (b.bottom - b.top >= size || b.right - b.left >= size) return 0
    let n = 0
    for (let i = 0; i < letters.length; i++) {
      const here = at(i)
      if (here) {
        // 只能和另一個方向的詞共用同一個字母
        if (here.letter !== letters[i] || (s.down ? here.down : here.across)) return 0
        n++
      } else if (at(i, -1) || at(i, 1)) return 0 // 緊貼著別的詞會多出不存在的字
    }
    return n
  }

  for (const entry of entries) {
    if (placed.length >= count) break
    if (placed.some((p) => p.answer === entry.answer)) continue
    if (!placed.length) {
      put(entry, { row: 0, col: 0, down: random() < 0.5 })
      continue
    }
    let best: { spot: Spot; score: number } | undefined
    const letters = [...entry.answer]
    for (const [key, cell] of cells) {
      const [row, col] = key.split(',').map(Number)
      letters.forEach((letter, i) => {
        if (letter !== cell.letter) return
        for (const down of [true, false]) {
          const spot = { row: row - (down ? i : 0), col: col - (down ? 0 : i), down }
          const n = crossings(entry.answer, spot)
          if (!n) continue
          const b = grown(entry.answer, spot)
          // 交叉多的先，其次是整張圖比較小
          const score = n * 100 - (b.bottom - b.top + 1) * (b.right - b.left + 1) * 0.5 + random()
          if (!best || score > best.score) best = { spot, score }
        }
      })
    }
    if (best) put(entry, best.spot)
  }
  return placed
}

/**
 * 產生一張填字。entries 依優先順序排好（shared/wordGames.ts 的 byReviewOrder）；試很多種排法，
 * 留下「排進去的詞最多、而且排在前面的詞最多」的那一張。連兩個交叉的詞都湊不出來時回傳 undefined。
 */
export function buildCrossword(entries: readonly Entry[], count: number, size: number, random: Random = Math.random, tries = 60): Puzzle | undefined {
  // 候選只取前面一段：放不進去時才往後補
  const wanted = entries.slice(0, count)
  const spare = entries.slice(count, count * 6)
  let best: { words: (Entry & Spot)[]; score: number } | undefined
  for (let t = 0; t < tries; t++) {
    const jitter = new Map(wanted.map((e) => [e, [...e.answer].length + random() * 4]))
    const order = [...wanted].sort((a, b) => jitter.get(b)! - jitter.get(a)!)
    // 前面的詞第一輪放不下時，等別的詞放好再試一次
    const words = layout([...order, ...order, ...spare], count, size, random)
    if (words.length < 2) continue
    const kept = words.filter((w) => wanted.some((e) => e.answer === w.answer)).length
    const score = words.length * 10 + kept * 11
    if (!best || score > best.score) best = { words, score }
  }
  if (!best) return undefined
  const top = Math.min(...best.words.map((w) => w.row))
  const left = Math.min(...best.words.map((w) => w.col))
  const moved = best.words.map((w) => ({ ...w, row: w.row - top, col: w.col - left }))
  const starts = [...new Set(moved.map((w) => cellKey(w.row, w.col)))].sort((a, b) => {
    const [ar, ac] = a.split(',').map(Number)
    const [br, bc] = b.split(',').map(Number)
    return ar - br || ac - bc
  })
  const words = moved
    .map((w) => ({ ...w, number: starts.indexOf(cellKey(w.row, w.col)) + 1 }))
    .sort((a, b) => Number(a.down) - Number(b.down) || a.number - b.number)
  const cells = words.flatMap(cellsOf).map((k) => k.split(',').map(Number))
  return { rows: Math.max(...cells.map(([r]) => r)) + 1, cols: Math.max(...cells.map(([, c]) => c)) + 1, words }
}

/** 一題的評分：看答案＝忘了；填錯過或用過提示＝困難；自己寫出來＝記得 */
export function crosswordGrade(help: { revealed: boolean; mistake: boolean; hinted: boolean }): Grade {
  return help.revealed ? 1 : help.mistake || help.hinted ? 2 : 3
}
