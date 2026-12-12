import { useMemo, useState } from 'react'
import type { ContentGraph, Missing } from '../../shared/graph.ts'
import { ConceptDetail } from '../components/ConceptDetail.tsx'
import { FillMissing, MissingBadge } from '../components/FillMissing.tsx'
import { Icon } from '../components/Icon.tsx'
import { conceptLabel, conceptSubtitle } from '../conceptLabel.ts'
import type { Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  settings: Settings
  onOpenPacks: () => void
  onChange: () => Promise<void>
}

/** 左邊是概念列表，右邊是選中概念的局部圖。手機上一次只顯示一邊。 */
export function ConceptsView({ graph, settings, onOpenPacks, onChange }: Props) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [onlyMissing, setOnlyMissing] = useState(false)
  const { concepts } = graph.content
  const { learnLang, systemLang } = settings

  const missing = useMemo(
    () => new Map<string, Missing[]>(concepts.map((c) => [c.id, graph.missing(c.id, learnLang, systemLang)])),
    [concepts, graph, learnLang, systemLang],
  )
  const missingCount = concepts.filter((c) => missing.get(c.id)?.length).length

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return concepts.filter(
      (c) =>
        (!onlyMissing || missing.get(c.id)?.length) &&
        (!q ||
          c.gloss?.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q)) ||
          graph.wordsFor(c.id).some((w) => w.lexeme.form.toLowerCase().includes(q))),
    )
  }, [concepts, graph, query, onlyMissing, missing])

  const selected = (selectedId && graph.concept(selectedId)) || list[0]

  if (!concepts.length) {
    return (
      <div className="empty-state">
        <span className="empty-icon">
          <Icon name="graph" size={28} />
        </span>
        <h2>還沒有任何概念</h2>
        <p className="muted">載入範例內容包，或匯入你自己建立的概念與詞。</p>
        <button className="primary" onClick={onOpenPacks}>
          挑選內容包
        </button>
      </div>
    )
  }

  return (
    <div className={selectedId ? 'concepts has-selection' : 'concepts'}>
      <aside className="concept-list">
        <label className="search">
          <Icon name="search" size={16} />
          <input
            type="search"
            placeholder="搜尋任何語言的詞、說明或標籤"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="list-meta">
          <span className="muted small">{list.length} 個概念</span>
          <button
            className={onlyMissing ? 'pill active' : 'pill'}
            aria-pressed={onlyMissing}
            onClick={() => setOnlyMissing((v) => !v)}
          >
            待補
            <span className="pill-count">{missingCount}</span>
          </button>
        </div>
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              <button
                className={c.id === selected?.id ? 'concept-item active' : 'concept-item'}
                onClick={() => setSelectedId(c.id)}
              >
                <span className="concept-title">
                  {conceptLabel(graph, c, settings)}
                  {conceptSubtitle(graph, c, settings) && (
                    <span className="concept-subtitle">{conceptSubtitle(graph, c, settings)}</span>
                  )}
                </span>
                {missing.get(c.id)?.length ? (
                  <MissingBadge missing={missing.get(c.id)!} settings={settings} />
                ) : (
                  c.gloss && <span className="concept-gloss">{c.gloss}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {selected && (
        <section className="concept-view">
          <button className="back-button" onClick={() => setSelectedId(undefined)}>
            <Icon name="back" size={16} /> 所有概念
          </button>
          <header className="concept-header">
            <h2 lang={settings.learnLang}>{conceptLabel(graph, selected, settings)}</h2>
            {conceptSubtitle(graph, selected, settings) && (
              <p className="concept-header-gloss" lang={systemLang}>
                {conceptSubtitle(graph, selected, settings)}
              </p>
            )}
            {selected.gloss && <p className="muted small">{selected.gloss}</p>}
            {selected.tags.length > 0 && (
              <p className="tags">
                {selected.tags.map((t) => (
                  <span key={t} className="tag">
                    {t}
                  </span>
                ))}
              </p>
            )}
          </header>
          {!!missing.get(selected.id)?.length && (
            <FillMissing
              key={selected.id}
              graph={graph}
              concept={selected}
              missing={missing.get(selected.id)!}
              settings={settings}
              onChange={onChange}
            />
          )}
          <ConceptDetail graph={graph} concept={selected} settings={settings} onNavigate={setSelectedId} />
        </section>
      )}
    </div>
  )
}
