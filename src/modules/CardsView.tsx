import { useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import { questionSupportsSystemLang } from '../../shared/exercise.ts'
import { definitionIn, type ContentGraph, type Missing, type WordSense } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { isDue, toDateString } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { AddWord } from '../components/AddWord.tsx'
import { FillMissing, MissingBadge } from '../components/FillMissing.tsx'
import { Icon } from '../components/Icon.tsx'
import { senseTitle } from '../senseLabel.ts'
import { isMonolingual, type Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  onChange: () => Promise<void>
  /** 點單字卡打開詞庫裡的那個詞義（定義組與局部圖） */
  onOpenWord: (senseId: string) => void
}

type Kind = 'word' | 'symbol' | 'question'
type Status = 'new' | 'learning' | 'mastered'

interface Card {
  key: string
  kind: Kind
  item: { itemType: ReviewState['itemType']; itemId: string }
  front: string
  back: string
  state?: ReviewState
  status: Status
  due: boolean
  /** 單字卡缺的資料；有的話鎖住，不進複習 */
  missing: Missing[]
  /** 雙語模式下這張單字卡還沒有系統語言的翻譯（選填，不鎖卡，只是待填） */
  needsTranslation?: boolean
  word?: WordSense
}

const KIND_LABELS: Record<Kind, string> = { word: '單字', symbol: '字母', question: '題目' }
const STATUS_LABELS: Record<Status, string> = { new: '還沒學', learning: '學習中', mastered: '已熟練' }
const FILTERS = ['all', 'due', 'learning', 'mastered', 'new', 'locked', 'lockedAi'] as const
type Filter = (typeof FILTERS)[number]
const FILTER_LABELS: Record<Filter, string> = {
  all: '全部',
  due: '今天到期',
  learning: '學習中',
  mastered: '已熟練',
  new: '還沒學',
  locked: '待補',
  lockedAi: 'AI 推薦待補',
}

/** 鎖住的卡依來源分組：AI 一次可能塞進上百張待補的卡，和自己加的分開，才不會淹沒 */
const isAi = (card: Card) => card.word?.sense.source === 'ai'

function nextLabel(card: Card, today: string): string {
  if (card.missing.length) return '補齊後才會複習'
  if (!card.state) return '—'
  if (card.state.mastered) return '不再複習'
  if (card.state.dueDate <= today) return '今天'
  return `${card.state.dueDate}（間隔 ${card.state.intervalDays} 天）`
}

/**
 * 字卡管理：學習語言的所有字卡（單字、字母、題目）與它們的複習狀態。
 * 可以手動標成已熟練（不進複習）；取消時選重新計算或接續原本的進度。也可以新增單字。
 * 單字卡一個詞義一張；背面是系統語言的翻譯（雙語模式、選填）與用系統語言寫的定義。點詞打開詞庫裡的定義組與局部圖。
 * 缺系統語言的定義就鎖住，點「補上」補齊；缺翻譯不鎖，可以點「補翻譯」填上。
 * 「待補」依來源分成自己加的（含內容包）與 AI 推薦的。
 */
export function CardsView({ graph, progress, settings, onChange, onOpenWord }: Props) {
  const { learnLang, systemLang } = settings
  const [today] = useState(() => toDateString(new Date()))
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [confirming, setConfirming] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [filling, setFilling] = useState<string>()
  const [error, setError] = useState<string>()

  const cards = useMemo(() => {
    const states = new Map(progress.map((s) => [reviewKey(s), s]))
    const make = (kind: Kind, item: Card['item'], front: string, back: string, extra: Partial<Card> = {}): Card => {
      const key = reviewKey(item)
      const state = states.get(key)
      const missing = extra.missing ?? []
      return {
        key,
        kind,
        item,
        front,
        back,
        state,
        status: !state ? 'new' : state.mastered ? 'mastered' : 'learning',
        due: state && !missing.length ? isDue(state, today) : false,
        missing,
        needsTranslation: extra.needsTranslation,
        word: extra.word,
      }
    }
    return [
      ...graph.words(learnLang).map((word) => {
        const definition = definitionIn(word, systemLang)
        const translation = isMonolingual(settings)
          ? undefined
          : graph
              .translations(word.sense.id, systemLang)
              .map((w) => w.lexeme.form)
              .join('、')
        return make('word', { itemType: 'sense', itemId: word.sense.id }, senseTitle(graph, word), [translation, definition].filter(Boolean).join(' · '), {
          missing: graph.missing(word.sense.id, systemLang),
          needsTranslation: !isMonolingual(settings) && graph.needsTranslation(word.sense.id, systemLang),
          word,
        })
      }),
      ...graph.content.symbols
        .filter((s) => s.lang === learnLang)
        .sort((a, b) => a.order - b.order)
        .map((s) => make('symbol', { itemType: 'symbol', itemId: s.id }, s.symbol, Object.values(s.readings).join(' · ') || s.group)),
      ...graph.content.questions
        .filter((q) => q.lang === learnLang && questionSupportsSystemLang(q, systemLang))
        .map((q) => make('question', { itemType: 'question', itemId: q.id }, q.prompt.replace(/\{\{([^{}|]+)[^{}]*\}\}/g, '＿＿'), q.instruction ?? '')),
    ]
  }, [graph, progress, learnLang, systemLang, today, settings])

  const counts = useMemo(
    () => ({
      all: cards.length,
      due: cards.filter((c) => c.due).length,
      learning: cards.filter((c) => c.status === 'learning').length,
      mastered: cards.filter((c) => c.status === 'mastered').length,
      new: cards.filter((c) => c.status === 'new').length,
      locked: cards.filter((c) => c.missing.length && !isAi(c)).length,
      lockedAi: cards.filter((c) => c.missing.length && isAi(c)).length,
    }),
    [cards],
  )

  const q = query.trim().toLowerCase()
  const shown = cards.filter(
    (c) =>
      (kind === 'all' || c.kind === kind) &&
      (filter === 'all' ||
        (filter === 'due'
          ? c.due
          : filter === 'locked' || filter === 'lockedAi'
            ? c.missing.length > 0 && isAi(c) === (filter === 'lockedAi')
            : c.status === filter)) &&
      (!q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q)),
  )

  async function setMastered(card: Card, mastered: boolean, restart = false) {
    setBusy(card.key)
    setConfirming(undefined)
    try {
      await api.setMastered(card.item, mastered, restart)
      setError(undefined)
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div className="cards">
      <div className="cards-toolbar">
        <div className="segmented" role="tablist" aria-label="種類">
          {(['all', 'word', 'symbol', 'question'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
              {k === 'all' ? '全部' : KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="搜尋字卡" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <AddWord graph={graph} settings={settings} onChange={onChange} />

      <div className="pills" role="radiogroup" aria-label="狀態">
        {FILTERS.filter((f) => f !== 'lockedAi' || counts.lockedAi > 0).map((f) => (
          <button key={f} role="radio" aria-checked={filter === f} className={filter === f ? 'pill active' : 'pill'} onClick={() => setFilter(f)}>
            {FILTER_LABELS[f]}
            <span className="pill-count">{counts[f]}</span>
          </button>
        ))}
      </div>

      {error && <p className="error-text">{error}</p>}

      {cards.length === 0 ? (
        <p className="muted">還沒有 {languageName(learnLang)} 的字卡。在學習路線上練習，或用上面的「新增單字」。</p>
      ) : (
        <ul className="card-list">
          {shown.map((card) => (
            <li key={card.key} className={`card-row ${card.status}${card.missing.length ? ' locked' : ''}`}>
              <div className="card-main">
                {card.word ? (
                  <button className="link card-front-text" lang={learnLang} title="打開定義組與局部圖" onClick={() => onOpenWord(card.word!.sense.id)}>
                    {card.front}
                  </button>
                ) : (
                  <span className="card-front-text" lang={learnLang}>
                    {card.front}
                  </span>
                )}
                {card.missing.length ? (
                  <span className="row">
                    <MissingBadge missing={card.missing} settings={settings} />
                    <button className="link small" onClick={() => setFilling(filling === card.key ? undefined : card.key)}>
                      補上
                    </button>
                  </span>
                ) : (
                  <span className="row">
                    {card.back && (
                      <span className="muted small" lang={systemLang}>
                        {card.back}
                      </span>
                    )}
                    {card.needsTranslation && (
                      <button className="link small" onClick={() => setFilling(filling === card.key ? undefined : card.key)}>
                        補{languageName(systemLang)}翻譯
                      </button>
                    )}
                  </span>
                )}
              </div>
              <span className="tag">{KIND_LABELS[card.kind]}</span>
              <div className="card-schedule">
                <span className={`status-dot ${card.status}`}>{STATUS_LABELS[card.status]}</span>
                <span className="muted small">{nextLabel(card, today)}</span>
              </div>
              <label className="mastered-toggle">
                <input
                  type="checkbox"
                  checked={card.status === 'mastered'}
                  disabled={busy === card.key}
                  onChange={(e) => {
                    if (e.target.checked) void setMastered(card, true)
                    else setConfirming(card.key)
                  }}
                />
                已熟練
              </label>
              {filling === card.key && card.word && (
                <div className="card-confirm">
                  <FillMissing
                    graph={graph}
                    word={card.word}
                    settings={settings}
                    onChange={onChange}
                    onDone={() => setFilling(undefined)}
                  />
                </div>
              )}
              {confirming === card.key && (
                <div className="card-confirm" role="dialog" aria-label="回到複習">
                  <p className="small">回到複習：要從頭重新計算，還是接續原本的進度？</p>
                  <div className="row">
                    <button className="primary" onClick={() => void setMastered(card, false, false)}>
                      接續原本進度
                    </button>
                    <button onClick={() => void setMastered(card, false, true)}>重新計算</button>
                    <button className="link" onClick={() => setConfirming(undefined)}>
                      取消
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
          {shown.length === 0 && <li className="muted card-row empty">沒有符合的字卡。</li>}
        </ul>
      )}
    </div>
  )
}

