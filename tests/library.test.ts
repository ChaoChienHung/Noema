import { describe, expect, it } from 'vitest'
import { paginate } from '../src/library.ts'

const word = (n: number) => ({ cards: Array.from({ length: n }, () => ({})) })
const sizes = (pages: { cards: unknown[] }[][]) => pages.map((p) => p.reduce((s, r) => s + r.cards.length, 0))

describe('卡庫分頁', () => {
  it('一頁 15–20 個意思，一個詞不拆開', () => {
    expect(sizes(paginate(Array.from({ length: 45 }, () => word(1))))).toEqual([20, 20, 5])
    // 已經 16 個、下一個詞有 5 個意思 → 換頁
    expect(sizes(paginate([...Array.from({ length: 16 }, () => word(1)), word(5), word(1)]))).toEqual([16, 6])
    // 還不到 15 個時，多義詞照樣放進來（可以超過 20）
    expect(sizes(paginate([...Array.from({ length: 14 }, () => word(1)), word(8)]))).toEqual([22])
    expect(paginate([])).toEqual([])
  })
})
