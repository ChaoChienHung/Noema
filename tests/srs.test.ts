import { describe, expect, it } from 'vitest'
import { addDays, isDue, review } from '../shared/srs.ts'

const item = { itemType: 'sense' as const, itemId: 'c1' }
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

describe('已熟練', async () => {
  const { setMastered, shouldAskMastered, isDue, GRADUATION_DAYS } = await import('../shared/srs.ts')
  const item = { itemType: 'sense' as const, itemId: 'c' }
  const old = {
    ...item,
    easeFactor: 2.6,
    intervalDays: 400,
    repetitions: 7,
    dueDate: '2026-01-01',
    lastReviewedAt: '2025-01-01T00:00:00.000Z',
  }

  it('間隔超過一年、還沒標成已熟練時才問', () => {
    expect(shouldAskMastered({ ...old, intervalDays: GRADUATION_DAYS })).toBe(true)
    expect(shouldAskMastered({ ...old, intervalDays: GRADUATION_DAYS - 1 })).toBe(false)
    expect(shouldAskMastered({ ...old, mastered: true })).toBe(false)
  })

  it('已熟練的不再到期；複習後仍保持已熟練', () => {
    const m = setMastered(old, item, true)
    expect(isDue(m, '2030-01-01')).toBe(false)
    expect(review(m, item, 4).mastered).toBe(true)
  })

  it('取消已熟練：接續保留排程，重新計算從頭開始', () => {
    const m = setMastered(old, item, true)
    const kept = setMastered(m, item, false)
    expect(kept).toEqual(old)
    const now = new Date(2026, 11, 12)
    const restarted = setMastered(m, item, false, true, now)
    expect(restarted).toMatchObject({ repetitions: 0, intervalDays: 0, easeFactor: 2.5, dueDate: '2026-12-12' })
    expect(restarted.mastered).toBeUndefined()
  })

  it('沒複習過的也能直接標成已熟練', () => {
    expect(setMastered(undefined, item, true)).toMatchObject({ repetitions: 0, mastered: true })
  })
})

describe('下次複習的基準日', () => {
  const item = { itemType: 'sense' as const, itemId: 's1' }
  const now = new Date(2026, 11, 16, 12)
  const prev = { ...item, easeFactor: 2.5, intervalDays: 6, repetitions: 2, dueDate: '2026-12-01', lastReviewedAt: '2026-11-25T00:00:00.000Z' }

  it('原訂排程日：逾期時從原訂日往後算', () => {
    // 間隔 round(6 × 2.5) = 15：12/01 + 15 = 12/16 不晚於今天 → 明天
    expect(review(prev, item, 4, now, 'scheduled').dueDate).toBe('2026-12-17')
    const longer = { ...prev, intervalDays: 10 } // 25 天 → 12/26
    expect(review(longer, item, 4, now, 'scheduled').dueDate).toBe('2026-12-26')
  })

  it('實際複習日：從今天往後算', () => {
    expect(review(prev, item, 4, now, 'actual').dueDate).toBe('2026-12-31')
  })

  it('第一次複習、提前複習都用今天', () => {
    expect(review(undefined, item, 4, now, 'scheduled').dueDate).toBe('2026-12-17')
    expect(review({ ...prev, dueDate: '2026-12-20' }, item, 4, now, 'scheduled').dueDate).toBe('2026-12-31')
  })
})
