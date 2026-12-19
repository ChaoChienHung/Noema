import type { ReviewLogEntry, ReviewState } from '../shared/model.ts'
import { addDays } from '../shared/srs.ts'

export function reviewStats(entries: readonly ReviewLogEntry[], today: string) {
  // correct：當天評分記得（困難以上）的次數，長條圖的提示框算記得比例
  const daily = new Map<string, { reviews: number; newCards: number; correct: number }>()
  for (const entry of entries) {
    const day = daily.get(entry.date) ?? { reviews: 0, newCards: 0, correct: 0 }
    day.reviews++
    if (entry.grade >= 2) day.correct++
    if (entry.firstReview) day.newCards++
    daily.set(entry.date, day)
  }
  let date = daily.has(today) ? today : addDays(today, -1)
  let streak = 0
  while (daily.has(date)) { streak++; date = addDays(date, -1) }
  const total = entries.length
  const correct = entries.filter((entry) => entry.grade >= 2).length
  return { daily, streak, total, correct, newCards: entries.filter((entry) => entry.firstReview).length }
}

export interface DailyBarPoint {
  date: string
  /** 當日實際複習次數（不含首次複習的新學卡片，避免疊加重複計算） */
  reviews: number
  /** 當日首次複習的新學卡片數 */
  newCards: number
  /** 預期複習數（今天含逾期未完成；未來為該日到期數；過去為 0） */
  expectedReviews: number
  /** 預期新學數（預留給每日學習模式，未啟用時為 0） */
  expectedNew: number
  isToday: boolean
  isFuture: boolean
}

export function buildDailyChart(
  daily: ReadonlyMap<string, { reviews: number; newCards: number }>,
  progress: readonly ReviewState[],
  today: string,
  options: { pastDays?: number; futureDays?: number; dailyNewTarget?: number } = {},
): DailyBarPoint[] {
  const pastDays = options.pastDays ?? 7
  const futureDays = options.futureDays ?? 7
  const dailyNewTarget = Math.max(0, options.dailyNewTarget ?? 0)
  const startDate = addDays(today, -(pastDays - 1))
  const endDate = addDays(today, futureDays)

  const expectedByDate = new Map<string, number>()
  for (const state of progress) {
    if (state.archived) continue
    if (state.dueDate <= today) {
      expectedByDate.set(today, (expectedByDate.get(today) ?? 0) + 1)
    } else if (state.dueDate <= endDate) {
      expectedByDate.set(state.dueDate, (expectedByDate.get(state.dueDate) ?? 0) + 1)
    }
  }

  const totalDays = pastDays + futureDays
  return Array.from({ length: totalDays }, (_, i) => {
    const date = addDays(startDate, i)
    const isToday = date === today
    const isFuture = date > today
    const stat = daily.get(date)
    const totalReviews = stat?.reviews ?? 0
    const newCards = stat?.newCards ?? 0
    const reviews = Math.max(0, totalReviews - newCards)
    const expectedReviews = isToday || isFuture ? (expectedByDate.get(date) ?? 0) : 0
    const expectedNew = dailyNewTarget > 0
      ? (isFuture ? dailyNewTarget : isToday ? Math.max(0, dailyNewTarget - newCards) : 0)
      : 0
    return { date, reviews, newCards, expectedReviews, expectedNew, isToday, isFuture }
  })
}

/** 計算 Y 軸上限（分成 4 等分皆為整數），讓格線刻度整齊 */
export function niceChartMax(rawMax: number): number {
  if (rawMax <= 4) return 4
  const step = rawMax / 4
  const magnitude = 10 ** Math.floor(Math.log10(step))
  const normalized = step / magnitude
  const niceStep = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
  return niceStep * 4
}
