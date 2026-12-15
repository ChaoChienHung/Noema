import { useMemo, useState } from 'react'
import { definitionIn, type ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { MissingBadge } from '../components/FillMissing.tsx'
import { Icon } from '../components/Icon.tsx'
import { WordDetail } from '../components/WordDetail.tsx'
import { senseGloss } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  settings: Settings
  /** 從字卡頁或局部圖跳過來時要打開的詞義 */
  focus?: { senseId: string; nonce: number }
  onOpenPacks: () => void
  onChange: () => Promise<void>
}

/**
 * 詞庫：左邊是詞的列表，右邊是選中的詞，依意思分組、每組一張局部圖。手機上一次只顯示一邊。
 * 預設只列學習語言的詞；可以切到所有語言，找翻譯或其他語言的詞。
 */
export function WordsView({ graph, settings, focus, onOpenPacks, onChange }: Props) {
  const { learnLang, systemLang } = settings
  const [query, setQuery] = useState('')
  const [allLangs, setAllLangs] = useState(false)
  const [onlyMissing, setOnlyMissing] = useState(false)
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
  // 有任何一個詞義缺系統語言定義的詞
  const missingIds = useMemo(
    () => new Set(lexemes.filter((l) => graph.sensesOf(l.id).some((s) => graph.missing(s.id, systemLang).length)).map((l) => l.id)),
    [lexemes, graph, systemLang],
  )
  const inLang = useMemo(() => lexemes.filter((l) => allLangs || l.lang === learnLang), [lexemes, allLangs, learnLang])
  const missingCount = inLang.filter((l) => missingIds.has(l.id)).length

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return inLang.filter(
      (l) =>
        (!onlyMissing || missingIds.has(l.id)) &&
        (!q ||
          l.form.toLowerCase().includes(q) ||
          l.tags.some((t) => t.toLowerCase().includes(q)) ||
          graph.sensesOf(l.id).some((sense) => definitionIn({ lexeme: l, sense }, systemLang)?.toLowerCase().includes(q))),
    )
  }, [inLang, graph, query, onlyMissing, missingIds, systemLang])

  const current = (selected && graph.lexeme(selected.lexemeId)) || list[0]

  if (!lexemes.length) {
    return (
      <div className="empty-state">
        <span className="empty-icon">
          <Icon name="graph" size={28} />
        </span>
        <h2>還沒有任何詞</h2>
        <p className="muted">載入範例內容包，或到「字卡」新增單字。</p>
        <button className="primary" onClick={onOpenPacks}>
          挑選內容包
        </button>
      </div>
    )
  }

  const glossOf = (lexemeId: string) => {
    const lexeme = graph.lexeme(lexemeId)!
    return graph
      .sensesOf(lexemeId)
      .map((sense) => senseGloss(graph, { lexeme, sense }, settings))
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <div className={selected ? 'words-layout has-selection' : 'words-layout'}>
      <aside className="word-list">
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="搜尋詞、定義或標籤" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="list-meta">
          <div className="segmented small" role="tablist" aria-label="語言">
            <button role="tab" aria-selected={!allLangs} className={!allLangs ? 'active' : ''} onClick={() => setAllLangs(false)}>
              {languageName(learnLang)}
            </button>
            <button role="tab" aria-selected={allLangs} className={allLangs ? 'active' : ''} onClick={() => setAllLangs(true)}>
              所有語言
            </button>
          </div>
          <button className={onlyMissing ? 'pill active' : 'pill'} aria-pressed={onlyMissing} onClick={() => setOnlyMissing((v) => !v)}>
            待補
            <span className="pill-count">{missingCount}</span>
          </button>
        </div>
        <p className="muted small list-count">{list.length} 個詞</p>
        <ul>
          {list.map((l) => (
            <li key={l.id}>
              <button
                className={l.id === current?.id ? 'word-item active' : 'word-item'}
                onClick={() => setSelected({ lexemeId: l.id })}
              >
                <span className="word-title" lang={l.lang}>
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
          />
        </section>
      )}
    </div>
  )
}
