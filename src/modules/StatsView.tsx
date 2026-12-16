import { useEffect, useState } from 'react'
import type { ReviewLogEntry, ReviewState } from '../../shared/model.ts'
import { addDays } from '../../shared/srs.ts'
import { api } from '../api.ts'
import { reviewStats } from '../reviewStats.ts'

export function StatsView({ progress, today }: { progress: ReviewState[]; today: string }) {
  const [entries, setEntries] = useState<ReviewLogEntry[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let active = true
    api.loadReviewLog().then((result) => { if (active) setEntries(result) }, (err: unknown) => { if (active) setError(String(err)) })
    return () => { active = false }
  }, [])
  if (error) return <p className="error-text">無法載入複習紀錄：{error}</p>
  if (!entries) return <p className="muted">載入中…</p>
  const { daily, streak, total, correct, newCards } = reviewStats(entries, today)
  const lastDays = Array.from({ length: 84 }, (_, i) => addDays(today, i - 83))
  const known = progress.filter((s) => s.lastReviewedAt).length
  return (
    <div className="stats-page">
      <p className="muted">以下統計從啟用紀錄後開始累積，包含單字、字母和題目的複習。</p>
      <div className="stats-summary">
        <div><span>複習次數</span><strong>{total}</strong></div>
        <div><span>新學卡片</span><strong>{newCards}</strong></div>
        <div><span>連續天數</span><strong>{streak}</strong></div>
        <div><span>記得比例</span><strong>{total ? `${Math.round(correct / total * 100)}%` : '—'}</strong></div>
      </div>
      <section className="stats-section">
        <h2>最近 12 週</h2>
        <p className="muted small">每天的複習次數；滑鼠移到方格上可查看日期。</p>
        <div className="stats-heatmap" aria-label="最近 84 天的複習紀錄">
          {lastDays.map((date) => { const count = daily.get(date)?.reviews ?? 0; return <span key={date} className={`stats-day level-${Math.min(count, 4)}`} title={`${date}：${count} 次`} aria-label={`${date}：${count} 次`} /> })}
        </div>
      </section>
      <section className="stats-section">
        <h2>最近 7 天</h2>
        <div className="stats-daily">{lastDays.slice(-7).reverse().map((date) => <div key={date}><span>{date}</span><strong>複習 {daily.get(date)?.reviews ?? 0} 次 · 新學 {daily.get(date)?.newCards ?? 0} 張</strong></div>)}</div>
      </section>
      <p className="muted small">目前有 {known} 張卡記有最後複習時間；啟用紀錄前的完整歷史無法還原，未計入上方次數與連續天數。評分「困難」「記得」「簡單」算作記得。</p>
    </div>
  )
}
