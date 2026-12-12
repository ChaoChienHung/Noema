import { describe, expect, it } from 'vitest'
import { addDays, isDue, review } from '../shared/srs.ts'

const item = { itemType: 'concept' as const, itemId: 'c1', lang: 'id' }
const day = (d: string) => new Date(`${d}T09:00:00`)

describe('SM-2', () => {
  it('記得時間隔依 1 → 6 → interval × ease 成長', () => {
    const s1 = review(undefined, item, 4, day('2026-12-11'))
    expect(s1).toMatchObject({ repetitions: 1, intervalDays: 1, dueDate: '2026-12-12', easeFactor: 2.5 })
    const s2 = review(s1, item, 4, day('2026-12-12'))
    expect(s2).toMatchObject({ repetitions: 2, intervalDays: 6, dueDate: '2026-12-18' })
    const s3 = review(s2, item, 5, day('2026-12-18'))
    expect(s3.intervalDays).toBe(15)
    expect(s3.easeFactor).toBe(2.6)
  })

  it('忘記時重設，ease 下降但不低於 1.3', () => {
    let s = review(undefined, item, 5, day('2026-12-11'))
    s = review(s, item, 5, day('2026-12-12'))
    s = review(s, item, 1, day('2026-12-18'))
    expect(s).toMatchObject({ repetitions: 0, intervalDays: 1, dueDate: '2026-12-19' })
    for (let i = 0; i < 20; i++) s = review(s, item, 0, day('2026-12-19'))
    expect(s.easeFactor).toBe(1.3)
  })

  it('跨月加天數與到期判斷', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(isDue(undefined, '2026-12-11')).toBe(true)
    const s = review(undefined, item, 4, day('2026-12-11'))
    expect(isDue(s, '2026-12-11')).toBe(false)
    expect(isDue(s, '2026-12-12')).toBe(true)
  })
})
