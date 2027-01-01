import { describe, expect, it } from 'vitest'
import { blankSentence, buildCrossword, cellsOf, crosswordEntries, crosswordGrade, type Entry } from '../shared/crossword.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ContentData, type ReviewState } from '../shared/model.ts'
import { byReviewOrder, drawWords, gameWords, senseStates } from '../shared/wordGames.ts'

/** 固定的亂數，測試每次都一樣 */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

const FORMS = ['garden', 'orange', 'market', 'silver', 'planet', 'bridge', 'window', 'letter', 'coffee', 'travel', 'simple', 'forest', 'ocean', 'music', 'river', 'table', 'stone', 'light', 'paper', 'train']

function content(forms: string[], extra: Partial<ContentData> = {}): ContentData {
  return {
    ...emptyContent(),
    lexemes: forms.map((form) => ({ id: `l.${form}`, lang: 'en', form, tags: [], source: 'manual' })) as unknown as ContentData['lexemes'],
    senses: forms.map((form) => ({
      id: `s.${form}`, lexemeId: `l.${form}`, definition: `about ${form}`, definitionTranslations: { 'zh-Hant': `${form}的意思` },
      examples: [{ text: `The ${form} is here.` }], tags: [], source: 'manual',
    })) as unknown as ContentData['senses'],
    ...extra,
  }
}
const state = (form: string, dueDate: string, archived = false) => ({ itemType: 'sense', itemId: `s.${form}`, dueDate, archived, intervalDays: 1, reps: 1, lastReviewedAt: '2026-12-01T00:00:00.000Z' }) as unknown as ReviewState
const pool = (forms: string[], progress: ReviewState[] = []) => gameWords(new ContentGraph(content(forms)), senseStates(progress), 'en', 'zh-Hant')

describe('遊戲選詞', () => {
  it('抽出的詞不重複，數量不超過卡庫', () => {
    const words = pool(FORMS)
    const drawn = drawWords(words, 8, seeded(1))
    expect(drawn).toHaveLength(8)
    expect(new Set(drawn.map((w) => w.word.lexeme.id)).size).toBe(8)
    expect(drawWords(words, 99, seeded(1))).toHaveLength(FORMS.length)
  })

  it('沒有系統語言定義的卡不出；封存的卡不算複習中', () => {
    const data = content(['river', 'stone'])
    data.senses[0] = { ...data.senses[0], definitionTranslations: undefined }
    const words = gameWords(new ContentGraph(data), senseStates([state('stone', '2026-12-31', true)]), 'en', 'zh-Hant')
    expect(words.map((w) => w.word.lexeme.form)).toEqual(['stone'])
    expect(words[0].state).toBeUndefined()
  })

  it('到期的先（最早的在前），再來是快到期的，最後才是沒在複習的', () => {
    const words = pool(['river', 'stone', 'light', 'paper'], [state('stone', '2026-12-30'), state('paper', '2026-12-20'), state('light', '2027-02-01')])
    expect(byReviewOrder(words, '2027-01-01', seeded(3)).map((w) => w.word.lexeme.form)).toEqual(['paper', 'stone', 'light', 'river'])
  })
})

describe('填字的題目', () => {
  it('例句挖空不分大小寫；只有變化形時不用那一句', () => {
    expect(blankSentence('Rivers flow. The River is long.', 'river')).toBeUndefined()
    expect(blankSentence('River water, the river bank.', 'river')).toBe('____ water, the ____ bank.')
    expect(blankSentence('She ran home.', 'run')).toBeUndefined()
  })

  it('只收字母、3 個字以上、放得下的詞', () => {
    const entries = crosswordEntries(pool(['go', 'ice cream', 'well-known', 'river', 'extraordinary']), 11)
    expect(entries.map((e) => e.answer)).toEqual(['river'])
    expect(entries[0].clue).toEqual({ sentence: 'The ____ is here.', definition: 'river的意思' })
  })
})

describe('填字排版', () => {
  const entries = crosswordEntries(pool(FORMS), 11)

  it('每一張都合法：交叉的字母相同、不超出大小、全部連在一起、沒有多出來的字', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const p = buildCrossword(entries, 8, 11, seeded(seed))!
      expect(p.words.length).toBeGreaterThanOrEqual(6)
      expect(Math.max(p.rows, p.cols)).toBeLessThanOrEqual(11)
      const grid = new Map<string, string>()
      for (const w of p.words)
        cellsOf(w).forEach((k, i) => {
          expect(grid.get(k) ?? w.answer[i]).toBe(w.answer[i])
          grid.set(k, w.answer[i])
        })
      // 從格子讀回每一段兩格以上的字，必須剛好是題目
      const runs: string[] = []
      for (const down of [false, true])
        for (let a = 0; a < (down ? p.cols : p.rows); a++) {
          const line = Array.from({ length: down ? p.rows : p.cols }, (_, b) => grid.get(down ? `${b},${a}` : `${a},${b}`) ?? ' ').join('')
          runs.push(...line.split(/ +/).filter((r) => r.length > 1))
        }
      expect(runs.sort()).toEqual(p.words.map((w) => w.answer).sort())
      // 連通
      const reached = new Set([p.words[0]])
      for (let changed = true; changed; ) {
        changed = false
        const cells = new Set([...reached].flatMap(cellsOf))
        for (const w of p.words) if (!reached.has(w) && cellsOf(w).some((k) => cells.has(k))) changed = !!reached.add(w)
      }
      expect(reached.size).toBe(p.words.length)
    }
  })

  it('題號由上到下、由左到右，同一格開始的兩題同號', () => {
    const p = buildCrossword(entries, 8, 11, seeded(7))!
    const byNumber = new Map<number, string>()
    for (const w of p.words) {
      const start = `${w.row},${w.col}`
      expect(byNumber.get(w.number) ?? start).toBe(start)
      byNumber.set(w.number, start)
    }
    expect([...byNumber.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: byNumber.size }, (_, i) => i + 1))
  })

  it('優先用排在前面（到期）的詞', () => {
    const p = buildCrossword(entries, 6, 11, seeded(5))!
    const first = new Set(entries.slice(0, 6).map((e) => e.answer))
    expect(p.words.filter((w) => first.has(w.answer)).length).toBeGreaterThanOrEqual(4)
  })

  it('湊不出交叉時說做不到', () => {
    const none = ['abc', 'xyz'].map((answer) => ({ answer, clue: { definition: '' } }) as unknown as Entry)
    expect(buildCrossword(none, 8, 11, seeded(1))).toBeUndefined()
    expect(buildCrossword([], 8, 11, seeded(1))).toBeUndefined()
  })
})

it('填字評分：自己寫出來＝記得，填錯過或用提示＝困難，看答案＝忘了', () => {
  expect(crosswordGrade({ revealed: false, mistake: false, hinted: false })).toBe(3)
  expect(crosswordGrade({ revealed: false, mistake: true, hinted: false })).toBe(2)
  expect(crosswordGrade({ revealed: false, mistake: false, hinted: true })).toBe(2)
  expect(crosswordGrade({ revealed: true, mistake: true, hinted: true })).toBe(1)
})
