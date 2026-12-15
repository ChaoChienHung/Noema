import { useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import { questionSupportsSystemLang } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { toDateString } from '../../shared/srs.ts'
import { dueOf, progressMap, statusOf, type CardStatus } from '../cardStatus.ts'
import { Icon } from '../components/Icon.tsx'
import { CardStatusControl } from '../components/MasteredToggle.tsx'
import type { Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  onChange: () => Promise<void>
}

type Kind = 'symbol' | 'question'

interface Card {
  key: string
  kind: Kind
  item: { itemType: ReviewState['itemType']; itemId: string }
  front: string
  back: string
  state?: ReviewState
  status: CardStatus
  due: boolean
}

const KIND_LABELS: Record<Kind, string> = { symbol: '字母', question: '題目' }
const FILTERS = ['all', 'due', 'learning', 'mastered', 'new'] as const
type Filter = (typeof FILTERS)[number]
const FILTER_LABELS: Record<Filter, string> = { all: '全部', due: '今天到期', learning: '學習中', mastered: '已熟練', new: '還沒學' }

/**
 * 字母與題目卡：學習語言的字母／音標與題目的複習狀態，可以標成已熟練（不進複習）。
 * 單字卡在詞庫裡管理（每個意思旁邊有同樣的狀態與「已熟練」）。
 */
export function CardsView({ graph, progress, settings, onChange }: Props) {
  const { learnLang, systemLang } = settings
  const [today] = useState(() => toDateString(new Date()))
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const cards = useMemo(() => {
    const states = progressMap(progress)
    const make = (kind: Kind, item: Card['item'], front: string, back: string): Card => {
      const key = reviewKey(item)
      const state = states.get(key)
      return { key, kind, item, front, back, state, status: statusOf(state), due: dueOf(state, today) }
    }
    return [
      ...graph.content.symbols
        .filter((s) => s.lang === learnLang)
        .sort((a, b) => a.order - b.order)
        .map((s) => make('symbol', { itemType: 'symbol', itemId: s.id }, s.symbol, Object.values(s.readings).join(' · ') || s.group)),
      ...graph.content.questions
        .filter((q) => q.lang === learnLang && questionSupportsSystemLang(q, systemLang))
        .map((q) => make('question', { itemType: 'question', itemId: q.id }, q.prompt.replace(/\{\{([^{}|]+)[^{}]*\}\}/g, '＿＿'), q.instruction ?? '')),
    ]
  }, [graph, progress, learnLang, systemLang, today])

  const counts = useMemo(
    () => ({
      all: cards.length,
      due: cards.filter((c) => c.due).length,
      learning: cards.filter((c) => c.status === 'learning').length,
      mastered: cards.filter((c) => c.status === 'mastered').length,
      new: cards.filter((c) => c.status === 'new').length,
    }),
    [cards],
  )

  const q = query.trim().toLowerCase()
  const shown = cards.filter(
    (c) =>
      (kind === 'all' || c.kind === kind) &&
      (filter === 'all' || (filter === 'due' ? c.due : c.status === filter)) &&
      (!q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)),
  )

  if (!cards.length) return <p className="muted small">還沒有 {languageName(learnLang)} 的字母或題目。</p>

  return (
    <div className="cards">
      <div className="cards-toolbar">
        <div className="segmented small" role="tablist" aria-label="種類">
          {(['all', 'symbol', 'question'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
              {k === 'all' ? '全部' : KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="搜尋" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <div className="pills" role="radiogroup" aria-label="狀態">
        {FILTERS.map((f) => (
          <button key={f} role="radio" aria-checked={filter === f} className={filter === f ? 'pill active' : 'pill'} onClick={() => setFilter(f)}>
            {FILTER_LABELS[f]}
            <span className="pill-count">{counts[f]}</span>
          </button>
        ))}
      </div>

      <ul className="card-list">
        {shown.map((card) => (
          <li key={card.key} className={`card-row ${card.status}`}>
            <div className="card-main">
              <span className="card-front-text" lang={learnLang}>
                {card.front}
              </span>
              {card.back && (
                <span className="muted small card-back-text" title={card.back}>
                  {card.back}
                </span>
              )}
            </div>
            {kind === 'all' ? <span className="tag">{KIND_LABELS[card.kind]}</span> : <span />}
            <CardStatusControl item={card.item} state={card.state} today={today} onChange={onChange} />
          </li>
        ))}
        {shown.length === 0 && <li className="muted card-row empty">沒有符合的卡。</li>}
      </ul>
    </div>
  )
}
