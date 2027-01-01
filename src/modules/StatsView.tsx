import { GRAMMAR_ENABLED } from '../features.ts'
import { useEffect, useMemo, useState } from 'react'
import { definitionIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewLogEntry, ReviewState } from '../../shared/model.ts'
import { addDays } from '../../shared/srs.ts'
import { api } from '../api.ts'
import { buildDailyChart, niceChartMax, reviewStats, type DailyBarPoint } from '../reviewStats.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { startTrail } from '../bookmarks.ts'
import { CardPeek } from '../components/CardPeek.tsx'
import { addRequestFor, latestRequest, usePeek, type AddRequest } from '../peek.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { MIN_ATTEMPTS, mostMissed, mostTested, testedRows, type TestedRow, type TestedUnit } from '../testedStats.ts'
import { scheduledStates } from '../../shared/senseReview.ts'

const M = defineMessages({
  'zh-Hant': {
    testedTitle: '題目重點', testedHint: '哪些字最常被當重點考、哪些最常答錯。「意思」只算連到卡片的題目。', byWord: '單字', bySense: '意思', byGrammar: '文法', unit: '統計單位',
    mostTested: '最常被當重點考', mostMissed: '答錯率最高', share: (n: number, pct: string) => `${n} 題 · ${pct}%`, missed: (w: number, n: number, pct: number) => `${pct}% · 錯 ${w}／${n} 次`,
    missedHint: (n: number) => `至少作答 ${n} 次才列入；閱讀整組作答沒算在內。`, cardNote: '看卡片不算複習，關掉就回到統計。', notAdded: '未加入', addWord: (form: string) => `新增單字：${form}`, openCard: (form: string) => `打開卡片：${form}`, noTested: '還沒有標重點單字的題目。', noMissed: '還沒有符合條件的紀錄。',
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
    chartTitle: '近 7 天與未來 7 天',
    chartAria: '近 7 天與未來 7 天每日複習與新學堆疊長條圖',
    legendReview: '複習',
    legendExpectedReview: '預期複習',
    legendNew: '新學',
    legendExpectedNew: '預期新學',
    todayTag: '今天',
    dayHeader: (date: string, isToday: boolean) => (isToday ? `${date}（今天）` : date),
    daySummary: (header: string, detail: string) => `${header}：${detail}`,
    noActivity: '無紀錄',
    noExpected: '無預期複習',
    segReview: (n: number) => `複習 ${n} 次`,
    segNew: (n: number) => `新學 ${n} 張`,
    segExpectedReview: (n: number) => `預期複習 ${n} 張`,
    segExpectedNew: (n: number) => `預期新學 ${n} 張`,
    tipTotal: '合計',
    tipRecall: (pct: number) => `記得 ${pct}%`,
    tipFuture: '預測',
    weekdays: ['日', '一', '二', '三', '四', '五', '六'],
    weekday: (w: string) => `星期${w}`,
    footer: (n: number) => `目前有 ${n} 張卡記有最後複習時間；啟用紀錄前的完整歷史無法還原，未計入上方次數與連續天數。評分「困難」「記得」「簡單」算作記得。`,
  },
  en: {
    testedTitle: 'What questions test', testedHint: 'Words tested most often and missed most often. “Meanings” only counts questions linked to a card.', byWord: 'Words', bySense: 'Meanings', byGrammar: 'Grammar', unit: 'Count by',
    mostTested: 'Tested most often', mostMissed: 'Highest error rate', share: (n: number, pct: string) => `${n} question${n === 1 ? '' : 's'} · ${pct}%`, missed: (w: number, n: number, pct: number) => `${pct}% · ${w} of ${n} wrong`,
    missedHint: (n: number) => `Needs at least ${n} answers. Answers given in reading sets are not counted.`, cardNote: "Viewing cards doesn't count as review. Close to return to stats.", notAdded: 'Not added', addWord: (form: string) => `Add word: ${form}`, openCard: (form: string) => `Open card: ${form}`, noTested: 'No questions have a tested word yet.', noMissed: 'Nothing meets the minimum yet.',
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
    chartTitle: 'Last 7 days & next 7 days',
    chartAria: 'Stacked bar chart of daily reviews, new cards and expected reviews over 14 days',
    legendReview: 'Reviews',
    legendExpectedReview: 'Expected reviews',
    legendNew: 'New',
    legendExpectedNew: 'Expected new',
    todayTag: 'Today',
    dayHeader: (date: string, isToday: boolean) => (isToday ? `${date} (Today)` : date),
    daySummary: (header: string, detail: string) => `${header}: ${detail}`,
    noActivity: 'No activity',
    noExpected: 'Nothing due',
    segReview: (n: number) => `${n} review${n === 1 ? '' : 's'}`,
    segNew: (n: number) => `${n} new`,
    segExpectedReview: (n: number) => `${n} expected review${n === 1 ? '' : 's'}`,
    segExpectedNew: (n: number) => `${n} expected new`,
    tipTotal: 'Total',
    tipRecall: (pct: number) => `${pct}% recalled`,
    tipFuture: 'Forecast',
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    weekday: (w: string) => w,
    footer: (n: number) => `${n} card${n === 1 ? ' has' : 's have'} a last-review time. History from before logging started can't be recovered and isn't counted above. Hard, Good and Easy count as recalled.`,
  },
  id: { testedTitle: 'Fokus soal', testedHint: 'Kata yang paling sering diuji dan paling sering salah. “Arti” hanya menghitung soal yang tertaut ke kartu.', byWord: 'Kata', bySense: 'Arti', byGrammar: 'Tata bahasa', unit: 'Hitung per', mostTested: 'Paling sering diuji', mostMissed: 'Tingkat salah tertinggi', share: (n: number, pct: string) => `${n} soal · ${pct}%`, missed: (w: number, n: number, pct: number) => `${pct}% · salah ${w} dari ${n}`, missedHint: (n: number) => `Minimal ${n} jawaban. Jawaban dalam set bacaan tidak dihitung.`, cardNote: 'Melihat kartu tidak dihitung sebagai ulasan. Tutup untuk kembali ke statistik.', notAdded: 'Belum ditambahkan', addWord: (form: string) => `Tambah kata: ${form}`, openCard: (form: string) => `Buka kartu: ${form}`, noTested: 'Belum ada soal dengan kata yang diuji.', noMissed: 'Belum ada catatan yang memenuhi syarat.', loadError: (e: string) => `Tidak dapat memuat riwayat ulasan: ${e}`, loading: 'Memuat…', intro: 'Statistik sejak pencatatan dimulai mencakup ulasan kata, huruf, dan soal.', reviews: 'Ulasan', newCards: 'Kartu baru', streak: 'Hari berturut-turut', recall: 'Tingkat ingatan', weeks: '12 minggu terakhir', weeksHint: 'Jumlah ulasan harian; arahkan penunjuk ke kotak untuk melihat tanggal.', heatmap: 'Ulasan selama 84 hari terakhir', day: (date: string, n: number) => `${date}: ${n} ulasan`, chartTitle: '7 hari terakhir dan 7 hari berikutnya', chartAria: 'Diagram batang ulasan dan kartu baru selama 14 hari', legendReview: 'Ulasan', legendExpectedReview: 'Perkiraan ulasan', legendNew: 'Baru', legendExpectedNew: 'Perkiraan kartu baru', todayTag: 'Hari ini', dayHeader: (date: string, isToday: boolean) => isToday ? `${date} (Hari ini)` : date, daySummary: (header: string, detail: string) => `${header}: ${detail}`, noActivity: 'Tidak ada aktivitas', noExpected: 'Tidak ada ulasan terjadwal', segReview: (n: number) => `${n} ulasan`, segNew: (n: number) => `${n} baru`, segExpectedReview: (n: number) => `${n} perkiraan ulasan`, segExpectedNew: (n: number) => `${n} perkiraan kartu baru`, tipTotal: 'Total', tipRecall: (pct: number) => `${pct}% diingat`, tipFuture: 'Perkiraan', weekdays: ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'], weekday: (w: string) => w, footer: (n: number) => `${n} kartu memiliki waktu ulasan terakhir. Riwayat sebelum pencatatan dimulai tidak termasuk. Penilaian Sulit, Ingat, dan Mudah dihitung sebagai ingat.` },
  ko: { testedTitle: '문제 핵심', testedHint: '가장 자주 출제된 단어와 가장 많이 틀린 단어입니다. ‘뜻’은 카드에 연결된 문제만 집계합니다.', byWord: '단어', bySense: '뜻', byGrammar: '문법', unit: '집계 단위', mostTested: '가장 자주 출제됨', mostMissed: '오답률 최고', share: (n: number, pct: string) => `${n}문제 · ${pct}%`, missed: (w: number, n: number, pct: number) => `${pct}% · ${n}회 중 ${w}회 오답`, missedHint: (n: number) => `${n}회 이상 답한 경우만 표시합니다. 읽기 세트의 답은 제외됩니다.`, cardNote: '카드를 보는 것은 복습으로 기록되지 않습니다. 닫으면 통계로 돌아갑니다.', notAdded: '미등록', addWord: (form: string) => `단어 추가: ${form}`, openCard: (form: string) => `카드 열기: ${form}`, noTested: '핵심 단어가 표시된 문제가 아직 없습니다.', noMissed: '조건에 맞는 기록이 아직 없습니다.', loadError: (e: string) => `복습 기록을 불러올 수 없습니다: ${e}`, loading: '불러오는 중…', intro: '기록 시작 이후의 단어, 문자, 문제 복습을 집계합니다.', reviews: '복습 횟수', newCards: '새 카드', streak: '연속 학습일', recall: '기억률', weeks: '최근 12주', weeksHint: '날짜별 복습 횟수입니다. 칸에 마우스를 올리면 날짜가 표시됩니다.', heatmap: '최근 84일 복습 기록', day: (date: string, n: number) => `${date}: ${n}회`, chartTitle: '지난 7일과 앞으로 7일', chartAria: '14일간 일별 복습과 새 카드 누적 막대그래프', legendReview: '복습', legendExpectedReview: '예상 복습', legendNew: '새 카드', legendExpectedNew: '예상 새 카드', todayTag: '오늘', dayHeader: (date: string, isToday: boolean) => isToday ? `${date} (오늘)` : date, daySummary: (header: string, detail: string) => `${header}: ${detail}`, noActivity: '기록 없음', noExpected: '예정된 복습 없음', segReview: (n: number) => `복습 ${n}회`, segNew: (n: number) => `새 카드 ${n}개`, segExpectedReview: (n: number) => `예상 복습 ${n}개`, segExpectedNew: (n: number) => `예상 새 카드 ${n}개`, tipTotal: '합계', tipRecall: (pct: number) => `${pct}% 기억`, tipFuture: '예상', weekdays: ['일', '월', '화', '수', '목', '금', '토'], weekday: (w: string) => `${w}요일`, footer: (n: number) => `${n}개 카드에 마지막 복습 시간이 있습니다. 기록 시작 전 이력은 집계되지 않습니다. 어려움, 기억, 쉬움 평가는 기억한 것으로 계산합니다.` },
})

function formatShortDate(date: string): string {
  const [, month, day] = date.split('-')
  return `${Number(month)}/${Number(day)}`
}

function formatCompactDate(date: string): string {
  const [, month, day] = date.split('-')
  const d = Number(day)
  return d === 1 ? `${Number(month)}/1` : String(d)
}

function describeDay(point: DailyBarPoint, m: (typeof M)['zh-Hant']): string {
  const parts: string[] = []
  if (point.reviews > 0) parts.push(m.segReview(point.reviews))
  if (point.newCards > 0) parts.push(m.segNew(point.newCards))
  if (point.expectedReviews > 0) parts.push(m.segExpectedReview(point.expectedReviews))
  if (point.expectedNew > 0) parts.push(m.segExpectedNew(point.expectedNew))
  if (parts.length === 0) return point.isFuture ? m.noExpected : m.noActivity
  return parts.join(' · ')
}

/** 滑過長條時浮在上面的提示框：日期與星期、每一段的數量（和圖例同色）、合計，過去的日子加上記得比例 */
function BarTip({
  point,
  recall,
  top,
  m,
  align,
}: {
  point: DailyBarPoint
  /** 當天所有評分裡記得的比例（0–1）；沒有評分時 undefined */
  recall?: number
  /** 長條頂端的高度（佔圖高的百分比），提示框浮在它正上方 */
  top: number
  m: (typeof M)['zh-Hant']
  align: 'left' | 'center' | 'right'
}) {
  const weekday = m.weekday(m.weekdays[new Date(`${point.date}T00:00:00`).getDay()])
  const rows = [
    { cls: 'stats-swatch-review', label: m.legendReview, value: point.reviews },
    { cls: 'stats-swatch-new', label: m.legendNew, value: point.newCards },
    { cls: 'stats-swatch-expected-review', label: m.legendExpectedReview, value: point.expectedReviews },
    { cls: 'stats-swatch-expected-new', label: m.legendExpectedNew, value: point.expectedNew },
  ].filter((r) => r.value > 0)
  const total = rows.reduce((n, r) => n + r.value, 0)
  return (
    <span className={`stats-tip align-${align}`} role="tooltip" style={{ bottom: `calc(${top}% + 10px)` }}>
      <span className="stats-tip-head">
        <strong>{formatShortDate(point.date)}</strong>
        <span className="muted">{weekday}</span>
        {point.isToday && <span className="tag accent">{m.todayTag}</span>}
        {point.isFuture && <span className="tag">{m.tipFuture}</span>}
      </span>
      {rows.length ? (
        <>
          {rows.map((r) => (
            <span key={r.cls} className="stats-tip-row">
              <span className={`stats-swatch ${r.cls}`} />
              <span>{r.label}</span>
              <strong>{r.value}</strong>
            </span>
          ))}
          {rows.length > 1 && (
            <span className="stats-tip-row stats-tip-total">
              <span />
              <span>{m.tipTotal}</span>
              <strong>{total}</strong>
            </span>
          )}
          {recall !== undefined && <span className="stats-tip-note muted">{m.tipRecall(Math.round(recall * 100))}</span>}
        </>
      ) : (
        <span className="muted">{point.isFuture ? m.noExpected : m.noActivity}</span>
      )}
    </span>
  )
}

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  today: string
  onChange: () => Promise<void>
}

/** 題目重點：最常被當重點考、答錯率最高各前 10；可切換以單字或意思統計。點一列打開卡片，還沒加入的字打開「新增單字」 */
function TestedSection({ graph, progress, settings, updateSettings, today, onChange, entries }: Props & { entries: ReviewLogEntry[] }) {
  const m = useMessages(M)
  const [unit, setUnit] = useState<TestedUnit>('word')
  const { trail, setTrail, addRequest } = usePeek(graph)
  const [adding, setAdding] = useState<AddRequest>()
  const questions = graph.content.questions
  const rows = useMemo(() => testedRows(graph, questions, entries, unit, settings.systemLang), [graph, questions, entries, unit, settings.systemLang])
  const manyLangs = new Set(rows.map((r) => r.lang)).size > 1

  const open = (row: TestedRow) => {
    if (row.lexemeId) setTrail(startTrail({ lexemeId: row.lexemeId, senseId: row.senseId }))
    else setAdding(addRequestFor(row))
  }
  const list = (title: string, items: TestedRow[], value: (r: TestedRow) => string, empty: string, hint?: string) => (
    <div className="stats-rank">
      <h3>{title}</h3>
      {hint && <p className="muted small">{hint}</p>}
      {items.length ? (
        <ol>
          {items.map((r) => {
            const word = r.senseId ? graph.word(r.senseId) : undefined
            const definition = word && definitionIn(word, settings.systemLang)
            const detail = [manyLangs ? languageName(r.lang) : '', definition].filter(Boolean).join(' · ')
            return (
              <li key={r.key}>
                <button type="button" className="stats-rank-row" disabled={!!r.grammarId} title={r.grammarId ? undefined : r.lexemeId ? m.openCard(r.form) : m.addWord(r.form)} onClick={() => open(r)}>
                  <span className="stats-rank-word">
                    <span>
                      <strong lang={r.grammarId ? undefined : r.lang}>{r.form}</strong>
                      {!r.lexemeId && !r.grammarId && <span className="tag">{m.notAdded}</span>}
                    </span>
                    {detail && <span className="muted small">{detail}</span>}
                  </span>
                  <span className="stats-rank-value">{value(r)}</span>
                </button>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="muted small">{empty}</p>
      )}
    </div>
  )

  return (
    <section className="stats-section">
      <div className="stats-chart-head">
        <h2>{m.testedTitle}</h2>
        <div className="segmented small" role="group" aria-label={m.unit}>
          {(['word', 'sense', ...(GRAMMAR_ENABLED && graph.content.grammar.length ? (['grammar'] as const) : [])] as const).map((u) => (
            <button key={u} type="button" aria-pressed={unit === u} className={unit === u ? 'active' : ''} onClick={() => setUnit(u)}>
              {u === 'word' ? m.byWord : u === 'sense' ? m.bySense : m.byGrammar}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">{m.testedHint}</p>
      <div className="stats-ranks">
        {list(m.mostTested, mostTested(rows), (r) => m.share(r.questions, ((r.questions / questions.length) * 100).toFixed(1)), m.noTested)}
        {list(m.mostMissed, mostMissed(rows), (r) => m.missed(r.wrong, r.attempts, Math.round((r.wrong / r.attempts) * 100)), m.noMissed, m.missedHint(MIN_ATTEMPTS))}
      </div>
      <CardPeek
        graph={graph}
        settings={settings}
        progress={progress}
        today={today}
        note={m.cardNote}
        trail={trail}
        onTrail={setTrail}
        onChange={onChange}
        addRequest={latestRequest(adding, addRequest)}
        updateSettings={updateSettings}
      />
    </section>
  )
}

export function StatsView(props: Props) {
  const { progress, today } = props
  const m = useMessages(M)
  const [entries, setEntries] = useState<ReviewLogEntry[]>()
  const [error, setError] = useState<string>()
  const [selectedDate, setSelectedDate] = useState<string>(today)
  const [hoveredDate, setHoveredDate] = useState<string | null>(null)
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
  const bars = buildDailyChart(daily, scheduledStates(props.graph.content.questions, progress), today)
  const hasExpectedNew = bars.some((b) => b.expectedNew > 0)
  const rawMax = Math.max(0, ...bars.map((b) => b.reviews + b.expectedReviews + b.newCards + b.expectedNew))
  const yMax = niceChartMax(rawMax)
  const yTicks = [yMax, (yMax * 3) / 4, yMax / 2, yMax / 4, 0]
  const activeDate = hoveredDate ?? selectedDate
  const activePoint = bars.find((b) => b.date === activeDate) ?? bars.find((b) => b.isToday) ?? bars[0]
  const firstFutureDate = bars.find((b) => b.isFuture)?.date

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
        <div className="stats-chart-head">
          <h2>{m.chartTitle}</h2>
          <div className="stats-legend">
            <span className="stats-legend-item"><span className="stats-swatch stats-swatch-review" />{m.legendReview}</span>
            <span className="stats-legend-item"><span className="stats-swatch stats-swatch-expected-review" />{m.legendExpectedReview}</span>
            <span className="stats-legend-item"><span className="stats-swatch stats-swatch-new" />{m.legendNew}</span>
            {hasExpectedNew && (
              <span className="stats-legend-item"><span className="stats-swatch stats-swatch-expected-new" />{m.legendExpectedNew}</span>
            )}
          </div>
        </div>
        <div className="stats-chart-detail">
          <strong>{m.dayHeader(activePoint.date, activePoint.isToday)}</strong>{m.daySummary('', describeDay(activePoint, m))}
        </div>
        <div className="stats-chart" role="img" aria-label={m.chartAria}>
          <div className="stats-chart-y" aria-hidden="true">
            {yTicks.map((tick) => <span key={tick}>{tick}</span>)}
          </div>
          <div className="stats-chart-main">
            <div className="stats-chart-plot">
              <div className="stats-chart-grid" aria-hidden="true">
                {yTicks.map((tick) => <span key={tick} />)}
              </div>
              <div className="stats-chart-bars" onMouseLeave={() => setHoveredDate(null)}>
                {bars.map((point, index) => {
                  const segments = [
                    { key: 'review', value: point.reviews, cls: 'seg-review' },
                    { key: 'expected-review', value: point.expectedReviews, cls: 'seg-expected-review' },
                    { key: 'new', value: point.newCards, cls: 'seg-new' },
                    { key: 'expected-new', value: point.expectedNew, cls: 'seg-expected-new' },
                  ].filter((s) => s.value > 0)
                  const isActive = point.date === activePoint.date
                  const summary = m.daySummary(m.dayHeader(point.date, point.isToday), describeDay(point, m))
                  return (
                    <button
                      key={point.date}
                      type="button"
                      className={`stats-bar-col${point.isToday ? ' is-today' : ''}${point.date === firstFutureDate ? ' is-future-start' : ''}${isActive ? ' is-active' : ''}`}
                      aria-label={summary}
                      onMouseEnter={() => setHoveredDate(point.date)}
                      onFocus={() => setHoveredDate(point.date)}
                      onBlur={() => setHoveredDate(null)}
                      onClick={() => setSelectedDate(point.date)}
                    >
                      {hoveredDate === point.date && (
                        <BarTip
                          point={point}
                          recall={(() => {
                            const day = daily.get(point.date)
                            return day?.reviews ? day.correct / day.reviews : undefined
                          })()}
                          top={Math.min(100, ((point.reviews + point.expectedReviews + point.newCards + point.expectedNew) / yMax) * 100)}
                          m={m}
                          align={index < 3 ? 'left' : index > bars.length - 4 ? 'right' : 'center'}
                        />
                      )}
                      <span className="stats-bar-stack">
                        {segments.map((seg, idx) => (
                          <span
                            key={seg.key}
                            className={`stats-bar-seg ${seg.cls}${idx === segments.length - 1 ? ' is-top' : ''}`}
                            style={{ height: `${(seg.value / yMax) * 100}%` }}
                          />
                        ))}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="stats-chart-x" aria-hidden="true">
              {bars.map((point) => (
                <span
                  key={point.date}
                  className={`stats-bar-date${point.isToday ? ' is-today' : ''}${point.date === activePoint.date ? ' is-active' : ''}`}
                >
                  <span className="stats-bar-date-full">{formatShortDate(point.date)}</span>
                  <span className="stats-bar-date-short">{formatCompactDate(point.date)}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
      <TestedSection {...props} entries={entries} />
      <p className="muted small">{m.footer(known)}</p>
    </div>
  )
}
