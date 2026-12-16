import type { ReviewLogEntry } from '../shared/model.ts'
import { addDays } from '../shared/srs.ts'

export function reviewStats(entries: readonly ReviewLogEntry[], today: string) {
  const daily = new Map<string, { reviews: number; newCards: number }>()
  for (const entry of entries) {
    const day = daily.get(entry.date) ?? { reviews: 0, newCards: 0 }
    day.reviews++
    if (entry.firstReview) day.newCards++
    daily.set(entry.date, day)
  }
  let date = daily.has(today) ? today : addDays(today, -1)
  let streak = 0
  while (daily.has(date)) { streak++; date = addDays(date, -1) }
  const total = entries.length
  const correct = entries.filter((entry) => entry.rating >= 3).length
  return { daily, streak, total, correct, newCards: entries.filter((entry) => entry.firstReview).length }
}
