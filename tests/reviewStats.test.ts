import { describe, expect, it } from 'vitest'
import { buildDailyChart, niceChartMax, reviewStats } from '../src/reviewStats.ts'
import type { ReviewLogEntry, ReviewState } from '../shared/model.ts'

describe('複習統計', () => {
  it('計算每日次數、新學、記得比例與截至昨天的連續天數', () => {
    const base = { itemType: 'sense', itemId: 's.a' } as const
    const entries: ReviewLogEntry[] = [
      { ...base, date: '2026-12-14', grade: 3, firstReview: true },
      { ...base, date: '2026-12-15', grade: 1, firstReview: false },
      { ...base, date: '2026-12-15', grade: 2, firstReview: false },
    ]
    const stats = reviewStats(entries, '2026-12-16')
    expect(stats.daily.get('2026-12-15')).toEqual({ reviews: 2, newCards: 0, correct: 1 })
    expect([stats.total, stats.newCards, stats.correct, stats.streak]).toEqual([3, 1, 2, 2])
    expect(reviewStats(entries, '2026-12-17').streak).toBe(0)
    expect(reviewStats([], '2026-12-16').streak).toBe(0)
  })

  it('建立近 7 天與未來 7 天疊加長條資料（含逾期歸今天、排除封存與每日新學目標）', () => {
    const base = { itemType: 'sense', itemId: 's.a' } as const
    const entries: ReviewLogEntry[] = [
      { ...base, date: '2026-12-16', grade: 3, firstReview: true },
      { ...base, date: '2026-12-17', grade: 3, firstReview: true },
      { ...base, date: '2026-12-17', grade: 3, firstReview: false },
      { ...base, date: '2026-12-17', grade: 2, firstReview: false },
    ]
    const progress: ReviewState[] = [
      { itemType: 'sense', itemId: 's.1', intervalDays: 1, reps: 1, dueDate: '2026-12-15' }, // 逾期 -> 歸今天
      { itemType: 'sense', itemId: 's.2', intervalDays: 1, reps: 1, dueDate: '2026-12-17' }, // 今天到期
      { itemType: 'sense', itemId: 's.3', intervalDays: 1, reps: 1, dueDate: '2026-12-17', archived: true }, // 封存 -> 排除
      { itemType: 'sense', itemId: 's.4', intervalDays: 3, reps: 2, dueDate: '2026-12-19' }, // 未來第 2 天
      { itemType: 'sense', itemId: 's.5', intervalDays: 10, reps: 3, dueDate: '2026-12-30' }, // 超出未來 7 天 -> 排除
    ]
    const stats = reviewStats(entries, '2026-12-17')
    const chart = buildDailyChart(stats.daily, progress, '2026-12-17')
    expect(chart).toHaveLength(14)
    expect(chart[0].date).toBe('2026-12-11')
    expect(chart[6]).toEqual({
      date: '2026-12-17',
      reviews: 2,
      newCards: 1,
      expectedReviews: 2,
      expectedNew: 0,
      isToday: true,
      isFuture: false,
    })
    expect(chart[5]).toEqual({
      date: '2026-12-16',
      reviews: 0,
      newCards: 1,
      expectedReviews: 0,
      expectedNew: 0,
      isToday: false,
      isFuture: false,
    })
    expect(chart[8]).toEqual({
      date: '2026-12-19',
      reviews: 0,
      newCards: 0,
      expectedReviews: 1,
      expectedNew: 0,
      isToday: false,
      isFuture: true,
    })
    expect(chart[13].date).toBe('2026-12-24')

    const withDailyTarget = buildDailyChart(stats.daily, progress, '2026-12-17', { dailyNewTarget: 5 })
    expect(withDailyTarget[5].expectedNew).toBe(0)
    expect(withDailyTarget[6].expectedNew).toBe(4)
    expect(withDailyTarget[7].expectedNew).toBe(5)
  })

  it('計算整齊的 Y 軸上限', () => {
    expect(niceChartMax(0)).toBe(4)
    expect(niceChartMax(3)).toBe(4)
    expect(niceChartMax(10)).toBe(20)
    expect(niceChartMax(152)).toBe(200)
  })
})
