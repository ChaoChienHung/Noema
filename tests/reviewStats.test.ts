import { describe, expect, it } from 'vitest'
import { reviewStats } from '../src/reviewStats.ts'
import type { ReviewLogEntry } from '../shared/model.ts'

describe('複習統計', () => {
  it('計算每日次數、新學、記得比例與截至昨天的連續天數', () => {
    const base = { itemType: 'sense', itemId: 's.a' } as const
    const entries: ReviewLogEntry[] = [
      { ...base, date: '2026-12-14', rating: 4, firstReview: true },
      { ...base, date: '2026-12-15', rating: 1, firstReview: false },
      { ...base, date: '2026-12-15', rating: 3, firstReview: false },
    ]
    const stats = reviewStats(entries, '2026-12-16')
    expect(stats.daily.get('2026-12-15')).toEqual({ reviews: 2, newCards: 0 })
    expect([stats.total, stats.newCards, stats.correct, stats.streak]).toEqual([3, 1, 2, 2])
    expect(reviewStats(entries, '2026-12-17').streak).toBe(0)
    expect(reviewStats([], '2026-12-16').streak).toBe(0)
  })
})
