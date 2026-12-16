import { useCallback, useEffect, useMemo, useState } from 'react'
import { definitionIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { toDateString } from '../../shared/srs.ts'
import { senseCardState, type CardState, type LockReason } from '../../shared/cardState.ts'
import { dueOf, progressMap, senseKey } from '../cardStatus.ts'
import { EnrichPanel } from '../components/EnrichPanel.tsx'
import { api } from '../api.ts'
import { AddWord } from '../components/AddWord.tsx'
import { MissingBadge } from '../components/FillMissing.tsx'
import { Icon } from '../components/Icon.tsx'
import { Select } from '../components/Select.tsx'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { BookmarkTrail } from '../components/BookmarkTrail.tsx'
import { follow, jumpTo, startTrail, type Bookmark, type Trail } from '../bookmarks.ts'
import { contentLangs } from '../langs.ts'
import { WordDetail } from '../components/WordDetail.tsx'
import { senseGloss } from '../senseLabel.ts'
import type { Settings, UpdateSettings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  /** 記住新增卡片、補充用法時選的語言 */
  updateSettings: UpdateSettings
  /** 從其他頁或局部圖跳過來時要打開的詞義 */
  focus?: { senseId: string; nonce: number }
  onOpenPacks: () => void
  onChange: () => Promise<void>
  /** 頁首右上角的按鈕位置（新增單字） */
  actionsSlot?: HTMLElement | null
}

/** 卡庫的分頁：全部＋四個卡片狀態，依 已鎖定 → 就緒 → 學習中 → 已熟練 排（見 shared/cardState.ts） */
const TABS = ['all', 'locked', 'ready', 'learning', 'mastered'] as const
type Tab = (typeof TABS)[number]
const TAB_LABELS: Record<Tab, string> = { all: '全部', locked: '已鎖定', ready: '就緒', learning: '學習中', mastered: '已熟練' }

/** 分頁內的細分 */
const SUBS = {
  all: ['all'],
  locked: ['all', 'missing', 'paused', 'ai', 'translation'],
  ready: ['all', 'ai'],
  learning: ['all', 'due'],
  mastered: ['all'],
} as const
type Sub = (typeof SUBS)[Tab][number]
const SUB_LABELS: Record<Sub, string> = { all: '全部', due: '今天到期', missing: '缺資料', paused: '鎖回去的', ai: 'AI 產生', translation: '翻譯詞' }

/** 一個詞義（一張單字卡）的狀態 */
interface SenseInfo {
  senseId: string
  status: CardState
  reason?: LockReason
  due: boolean
  ai: boolean
  /** 只是別的詞的翻譯：沒有定義、有翻譯關係 */
  translation: boolean
}

const matches = (info: SenseInfo, tab: Tab, sub: Sub) => {
  if (tab !== 'all' && info.status !== tab) return false
  switch (sub) {
    case 'all':
      return true
    case 'due':
      return info.due
    case 'paused':
    case 'missing':
      return info.reason === sub
    case 'ai':
      return info.ai
    case 'translation':
      return info.translation
  }
}

/**
 * 卡庫：所有詞義都是卡，各自是已鎖定／就緒／學習中／已熟練（docs/design/card-library-design.md）。
 * 頁首右上角是新增單字與補充用法；左邊是詞的列表，分頁（全部＋四個狀態）與分頁內的細分，就緒分頁可以一次全部加入複習；
 * 右邊是選中的詞，依意思分組，每個意思是一張單字卡，有複習狀態、「已熟練」、關係與局部圖。手機上一次只顯示一邊。
 * 預設只列語言篩選選到的語言的詞；可以切到所有語言，找翻譯或其他語言的詞。
 * 已鎖定可以再分成缺資料、鎖回去的、AI 產生、翻譯詞：AI 或內容包一次可能塞進上百張卡，分開才不會淹沒。
 */
export function WordsView({ graph, progress, settings, updateSettings, focus, onOpenPacks, onChange, actionsSlot }: Props) {
  const { langs, systemLang } = settings
  const inFilter = (lang?: string) => !!lang && langs.includes(lang)
  const available = useMemo(() => contentLangs(graph.content), [graph])
  const [today] = useState(() => toDateString(new Date()))
  const [query, setQuery] = useState('')
  const [allLangs, setAllLangs] = useState(false)
  const [tab, setTab] = useState<Tab>('all')
  const [sub, setSub] = useState<Sub>('all')
  // 書籤棧：最後一個是正在看的卡（從清單選＝從頭開始，點卡片裡的連結＝往下一層）
  const [trail, setTrail] = useState<Trail>([])
  const selected = trail.length ? trail[trail.length - 1] : undefined
  const setSelected = (at?: Bookmark) => setTrail(at ? startTrail(at) : [])
  const [focusSeen, setFocusSeen] = useState<number>()
  // 從新增表單的推薦「查看」一個詞：詞的內容在表單下方，畫面更新後捲過去（表單內容保留，捲回來可以繼續填）
  const [scrollToDetail, setScrollToDetail] = useState(0)
  useEffect(() => {
    if (scrollToDetail) document.querySelector('.word-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [scrollToDetail])

  // 外面要求打開某個詞義時（每次 nonce 不同），切過去
  if (focus && focus.nonce !== focusSeen) {
    setFocusSeen(focus.nonce)
    const sense = graph.sense(focus.senseId)
    if (sense) {
      setSelected({ lexemeId: sense.lexemeId, senseId: sense.id })
      if (!inFilter(graph.lexeme(sense.lexemeId)?.lang)) setAllLangs(true)
    }
  }

  const { lexemes } = graph.content
  // 有任何一個詞義缺系統語言定義的詞
  const missingIds = useMemo(
    () => new Set(lexemes.filter((l) => graph.sensesOf(l.id).some((s) => graph.missing(s.id, systemLang).length)).map((l) => l.id)),
    [lexemes, graph, systemLang],
  )
  const inLang = useMemo(() => lexemes.filter((l) => allLangs || langs.includes(l.lang)), [lexemes, allLangs, langs])

  // 每個詞的各個意思（單字卡）的狀態
  const infos = useMemo(() => {
    const states = progressMap(progress)
    const map = new Map<string, SenseInfo[]>()
    for (const l of lexemes) {
      map.set(
        l.id,
        graph.sensesOf(l.id).map((sense) => {
          const state = states.get(senseKey(sense.id))
          const missing = graph.missing(sense.id, systemLang).length > 0
          const card = senseCardState(state, missing)
          return {
            ...card,
            senseId: sense.id,
            due: card.status === 'learning' && dueOf(state, today),
            ai: sense.source === 'ai',
            translation: !sense.definition && !sense.definitionTranslations && graph.translations(sense.id).length > 0,
          }
        }),
      )
    }
    return map
  }, [lexemes, graph, progress, systemLang, today])
  const has = useCallback(
    (l: { id: string }, t: Tab, s: Sub) => (t === 'all' && s === 'all') || !!infos.get(l.id)?.some((i) => matches(i, t, s)),
    [infos],
  )
  const tabCounts = useMemo(
    () => Object.fromEntries(TABS.map((t) => [t, inLang.filter((l) => has(l, t, 'all')).length])) as Record<Tab, number>,
    [inLang, has],
  )
  const subCounts = Object.fromEntries(SUBS[tab].map((s) => [s, inLang.filter((l) => has(l, tab, s)).length])) as Record<Sub, number>

  const [starting, setStarting] = useState(false)

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return inLang.filter(
      (l) =>
        has(l, tab, sub) &&
        (!q ||
          l.form.toLowerCase().includes(q) ||
          l.tags.some((t) => t.toLowerCase().includes(q)) ||
          graph.sensesOf(l.id).some((sense) => definitionIn({ lexeme: l, sense }, systemLang)?.toLowerCase().includes(q))),
    )
  }, [inLang, graph, query, tab, sub, has, systemLang])

  const current = (selected && graph.lexeme(selected.lexemeId)) || list[0]
  // 「就緒」分頁：這份清單裡所有就緒的卡，一次加入複習
  const readyIds = tab === 'ready' ? list.flatMap((l) => (infos.get(l.id) ?? []).filter((i) => matches(i, 'ready', sub)).map((i) => i.senseId)) : []
  async function startAll() {
    setStarting(true)
    try {
      await api.startReview(readyIds.map((itemId) => ({ itemType: 'sense' as const, itemId })))
      await onChange()
    } finally {
      setStarting(false)
    }
  }

  const addWord = (
    <>
      <AddWord
        graph={graph}
        progress={progress}
        settings={settings}
        actionsSlot={actionsSlot}
        onCardLang={(lastLang) => updateSettings({ lastLang })}
        onChange={onChange}
        onOpenWord={(lexemeId) => {
          setSelected({ lexemeId })
          if (!inFilter(graph.lexeme(lexemeId)?.lang)) setAllLangs(true)
          setQuery('')
          setTab('all')
          setSub('all')
          setScrollToDetail((n) => n + 1)
        }}
      />
      <EnrichPanel graph={graph} settings={settings} updateSettings={updateSettings} onChange={onChange} actionsSlot={actionsSlot} />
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
        {available.length > 1 && (
          <FilterPicker
            label="語言"
            options={available.map((l) => ({ value: l, label: languageName(l) }))}
            selected={langs}
            onChange={(next) => {
              setAllLangs(false)
              updateSettings({ langs: next })
            }}
            onSelectAll={() => {
              setAllLangs(false)
              updateSettings({ langs: undefined })
            }}
          />
        )}
        {allLangs && (
          <p className="muted small lang-escape">
            正在看所有語言的詞（從翻譯或局部圖跳過來）。
            <button type="button" className="link small" onClick={() => setAllLangs(false)}>
              回到語言篩選
            </button>
          </p>
        )}
        <div className="segmented small card-tabs" role="tablist" aria-label="卡片狀態">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? 'active' : ''}
              onClick={() => {
                setTab(t)
                setSub('all')
              }}
            >
              {TAB_LABELS[t]}
              <span className="count">{tabCounts[t]}</span>
            </button>
          ))}
        </div>
        <div className="list-meta">
          <span className="muted small">{list.length} 個詞</span>
          {SUBS[tab].length > 1 && (
            <Select
              className="status-filter"
              ariaLabel="細分"
              value={sub}
              options={SUBS[tab].filter((s) => s === 'all' || s === sub || subCounts[s] > 0).map((s) => ({
                value: s,
                label: SUB_LABELS[s],
                hint: String(subCounts[s]),
              }))}
              onChange={(v) => setSub(v as Sub)}
            />
          )}
        </div>
        {tab === 'ready' && readyIds.length > 0 && (
          <div className="list-bulk">
            <span className="muted small">{readyIds.length} 張卡資料齊了，還沒加入複習</span>
            <button type="button" className="primary small" disabled={starting} onClick={() => void startAll()}>
              {starting ? '加入中…' : '全部加入複習'}
            </button>
          </div>
        )}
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
                  {(allLangs || langs.length > 1) && l.lang !== systemLang && <span className="word-subtitle">{languageName(l.lang)}</span>}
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
          <BookmarkTrail graph={graph} trail={trail} onJump={(i) => setTrail(jumpTo(trail, i))} />
          <WordDetail
            key={`${current.id}:${selected?.senseId ?? ''}`}
            graph={graph}
            lexeme={current}
            settings={settings}
            focusSenseId={selected?.lexemeId === current.id ? selected.senseId : undefined}
            onNavigate={(senseId) => {
              const sense = graph.sense(senseId)
              if (!sense) return
              if (!inFilter(graph.lexeme(sense.lexemeId)?.lang)) setAllLangs(true)
              // 還沒選詞時（預設顯示清單第一個），它就是第一個書籤
              setTrail(follow(trail.length ? trail : startTrail({ lexemeId: current.id }), { lexemeId: sense.lexemeId, senseId }))
            }}
            onMerged={(targetId) => setSelected({ lexemeId: targetId })}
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

/** 清單上的小圓點：有到期的卡（主色）、有在學的（橘）、全部已熟練（綠）、有就緒的（空心圈）；已鎖定不畫。 */
function StatusDot({ infos }: { infos?: SenseInfo[] }) {
  if (!infos?.length) return null
  const kind = infos.some((i) => i.due)
    ? 'due'
    : infos.some((i) => i.status === 'learning')
      ? 'learning'
      : infos.every((i) => i.status === 'mastered')
        ? 'mastered'
        : infos.some((i) => i.status === 'ready')
          ? 'ready'
          : undefined
  if (!kind) return null
  const label = { due: '有到期的卡', learning: '學習中', mastered: '已熟練', ready: '就緒' }[kind]
  return <span className={`list-dot ${kind}`} title={label} aria-label={label} />
}
