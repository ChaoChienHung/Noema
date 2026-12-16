import { useMemo, useState } from 'react'
import { definitionIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { toDateString } from '../../shared/srs.ts'
import { dueOf, progressMap, senseKey, statusOf, type CardStatus } from '../cardStatus.ts'
import { EnrichPanel } from '../components/EnrichPanel.tsx'
import { AddWord } from '../components/AddWord.tsx'
import { MissingBadge } from '../components/FillMissing.tsx'
import { Icon } from '../components/Icon.tsx'
import { Select } from '../components/Select.tsx'
import { WordDetail } from '../components/WordDetail.tsx'
import { senseGloss } from '../senseLabel.ts'
import { needsDefinition, type Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  /** 從其他頁或局部圖跳過來時要打開的詞義 */
  focus?: { senseId: string; nonce: number }
  onOpenPacks: () => void
  onChange: () => Promise<void>
}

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

/** 一個詞義（一張單字卡）的狀態 */
interface SenseInfo {
  status: CardStatus
  due: boolean
  locked: boolean
  ai: boolean
}

const matches = (info: SenseInfo, filter: Filter) =>
  filter === 'all' ||
  (filter === 'due'
    ? info.due
    : filter === 'locked' || filter === 'lockedAi'
      ? info.locked && info.ai === (filter === 'lockedAi')
      : !info.locked && info.status === filter)

/**
 * 詞庫（也是單字卡的管理頁）：上面是新增單字；左邊是詞的列表，可依複習狀態篩選；
 * 右邊是選中的詞，依意思分組，每個意思是一張單字卡，有複習狀態、「已熟練」、關係與局部圖。手機上一次只顯示一邊。
 * 預設只列學習語言的詞；可以切到所有語言，找翻譯或其他語言的詞。
 * 「待補」依來源分成自己加的（含內容包）與 AI 推薦的：AI 一次可能塞進上百張待補的卡，分開才不會淹沒。
 */
export function WordsView({ graph, progress, settings, focus, onOpenPacks, onChange }: Props) {
  const { learnLang, systemLang } = settings
  const [today] = useState(() => toDateString(new Date()))
  const [query, setQuery] = useState('')
  const [allLangs, setAllLangs] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<{ lexemeId: string; senseId?: string }>()
  const [focusSeen, setFocusSeen] = useState<number>()

  // 外面要求打開某個詞義時（每次 nonce 不同），切過去
  if (focus && focus.nonce !== focusSeen) {
    setFocusSeen(focus.nonce)
    const sense = graph.sense(focus.senseId)
    if (sense) {
      setSelected({ lexemeId: sense.lexemeId, senseId: sense.id })
      if (graph.lexeme(sense.lexemeId)?.lang !== learnLang) setAllLangs(true)
    }
  }

  const { lexemes } = graph.content
  // 有任何一個詞義缺系統語言定義的詞。系統語言（母語）的詞只是翻譯、不是要學的卡，不算待補（單語模式除外）
  const missingIds = useMemo(
    () =>
      new Set(
        lexemes
          .filter((l) => needsDefinition(l.lang, settings) && graph.sensesOf(l.id).some((s) => graph.missing(s.id, systemLang).length))
          .map((l) => l.id),
      ),
    [lexemes, graph, systemLang, settings],
  )
  const inLang = useMemo(() => lexemes.filter((l) => allLangs || l.lang === learnLang), [lexemes, allLangs, learnLang])

  // 每個詞的各個意思（單字卡）的狀態；只有要學的詞（需要定義的語言）才是卡
  const infos = useMemo(() => {
    const states = progressMap(progress)
    const map = new Map<string, SenseInfo[]>()
    for (const l of lexemes) {
      if (!needsDefinition(l.lang, settings)) continue
      map.set(
        l.id,
        graph.sensesOf(l.id).map((sense) => {
          const state = states.get(senseKey(sense.id))
          const locked = graph.missing(sense.id, systemLang).length > 0
          return { status: statusOf(state), due: dueOf(state, today, locked), locked, ai: sense.source === 'ai' }
        }),
      )
    }
    return map
  }, [lexemes, graph, progress, settings, systemLang, today])
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f, inLang.filter((l) => f === 'all' || infos.get(l.id)?.some((i) => matches(i, f))).length])) as Record<Filter, number>,
    [inLang, infos],
  )

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return inLang.filter(
      (l) =>
        (filter === 'all' || !!infos.get(l.id)?.some((i) => matches(i, filter))) &&
        (!q ||
          l.form.toLowerCase().includes(q) ||
          l.tags.some((t) => t.toLowerCase().includes(q)) ||
          graph.sensesOf(l.id).some((sense) => definitionIn({ lexeme: l, sense }, systemLang)?.toLowerCase().includes(q))),
    )
  }, [inLang, graph, query, filter, infos, systemLang])

  const current = (selected && graph.lexeme(selected.lexemeId)) || list[0]

  const addWord = (
    <>
      <AddWord graph={graph} settings={settings} onChange={onChange} />
      <EnrichPanel graph={graph} settings={settings} onChange={onChange} />
    </>
  )

  if (!lexemes.length) {
    return (
      <div className="words-page">
        {addWord}
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="graph" size={28} />
          </span>
          <h2>還沒有任何詞</h2>
          <p className="muted">用上面的「新增單字」加第一個詞，或載入範例內容包。</p>
          <button className="primary" onClick={onOpenPacks}>
            挑選內容包
          </button>
        </div>
      </div>
    )
  }

  const glossOf = (lexemeId: string) => {
    const lexeme = graph.lexeme(lexemeId)!
    return graph
      .sensesOf(lexemeId)
      .map(
        (sense) =>
          senseGloss(graph, { lexeme, sense }, settings) ||
          // 系統語言的翻譯詞沒有定義：列出它是哪些詞的翻譯
          graph
            .translations(sense.id)
            .map((t) => t.lexeme.form)
            .join('、'),
      )
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <div className="words-page">
    {addWord}
    <div className={selected ? 'words-layout has-selection' : 'words-layout'}>
      <aside className="word-list">
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="搜尋詞、定義或標籤" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="segmented small lang-switch" role="tablist" aria-label="語言">
          <button role="tab" aria-selected={!allLangs} className={!allLangs ? 'active' : ''} onClick={() => setAllLangs(false)}>
            {languageName(learnLang)}
          </button>
          <button role="tab" aria-selected={allLangs} className={allLangs ? 'active' : ''} onClick={() => setAllLangs(true)}>
            所有語言
          </button>
        </div>
        <div className="list-meta">
          <span className="muted small">{list.length} 個詞</span>
          <Select
            className="status-filter"
            ariaLabel="依複習狀態篩選"
            value={filter}
            options={FILTERS.filter((f) => f === 'all' || f === filter || counts[f] > 0).map((f) => ({
              value: f,
              label: FILTER_LABELS[f],
              hint: String(counts[f]),
            }))}
            onChange={(v) => setFilter(v as Filter)}
          />
        </div>
        <ul>
          {list.map((l) => (
            <li key={l.id}>
              <button
                className={l.id === current?.id ? 'word-item active' : 'word-item'}
                onClick={() => setSelected({ lexemeId: l.id })}
              >
                <span className="word-title" lang={l.lang}>
                  <StatusDot infos={infos.get(l.id)} />
                  {l.form}
                  {allLangs && l.lang !== learnLang && <span className="word-subtitle">{languageName(l.lang)}</span>}
                </span>
                {missingIds.has(l.id) ? (
                  <MissingBadge missing={['definition']} settings={settings} />
                ) : (
                  <span className="word-gloss">{glossOf(l.id)}</span>
                )}
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="muted small">沒有符合的詞。</li>}
        </ul>
      </aside>
      {current && (
        <section className="word-view">
          <button className="back-button" onClick={() => setSelected(undefined)}>
            <Icon name="back" size={16} /> 所有詞
          </button>
          <WordDetail
            key={current.id}
            graph={graph}
            lexeme={current}
            settings={settings}
            focusSenseId={selected?.lexemeId === current.id ? selected.senseId : undefined}
            onNavigate={(senseId) => {
              const sense = graph.sense(senseId)
              if (!sense) return
              if (graph.lexeme(sense.lexemeId)?.lang !== learnLang) setAllLangs(true)
              setSelected({ lexemeId: sense.lexemeId, senseId })
            }}
            onChange={onChange}
            progress={progress}
            today={today}
          />
        </section>
      )}
    </div>
    </div>
  )
}

/** 清單上的小圓點：有到期的卡（主色）、有在學的（橘）、全部已熟練（綠）；還沒學或不是卡就不畫。 */
function StatusDot({ infos }: { infos?: SenseInfo[] }) {
  if (!infos?.length) return null
  const kind = infos.some((i) => i.due)
    ? 'due'
    : infos.some((i) => !i.locked && i.status === 'learning')
      ? 'learning'
      : infos.every((i) => i.status === 'mastered')
        ? 'mastered'
        : undefined
  if (!kind) return null
  const label = { due: '有到期的卡', learning: '學習中', mastered: '已熟練' }[kind]
  return <span className={`list-dot ${kind}`} title={label} aria-label={label} />
}
