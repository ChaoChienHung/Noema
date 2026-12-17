import { describe, expect, it } from 'vitest'
import { reviewLogEntrySchema, reviewStateSchema, type ReviewState } from '../shared/model.ts'
import { addDays, isDue, MASTERY_DEFAULT_STABILITY, masteryOf, review, setArchived, setMasteryLevel, startState } from '../shared/srs.ts'

const item = { itemType: 'sense' as const, itemId: 'c1' }
const day = (d: string) => new Date(`${d}T09:00:00`)

describe('FSRS 排程', () => {
  it('一直按記得：3 → 11 → 35 天，熟練度跟著上升', () => {
    const s1 = review(startState(item, day('2026-12-11')), item, 3, day('2026-12-11'))
    expect(s1).toMatchObject({ reps: 1, intervalDays: 3, dueDate: '2026-12-14' })
    const s2 = review(s1, item, 3, day('2026-12-14'))
    expect(s2).toMatchObject({ reps: 2, intervalDays: 11, dueDate: '2026-12-25' })
    const s3 = review(s2, item, 3, day('2026-12-25'))
    expect(s3.intervalDays).toBe(35)
    expect([masteryOf(s1), masteryOf(s2), masteryOf(s3)]).toEqual([2, 3, 4])
  })

  it('忘了：穩定度掉回來、明天再出', () => {
    let s = review(undefined, item, 3, day('2026-12-11'))
    s = review(s, item, 3, day('2026-12-14'))
    const before = s.stability!
    s = review(s, item, 1, day('2026-12-25'))
    expect(s.stability!).toBeLessThan(before)
    expect(s.intervalDays).toBeGreaterThanOrEqual(1)
    expect(s.dueDate > '2026-12-25').toBe(true)
  })

  it('最長間隔 180 天：已熟練照樣排程，不會畢業', () => {
    let s = review(undefined, item, 4, day('2026-01-01'))
    let date = '2026-01-01'
    for (let i = 0; i < 5; i++) {
      date = addDays(date, s.intervalDays)
      s = review(s, item, 4, day(date))
    }
    expect(s.intervalDays).toBe(180)
    expect(masteryOf(s)).toBe(6)
    expect(isDue(s, addDays(date, 180))).toBe(true)
  })

  it('跨月加天數與到期判斷', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(isDue(undefined, '2026-12-11')).toBe(true)
    const s = review(undefined, item, 3, day('2026-12-11'))
    expect(isDue(s, '2026-12-13')).toBe(false)
    expect(isDue(s, '2026-12-14')).toBe(true)
  })
})

describe('封存', () => {
  const old: ReviewState = { ...item, stability: 20, difficulty: 5, intervalDays: 20, reps: 4, dueDate: '2026-01-01', lastReviewedAt: '2025-12-12T00:00:00.000Z' }

  it('封存的不到期；取消封存接著原本的進度', () => {
    const archived = setArchived(old, item, true)
    expect(isDue(archived, '2030-01-01')).toBe(false)
    expect(setArchived(archived, item, false)).toEqual(old)
  })

  it('沒有進度的也能封存；取消封存從今天開始', () => {
    const now = new Date(2026, 11, 12)
    expect(setArchived(undefined, { itemType: 'question', itemId: 'q' }, true, now)).toMatchObject({ archived: true, reps: 0 })
    expect(setArchived(undefined, item, false, now)).toEqual({ ...item, intervalDays: 0, reps: 0, dueDate: '2026-12-12' })
  })

  it('手動設定熟練度 0–6：各階設定對應穩定度與到期日，並解除封存', () => {
    const now = day('2026-12-17')
    const archived: ReviewState = { ...item, stability: 5, difficulty: 6.5, intervalDays: 5, reps: 2, dueDate: '2026-12-20', archived: true }
    MASTERY_DEFAULT_STABILITY.forEach((days, i) => {
      const lv = i + 1
      const next = setMasteryLevel(archived, item, lv, now)
      expect(masteryOf(next)).toBe(lv)
      expect(next.stability).toBe(days)
      expect(next.intervalDays).toBe(days)
      expect(next.dueDate).toBe(addDays('2026-12-17', days))
      expect(next.difficulty).toBe(6.5)
      expect(next.archived).toBeUndefined()
    })
    const reset = setMasteryLevel(archived, item, 0, now)
    expect(masteryOf(reset)).toBe(0)
    expect(reset).toEqual(startState(item, now))
  })
})

describe('舊的 SM-2 進度', () => {
  it('讀進來時換算成 FSRS；鎖回去變封存、已熟練只剩熟練度', () => {
    const legacy = {
      ...item,
      easeFactor: 2.5,
      intervalDays: 400,
      repetitions: 7,
      dueDate: '2027-01-20',
      lastReviewedAt: '2025-12-16T08:00:00.000Z',
      mastered: true,
      locked: true,
    }
    const parsed = reviewStateSchema.parse(legacy)
    expect(parsed).toEqual({
      ...item,
      stability: 400,
      difficulty: 5,
      intervalDays: 180,
      reps: 7,
      dueDate: '2026-06-14',
      lastReviewedAt: '2025-12-16T08:00:00.000Z',
      archived: true,
    })
    expect(masteryOf(parsed)).toBe(6)
  })

  it('加入複習但還沒評分的舊進度：沒有記憶狀態', () => {
    const parsed = reviewStateSchema.parse({ ...item, easeFactor: 2.5, intervalDays: 0, repetitions: 0, dueDate: '2026-12-11' })
    expect(parsed).toEqual({ ...item, intervalDays: 0, reps: 0, dueDate: '2026-12-11' })
  })

  it('舊評分紀錄 0–5 換成四級', () => {
    const grades = [1, 3, 4, 5].map((rating) =>
      reviewLogEntrySchema.parse({ date: '2026-12-01', ...item, rating, firstReview: false }).grade,
    )
    expect(grades).toEqual([1, 2, 3, 4])
  })
})

describe('下次複習的基準日', () => {
  const now = new Date(2026, 11, 16, 12)
  const prev: ReviewState = { ...item, stability: 6, difficulty: 5, intervalDays: 6, reps: 2, dueDate: '2026-12-01', lastReviewedAt: '2026-11-25T00:00:00.000Z' }

  it('原訂排程日：逾期時從原訂日往後算，不晚於今天就改明天', () => {
    const next = review(prev, item, 3, now, 'scheduled')
    const fromScheduled = addDays('2026-12-01', next.intervalDays)
    expect(next.dueDate).toBe(fromScheduled > '2026-12-16' ? fromScheduled : '2026-12-17')
  })

  it('實際複習日：從今天往後算', () => {
    const next = review(prev, item, 3, now, 'actual')
    expect(next.dueDate).toBe(addDays('2026-12-16', next.intervalDays))
  })

  it('第一次複習、提前複習都用今天', () => {
    expect(review(undefined, item, 3, now, 'scheduled').dueDate).toBe('2026-12-19')
    const early = review({ ...prev, dueDate: '2026-12-20' }, item, 3, now, 'scheduled')
    expect(early.dueDate).toBe(addDays('2026-12-16', early.intervalDays))
  })
})
