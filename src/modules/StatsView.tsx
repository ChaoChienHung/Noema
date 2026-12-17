import { useEffect, useState } from 'react'
import type { ReviewLogEntry, ReviewState } from '../../shared/model.ts'
import { addDays } from '../../shared/srs.ts'
import { api } from '../api.ts'
import { reviewStats } from '../reviewStats.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    loadError: (e: string) => `無法載入複習紀錄：${e}`,
    loading: '載入中…',
    intro: '以下統計從啟用紀錄後開始累積，包含單字、字母和題目的複習。',
    reviews: '複習次數',
    newCards: '新學卡片',
    streak: '連續天數',
    recall: '記得比例',
    weeks: '最近 12 週',
    weeksHint: '每天的複習次數；滑鼠移到方格上可查看日期。',
    heatmap: '最近 84 天的複習紀錄',
    day: (date: string, n: number) => `${date}：${n} 次`,
    week: '最近 7 天',
    daily: (r: number, n: number) => `複習 ${r} 次 · 新學 ${n} 張`,
    footer: (n: number) => `目前有 ${n} 張卡記有最後複習時間；啟用紀錄前的完整歷史無法還原，未計入上方次數與連續天數。評分「困難」「記得」「簡單」算作記得。`,
  },
  en: {
    loadError: (e: string) => `Couldn't load the review log: ${e}`,
    loading: 'Loading…',
    intro: 'These stats count from when logging started and include word, letter and question reviews.',
    reviews: 'Reviews',
    newCards: 'New cards',
    streak: 'Day streak',
    recall: 'Recall rate',
    weeks: 'Last 12 weeks',
    weeksHint: 'Reviews per day; hover a square to see its date.',
    heatmap: 'Reviews over the last 84 days',
    day: (date: string, n: number) => `${date}: ${n} review${n === 1 ? '' : 's'}`,
    week: 'Last 7 days',
    daily: (r: number, n: number) => `${r} review${r === 1 ? '' : 's'} · ${n} new`,
    footer: (n: number) => `${n} card${n === 1 ? ' has' : 's have'} a last-review time. History from before logging started can't be recovered and isn't counted above. Hard, Good and Easy count as recalled.`,
  },
})

export function StatsView({ progress, today }: { progress: ReviewState[]; today: string }) {
  const m = useMessages(M)
  const [entries, setEntries] = useState<ReviewLogEntry[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let active = true
    api.loadReviewLog().then((result) => { if (active) setEntries(result) }, (err: unknown) => { if (active) setError(String(err)) })
    return () => { active = false }
  }, [])
  if (error) return <p className="error-text">{m.loadError(error)}</p>
  if (!entries) return <p className="muted">{m.loading}</p>
  const { daily, streak, total, correct, newCards } = reviewStats(entries, today)
  const lastDays = Array.from({ length: 84 }, (_, i) => addDays(today, i - 83))
  const known = progress.filter((s) => s.lastReviewedAt).length
  return (
    <div className="stats-page">
      <p className="muted">{m.intro}</p>
      <div className="stats-summary">
        <div><span>{m.reviews}</span><strong>{total}</strong></div>
        <div><span>{m.newCards}</span><strong>{newCards}</strong></div>
        <div><span>{m.streak}</span><strong>{streak}</strong></div>
        <div><span>{m.recall}</span><strong>{total ? `${Math.round(correct / total * 100)}%` : '—'}</strong></div>
      </div>
      <section className="stats-section">
        <h2>{m.weeks}</h2>
        <p className="muted small">{m.weeksHint}</p>
        <div className="stats-heatmap" aria-label={m.heatmap}>
          {lastDays.map((date) => { const count = daily.get(date)?.reviews ?? 0; return <span key={date} className={`stats-day level-${Math.min(count, 4)}`} title={m.day(date, count)} aria-label={m.day(date, count)} /> })}
        </div>
      </section>
      <section className="stats-section">
        <h2>{m.week}</h2>
        <div className="stats-daily">{lastDays.slice(-7).reverse().map((date) => <div key={date}><span>{date}</span><strong>{m.daily(daily.get(date)?.reviews ?? 0, daily.get(date)?.newCards ?? 0)}</strong></div>)}</div>
      </section>
      <p className="muted small">{m.footer(known)}</p>
    </div>
  )
}
