import { useEffect, useMemo, useRef, useState } from 'react'
import { type ContentGraph, type WordSense } from '../../shared/graph.ts'
import type { Lexeme } from '../../shared/model.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { senseGloss } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'

/**
 * 先選多個詞、再各自選意思（AI 出題用）：勾詞＝選它所有的意思；一詞多義時，選了之後展開，可以只留其中幾個意思。
 * 搜尋用 shared/similarForms.ts 的 searchForms（寫法與意思都比對），和新增卡片的推薦同一套。
 */
export function WordSensePicker({
  graph,
  settings,
  lang,
  selected,
  onChange,
}: {
  graph: ContentGraph
  settings: Settings
  lang: string
  /** 選到的詞義 ID */
  selected: string[]
  onChange: (senseIds: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const chosen = useMemo(() => new Set(selected), [selected])

  const words = useMemo(
    () =>
      graph.content.lexemes
        .filter((l) => l.lang === lang)
        .map((lexeme) => ({ lexeme, senses: graph.sensesOf(lexeme.id).map((sense): WordSense => ({ lexeme, sense })) }))
        .filter((w) => w.senses.length > 0)
        .sort((a, b) => a.lexeme.form.localeCompare(b.lexeme.form)),
    [graph, lang],
  )
  const shown = useMemo(() => {
    if (!query.trim()) return words
    const meanings = (w: (typeof words)[number]) => w.senses.map((s) => senseGloss(graph, s, settings))
    return searchForms(query, words, (w) => w.lexeme.form, meanings, 50).map((h) => h.item)
  }, [words, query, graph, settings])

  const pickedWords = words.filter((w) => w.senses.some((s) => chosen.has(s.sense.id))).length
  const set = (ids: string[], on: boolean) => {
    const next = new Set(chosen)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    onChange([...next])
  }

  return (
    <div className="field">
      <span className="field-label">
        要考的詞（已選 {pickedWords} 個詞、{selected.length} 個意思）
        {selected.length > 0 && (
          <button type="button" className="link small" onClick={() => onChange([])}>
            清除
          </button>
        )}
      </span>
      <div className="row">
        <input type="search" placeholder="搜尋詞或意思" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="搜尋詞" />
        <button
          type="button"
          className="link small"
          disabled={!shown.length}
          onClick={() => set(shown.flatMap((w) => w.senses.map((s) => s.sense.id)), true)}
        >
          全選列出的 {shown.length} 個詞
        </button>
      </div>
      <ul className="word-sense-pick" aria-label="要考的詞">
        {shown.map((w) => (
          <WordRow key={w.lexeme.id} lexeme={w.lexeme} senses={w.senses} graph={graph} settings={settings} chosen={chosen} onSet={set} />
        ))}
        {!shown.length && <li className="muted small">沒有符合的詞</li>}
      </ul>
    </div>
  )
}

function WordRow({
  lexeme,
  senses,
  graph,
  settings,
  chosen,
  onSet,
}: {
  lexeme: Lexeme
  senses: WordSense[]
  graph: ContentGraph
  settings: Settings
  chosen: ReadonlySet<string>
  onSet: (ids: string[], on: boolean) => void
}) {
  const ids = senses.map((s) => s.sense.id)
  const count = ids.filter((id) => chosen.has(id)).length
  const all = count === ids.length
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (box.current) box.current.indeterminate = count > 0 && !all
  }, [count, all])
  const multi = senses.length > 1

  return (
    <li className={count ? 'word-pick chosen' : 'word-pick'}>
      <label className="word-pick-head">
        <input ref={box} type="checkbox" checked={all} onChange={() => onSet(ids, !all)} />
        <span className="word-pick-form" lang={lexeme.lang}>
          {lexeme.form}
        </span>
        <span className="muted small">
          {multi ? (count && !all ? `${count}／${senses.length} 個意思` : `${senses.length} 個意思`) : senseGloss(graph, senses[0], settings)}
        </span>
      </label>
      {multi && count > 0 && (
        <div className="word-pick-senses" role="group" aria-label={`${lexeme.form} 的意思`}>
          {senses.map((s, i) => (
            <label key={s.sense.id} className={chosen.has(s.sense.id) ? 'pick chosen' : 'pick'}>
              <input type="checkbox" checked={chosen.has(s.sense.id)} onChange={() => onSet([s.sense.id], !chosen.has(s.sense.id))} />
              <span>
                {'①②③④⑤⑥⑦⑧⑨⑩'[i] ?? `${i + 1}.`} {senseGloss(graph, s, settings) || '已鎖定'}
              </span>
            </label>
          ))}
        </div>
      )}
    </li>
  )
}
