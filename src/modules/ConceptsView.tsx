import { useMemo, useState } from 'react'
import type { ContentData } from '../../shared/model.ts'
import { ConceptDetail } from '../components/ConceptDetail.tsx'

export function ConceptsView({ content }: { content: ContentData }) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return content.concepts
    return content.concepts.filter(
      (c) =>
        c.gloss.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        content.lexemes.some((l) => l.conceptId === c.id && l.form.toLowerCase().includes(q)),
    )
  }, [content, query])

  const selected = content.concepts.find((c) => c.id === selectedId) ?? list[0]

  if (!content.concepts.length) {
    return <p className="muted">還沒有任何概念。到「匯入 / 匯出」載入範例內容包，或匯入你自己的檔案。</p>
  }

  return (
    <div className="concepts">
      <aside className="concept-list panel">
        <input
          className="search"
          type="search"
          placeholder="搜尋概念、詞或標籤"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              <button className={c.id === selected?.id ? 'concept-item active' : 'concept-item'} onClick={() => setSelectedId(c.id)}>
                {c.gloss}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {selected && (
        <section className="panel">
          <h2>{selected.gloss}</h2>
          {selected.tags.length > 0 && (
            <p className="tags">
              {selected.tags.map((t) => (
                <span key={t} className="tag">
                  {t}
                </span>
              ))}
            </p>
          )}
          <ConceptDetail concept={selected} content={content} />
        </section>
      )}
    </div>
  )
}
