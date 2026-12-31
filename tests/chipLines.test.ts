import { describe, expect, it } from 'vitest'
import { chipsInLines } from '../src/chipLines.ts'

describe('chipsInLines', () => {
  it('shows everything when two lines are enough', () => {
    expect(chipsInLines([], 300, 8)).toBe(0)
    expect(chipsInLines([100, 100], 300, 8)).toBe(2)
    expect(chipsInLines([140, 140, 140, 140], 300, 8)).toBe(4)
  })

  it('leaves room for the +N button on the second line', () => {
    // 第二行放了兩個就沒有空位，所以只留一個，後面接按鈕
    expect(chipsInLines([140, 140, 140, 140, 50], 300, 8, 64)).toBe(3)
    // 第二行本來就有空位：兩個都留
    expect(chipsInLines([140, 140, 100, 100, 200], 300, 8, 64)).toBe(4)
  })

  it('always keeps at least one chip', () => {
    expect(chipsInLines([400, 400, 400], 300, 8, 64)).toBe(1)
  })
})
