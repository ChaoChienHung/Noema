import { describe, expect, it } from 'vitest'
import { follow, jumpTo, startTrail } from '../src/bookmarks.ts'

const a = { lexemeId: 'a', senseId: 'a1' }
const b = { lexemeId: 'b', senseId: 'b1' }
const c = { lexemeId: 'c', senseId: 'c1' }

describe('書籤棧', () => {
  it('從清單選卡＝從頭開始', () => {
    expect(startTrail(a)).toEqual([a])
  })

  it('點連結往下一層，目前這張留成書籤', () => {
    expect(follow(follow(startTrail(a), b), c)).toEqual([a, b, c])
  })

  it('點到書籤裡已經有的卡＝回到那一層，後面收掉，不會重複', () => {
    const trail = follow(follow(startTrail(a), b), c)
    expect(follow(trail, a)).toEqual([a])
    expect(follow(trail, b)).toEqual([a, b])
    expect(follow(trail, c)).toEqual([a, b, c])
  })

  it('從清單打開的詞（沒有意思）：點到它的某個意思也算回到那一層', () => {
    const trail = follow(startTrail({ lexemeId: 'a' }), b)
    expect(follow(trail, { lexemeId: 'a', senseId: 'a2' })).toEqual([{ lexemeId: 'a', senseId: 'a2' }])
  })

  it('同一個詞的另一個意思是另一張卡', () => {
    const trail = follow(startTrail(a), b)
    expect(follow(trail, { lexemeId: 'a', senseId: 'a2' })).toEqual([a, b, { lexemeId: 'a', senseId: 'a2' }])
  })

  it('點書籤跳回那張，後面收掉', () => {
    const trail = follow(follow(startTrail(a), b), c)
    expect(jumpTo(trail, 0)).toEqual([a])
    expect(jumpTo(trail, 1)).toEqual([a, b])
    expect(jumpTo(trail, 5)).toBe(trail)
  })
})
