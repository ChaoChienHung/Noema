import { useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import { languageName } from '../../shared/languages.ts'
import { questionHint, questionSupportsSystemLang } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import type { ReviewState } from '../../shared/model.ts'
import { toDateString } from '../../shared/srs.ts'
import { dueOf, isMastered, progressMap, statusOf, type CardStatus } from '../cardStatus.ts'
import { symbolCardState, type CardState } from '../../shared/cardState.ts'
import { Icon } from '../components/Icon.tsx'
import { CardStatusControl } from '../components/CardStatusControl.tsx'
import type { Settings } from '../settings.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    kinds: { symbol: '字母', question: '題目' } as Record<Kind, string>,
    filters: { all: '全部', due: '今天到期', reviewing: '複習中', mastered: '已熟練', new: '還沒學', archived: '封存', locked: '已鎖定' } as Record<Filter, string>,
    missing: (lang: string) => `缺${lang}的說明`,
    empty: '還沒有字母或題目。',
    kind: '種類',
    all: '全部',
    search: '搜尋',
    state: '狀態',
    none: '沒有符合的卡。',
  },
  en: {
    kinds: { symbol: 'Letters', question: 'Questions' } as Record<Kind, string>,
    filters: { all: 'All', due: 'Due today', reviewing: 'Reviewing', mastered: 'Mastered', new: 'New', archived: 'Archived', locked: 'Locked' } as Record<Filter, string>,
    missing: (lang: string) => `Missing ${lang} text`,
    empty: 'No letters or questions yet.',
    kind: 'Kind',
    all: 'All',
    search: 'Search',
    state: 'State',
    none: 'No matching cards.',
  },
})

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
  /** 字母卡是單字卡的狀態（封存／複習中）；題目卡是 還沒學／複習中／封存，缺說明文字時是已鎖定 */
  status: CardStatus | CardState
  due: boolean
}

const FILTERS = ['all', 'due', 'reviewing', 'mastered', 'new', 'archived', 'locked'] as const
type Filter = (typeof FILTERS)[number]

/**
 * 字母與題目卡：語言篩選選到的語言的字母／音標與題目。字母卡和單字卡一樣要加入複習才會出（封存 → 複習中）；
 * 題目卡沒有進度也會出（還沒學），可以封存（不進複習，排程保留）。「已熟練」是熟練度 6 的篩選，不是狀態。
 * 單字卡在卡庫裡管理（每個意思旁邊有同樣的狀態與熟練度）。
 */
export function CardsView({ graph, progress, settings, onChange }: Props) {
  const m = useMessages(M)
  const KIND_LABELS = m.kinds
  const FILTER_LABELS = m.filters
  const { langs, systemLang } = settings
  const [today] = useState(() => toDateString(new Date()))
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const cards = useMemo(() => {
    const states = progressMap(progress)
    const make = (kind: Kind, item: Card['item'], front: string, back: string, missing = false): Card => {
      const key = reviewKey(item)
      const state = states.get(key)
      // 題目缺目前系統語言的說明文字時和缺定義的卡一樣是已鎖定
      const status = kind === 'symbol' ? symbolCardState(state) : missing ? 'locked' : statusOf(state)
      return { key, kind, item, front, back, state, status, due: status !== 'locked' && dueOf(state, today) }
    }
    return [
      ...graph.content.symbols
        .filter((s) => langs.includes(s.lang))
        .sort((a, b) => a.order - b.order)
        .map((s) => make('symbol', { itemType: 'symbol', itemId: s.id }, s.symbol, Object.values(s.readings).join(' · ') || s.group)),
      ...graph.content.questions
        .filter((q) => langs.includes(q.lang))
        .map((q) =>
          make(
            'question',
            { itemType: 'question', itemId: q.id },
            q.prompt.replace(/\{\{([^{}|]+)[^{}]*\}\}/g, '＿＿'),
            questionSupportsSystemLang(q, systemLang) ? (questionHint(q, systemLang) ?? '') : m.missing(languageName(systemLang)),
            !questionSupportsSystemLang(q, systemLang),
          ),
        ),
    ]
  }, [graph, progress, langs, systemLang, today, m])

  const counts = useMemo(
    () => ({
      all: cards.length,
      due: cards.filter((c) => c.due).length,
      reviewing: cards.filter((c) => c.status === 'reviewing').length,
      mastered: cards.filter((c) => c.status === 'reviewing' && isMastered(c.state)).length,
      new: cards.filter((c) => c.status === 'new').length,
      archived: cards.filter((c) => c.status === 'archived').length,
      locked: cards.filter((c) => c.status === 'locked').length,
    }),
    [cards],
  )

  const q = query.trim().toLowerCase()
  const shown = cards.filter(
    (c) =>
      (kind === 'all' || c.kind === kind) &&
      (filter === 'all' || (filter === 'due' ? c.due : filter === 'mastered' ? c.status === 'reviewing' && isMastered(c.state) : c.status === filter)) &&
      (!q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)),
  )

  if (!cards.length) return <p className="muted small">{m.empty}</p>

  return (
    <div className="cards">
      <div className="cards-toolbar">
        <div className="segmented small" role="tablist" aria-label={m.kind}>
          {(['all', 'symbol', 'question'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
              {k === 'all' ? m.all : KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder={m.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <div className="pills" role="radiogroup" aria-label={m.state}>
        {FILTERS.filter((f) => f === 'all' || counts[f] > 0 || filter === f).map((f) => (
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
              <span className="card-front-text">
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
        {shown.length === 0 && <li className="muted card-row empty">{m.none}</li>}
      </ul>
    </div>
  )
}
