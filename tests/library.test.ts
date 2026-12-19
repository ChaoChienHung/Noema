import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paginate, togglePick, wordPick } from '../src/library.ts'

const word = (n: number) => ({ cards: Array.from({ length: n }, () => ({})) })

describe('卡庫分頁', () => {
  it('一頁固定 20 張卡，多義詞也只算一張', () => {
    expect(paginate(Array.from({ length: 45 }, () => word(1))).map((p) => p.length)).toEqual([20, 20, 5])
    expect(paginate([...Array.from({ length: 19 }, () => word(1)), word(5), word(1)]).map((p) => p.length)).toEqual([20, 1])
    expect(paginate([])).toEqual([])
  })
})

describe('卡庫勾選：一詞多義可以只勾一個意思', () => {
  const ids = ['s.1', 's.2', 's.3']

  it('只勾一個意思時，詞的勾選框是半勾，選取裡只有那個意思', () => {
    const picked = togglePick(new Set(), ['s.2'], true)
    expect([...picked]).toEqual(['s.2'])
    expect(wordPick(ids, picked)).toBe('some')
  })

  it('勾詞＝勾它列出的所有意思；再勾一次全部取消，不動別的詞', () => {
    const all = togglePick(new Set(['other']), ids, true)
    expect(wordPick(ids, all)).toBe('all')
    const none = togglePick(all, ids, false)
    expect(wordPick(ids, none)).toBe('none')
    expect([...none]).toEqual(['other'])
  })

  it('取消一個意思只拿掉它，不改傳進來的選取', () => {
    const before = new Set(ids)
    const after = togglePick(before, ['s.1'], false)
    expect([...after]).toEqual(['s.2', 's.3'])
    expect(before.size).toBe(3)
    expect(wordPick(ids, after)).toBe('some')
  })


  it('卡片格不藏意思的勾選框（以前 display: none，只能在列表模式單選一個意思）', () => {
    const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8')
    const rules = [...css.matchAll(/([^{}]*\.library-list\.grid[^{}]*)\{([^}]*)\}/g)]
    const hidden = rules.filter(([, sel, body]) => /sense/.test(sel) && /input\s*$/.test(sel.trim()) && /display:\s*none|visibility:\s*hidden/.test(body))
    expect(hidden.map(([, sel]) => sel.trim())).toEqual([])
  })
})
