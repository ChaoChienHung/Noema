import { useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { isDue, toDateString } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { IssueList } from '../components/IssueList.tsx'
import type { Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  onChange: () => Promise<void>
}

type Kind = 'word' | 'symbol' | 'question'
type Status = 'new' | 'learning' | 'mastered'

interface Card {
  key: string
  kind: Kind
  item: { itemType: ReviewState['itemType']; itemId: string; lang?: string }
  front: string
  back: string
  state?: ReviewState
  status: Status
  due: boolean
}

const KIND_LABELS: Record<Kind, string> = { word: '單字', symbol: '字母', question: '題目' }
const STATUS_LABELS: Record<Status, string> = { new: '還沒學', learning: '學習中', mastered: '已熟練' }
const FILTERS = ['all', 'due', 'learning', 'mastered', 'new'] as const
type Filter = (typeof FILTERS)[number]
const FILTER_LABELS: Record<Filter, string> = { all: '全部', due: '今天到期', learning: '學習中', mastered: '已熟練', new: '還沒學' }

function nextLabel(card: Card, today: string): string {
  if (!card.state) return '—'
  if (card.state.mastered) return '不再複習'
  if (card.state.dueDate <= today) return '今天'
  return `${card.state.dueDate}（間隔 ${card.state.intervalDays} 天）`
}

/**
 * 字卡管理：學習語言的所有字卡（單字、字母、題目）與它們的複習狀態。
 * 可以手動標成已熟練（不進複習）；取消時選重新計算或接續原本的進度。也可以新增單字。
 */
export function CardsView({ graph, progress, settings, onChange }: Props) {
  const { learnLang, systemLang } = settings
  const [today] = useState(() => toDateString(new Date()))
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [confirming, setConfirming] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()

  const cards = useMemo(() => {
    const states = new Map(progress.map((s) => [reviewKey(s), s]))
    const make = (kind: Kind, item: Card['item'], front: string, back: string): Card => {
      const key = reviewKey(item)
      const state = states.get(key)
      return {
        key,
        kind,
        item,
        front,
        back,
        state,
        status: !state ? 'new' : state.mastered ? 'mastered' : 'learning',
        due: state ? isDue(state, today) : false,
      }
    }
    return [
      ...graph.reviewableConcepts(learnLang).map((c) => {
        const words = graph.wordsFor(c.id, learnLang).map((w) => w.lexeme.form)
        const meaning =
          systemLang === learnLang
            ? c.gloss
            : graph
                .wordsFor(c.id, systemLang)
                .map((w) => w.lexeme.form)
                .join('、') || c.gloss
        return make('word', { itemType: 'concept', itemId: c.id, lang: learnLang }, words.join(' / '), meaning)
      }),
      ...graph.content.symbols
        .filter((s) => s.lang === learnLang)
        .sort((a, b) => a.order - b.order)
        .map((s) => make('symbol', { itemType: 'symbol', itemId: s.id }, s.symbol, Object.values(s.readings).join(' · ') || s.group)),
      ...graph.content.questions
        .filter((q) => q.lang === learnLang)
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

      <AddWord settings={settings} onChange={onChange} />

      <div className="pills" role="radiogroup" aria-label="狀態">
        {FILTERS.map((f) => (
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
            <li key={card.key} className={`card-row ${card.status}`}>
              <div className="card-main">
                <span className="card-front-text" lang={learnLang}>
                  {card.front}
                </span>
                {card.back && <span className="muted small">{card.back}</span>}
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

/** 新增單字：建立概念、學習語言的詞與詞義，走一般的匯入流程（驗證、合併、參照檢查）。 */
function AddWord({ settings, onChange }: { settings: Settings; onChange: () => Promise<void> }) {
  const { learnLang, systemLang } = settings
  const [form, setForm] = useState('')
  const [pronunciation, setPronunciation] = useState('')
  const [meaning, setMeaning] = useState('')
  const [example, setExample] = useState('')
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.trim() || !meaning.trim()) return
    const conceptId = `concept.user.${crypto.randomUUID()}`
    const lexeme = (lang: string, text: string, extra: object = {}) => ({
      id: `lex.${lang}.${crypto.randomUUID()}`,
      lang,
      form: text.trim(),
      ...extra,
    })
    const word = lexeme(learnLang, form, pronunciation.trim() ? { pronunciation: pronunciation.trim() } : {})
    const lexemes = [word]
    const senses = [
      {
        id: `sense.${crypto.randomUUID()}`,
        lexemeId: word.id,
        conceptId,
        examples: example.trim() ? [{ text: example.trim() }] : [],
      },
    ]
    if (systemLang !== learnLang) {
      const translation = lexeme(systemLang, meaning)
      lexemes.push(translation)
      senses.push({ id: `sense.${crypto.randomUUID()}`, lexemeId: translation.id, conceptId, examples: [] })
    }
    try {
      await api.importContent({
        format: 'noema',
        version: 1,
        concepts: [{ id: conceptId, gloss: meaning.trim(), tags: ['my-words'] }],
        lexemes,
        senses,
      })
      setMessage(`已新增「${form.trim()}」`)
      setIssues([])
      setForm('')
      setPronunciation('')
      setMeaning('')
      setExample('')
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    }
  }

  return (
    <details className="panel add-word">
      <summary>新增單字</summary>
      <form className="add-word-form" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field-label">{languageName(learnLang)}</span>
          <input lang={learnLang} required value={form} onChange={(e) => setForm(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">讀音（選填）</span>
          <input value={pronunciation} onChange={(e) => setPronunciation(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">意思（{languageName(systemLang)}）</span>
          <input lang={systemLang} required value={meaning} onChange={(e) => setMeaning(e.target.value)} />
        </label>
        <label className="field wide">
          <span className="field-label">例句（選填）</span>
          <input lang={learnLang} value={example} onChange={(e) => setExample(e.target.value)} />
        </label>
        <button className="primary" type="submit">
          加入字卡
        </button>
      </form>
      {message && <p className="message">{message}</p>}
      <IssueList issues={issues} />
    </details>
  )
}
