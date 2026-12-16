import { useCallback, useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import type { Lexeme } from '../../shared/model.ts'
import type { LexemeMerge } from '../../shared/mergeLexemes.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { api } from '../api.ts'
import { senseGloss } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { Icon } from './Icon.tsx'

/**
 * 合併到另一個詞（已經重複建立的詞）：搜尋同語言的詞（寫法相近的排前面）→ 預覽影響 → 確認。
 * 這個詞的意思搬到選中的詞底下，這個詞刪除；意思的 ID 不變，進度、關係、題目連結都跟著。
 */
export function MergeWord({
  graph,
  lexeme,
  settings,
  onChange,
  onMerged,
}: {
  graph: ContentGraph
  lexeme: Lexeme
  settings: Settings
  onChange: () => Promise<void>
  onMerged?: (targetId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [impact, setImpact] = useState<LexemeMerge>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const candidates = useMemo(
    () => graph.content.lexemes.filter((l) => l.lang === lexeme.lang && l.id !== lexeme.id),
    [graph, lexeme],
  )
  const gloss = useCallback(
    (l: Lexeme) => {
      const first = graph.sensesOf(l.id)[0]
      return first ? senseGloss(graph, { lexeme: l, sense: first }, settings) : ''
    },
    [graph, settings],
  )
  // 沒打字時先列寫法和這個詞相近的（最可能是重複建立的）
  const results = useMemo(
    () => searchForms(query.trim() || lexeme.form, candidates, (l) => l.form, (l) => [gloss(l)], 8).map((h) => h.item),
    [query, candidates, lexeme.form, gloss],
  )

  async function run(targetId: string, dryRun: boolean) {
    setBusy(true)
    setError(undefined)
    try {
      const res = await api.mergeLexemes(lexeme.id, targetId, dryRun)
      if (dryRun) setImpact(res.impact)
      else {
        await onChange()
        onMerged?.(targetId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const close = () => {
    setOpen(false)
    setImpact(undefined)
    setQuery('')
    setError(undefined)
  }

  if (!open) {
    return (
      <button type="button" className="icon-button word-merge" aria-label={`把「${lexeme.form}」合併到另一個詞`} title="合併到另一個詞…" onClick={() => setOpen(true)}>
        <Icon name="merge" size={16} />
      </button>
    )
  }

  if (impact) {
    const carried = [
      impact.relations && `${impact.relations} 條關係`,
      impact.questions && `${impact.questions} 題題目`,
      impact.reviewStates && `${impact.reviewStates} 筆複習進度`,
      impact.findings && `${impact.findings} 筆檢查建議`,
    ].filter(Boolean)
    return (
      <div className="word-merge-panel" role="alertdialog" aria-label="確認合併">
        <p>
          把「<strong lang={lexeme.lang}>{impact.sourceForm}</strong>」的 {impact.senseIds.length} 個意思搬到「
          <strong lang={lexeme.lang}>{impact.targetForm}</strong>」底下（接在它原本的 {impact.targetSenses} 個意思後面）
          {carried.length > 0 && `，${carried.join('、')}都跟著`}。
        </p>
        <p className="muted small">「{impact.sourceForm}」這個詞會刪除；標籤合併，讀音以「{impact.targetForm}」的為主。兩邊的意思其實一樣時，之後再把它們合成一個。</p>
        {error && <p className="error-text small">{error}</p>}
        <div className="form-actions">
          <button type="button" className="ghost-button" disabled={busy} onClick={() => setImpact(undefined)}>
            換一個
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void run(impact.targetId, false)}>
            {busy ? '合併中…' : '合併'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="word-merge-panel">
      <div className="word-merge-head">
        <strong>把「{lexeme.form}」合併到…</strong>
        <button type="button" className="icon-button" aria-label="取消合併" onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <input
        type="search"
        autoFocus
        lang={lexeme.lang}
        placeholder="搜尋同語言的詞（寫法或意思）"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      />
      <ul className="merge-results">
        {results.map((l) => (
          <li key={l.id}>
            <button type="button" disabled={busy} onClick={() => void run(l.id, true)}>
              <span lang={l.lang} className="word-title">
                {l.form}
              </span>
              <span className="muted small">
                {graph.sensesOf(l.id).length} 個意思{gloss(l) && `・${gloss(l)}`}
              </span>
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="muted small">{query.trim() ? '沒有符合的詞。' : '沒有寫法相近的詞，打字搜尋。'}</li>}
      </ul>
      {error && <p className="error-text small">{error}</p>}
    </div>
  )
}
