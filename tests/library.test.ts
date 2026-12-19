import { describe, expect, it } from 'vitest'
import { paginate } from '../src/library.ts'

const word = (n: number) => ({ cards: Array.from({ length: n }, () => ({})) })

describe('卡庫分頁', () => {
  it('一頁固定 20 張卡，多義詞也只算一張', () => {
    expect(paginate(Array.from({ length: 45 }, () => word(1))).map((p) => p.length)).toEqual([20, 20, 5])
    expect(paginate([...Array.from({ length: 19 }, () => word(1)), word(5), word(1)]).map((p) => p.length)).toEqual([20, 1])
    expect(paginate([])).toEqual([])
  })
})
