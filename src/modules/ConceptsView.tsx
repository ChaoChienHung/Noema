import { useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { ConceptDetail } from '../components/ConceptDetail.tsx'
import { conceptLabel } from '../conceptLabel.ts'
import { isMonolingual, type Settings } from '../settings.ts'

export function ConceptsView({ graph, settings }: { graph: ContentGraph; settings: Settings }) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const { concepts } = graph.content

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return concepts
    return concepts.filter(
      (c) =>
        c.gloss.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        graph.wordsFor(c.id).some((w) => w.lexeme.form.toLowerCase().includes(q)),
    )
  }, [concepts, graph, query])

  const selected = (selectedId && graph.concept(selectedId)) || list[0]

  if (!concepts.length) {
    return <p className="muted">還沒有任何概念。到「匯入 / 匯出」載入範例內容包，或匯入你自己的檔案。</p>
  }

  const subtitle = (id: string) =>
    isMonolingual(settings)
      ? ''
      : graph
          .wordsFor(id, settings.systemLang)
          .map((w) => w.lexeme.form)
          .join(' / ')

  return (
    <div className="concepts">
      <aside className="concept-list panel">
        <input
          className="search"
          type="search"
          placeholder="搜尋任何語言的詞、說明或標籤"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              <button
                className={c.id === selected?.id ? 'concept-item active' : 'concept-item'}
                onClick={() => setSelectedId(c.id)}
              >
                {conceptLabel(graph, c, settings)}
                {subtitle(c.id) && <span className="muted"> {subtitle(c.id)}</span>}
                <span className="concept-gloss">{c.gloss}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {selected && (
        <section className="panel">
          <h2>{conceptLabel(graph, selected, settings)}</h2>
          <p className="muted gloss">{selected.gloss}</p>
          {selected.tags.length > 0 && (
            <p className="tags">
              {selected.tags.map((t) => (
                <span key={t} className="tag">
                  {t}
                </span>
              ))}
            </p>
          )}
          <ConceptDetail graph={graph} concept={selected} settings={settings} onNavigate={setSelectedId} />
        </section>
      )}
    </div>
  )
}
