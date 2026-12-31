import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import type { Lexeme } from '../../shared/model.ts'
import type { LexemeMerge } from '../../shared/mergeLexemes.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { api } from '../api.ts'
import { senseGloss } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    open: (form: string) => `把「${form}」合併到另一個詞`,
    openTitle: '合併到另一個詞…',
    relations: (n: number) => `${n} 條關係`,
    questions: (n: number) => `${n} 題題目`,
    states: (n: number) => `${n} 筆複習進度`,
    findings: (n: number) => `${n} 筆檢查建議`,
    confirm: '確認合併',
    move: (source: ReactNode, n: number, target: ReactNode, existing: number, carried: string[]) => (
      <>
        把「{source}」的 {n} 個意思搬到「{target}」底下（接在它原本的 {existing} 個意思後面）
        {carried.length > 0 && `，${carried.join('、')}都跟著`}。
      </>
    ),
    note: (source: string) =>
      `「${source}」這個詞會刪除；標籤合併，搬過去的意思保留各自的讀音。兩邊的意思其實一樣時，之後再把它們合成一個。`,
    another: '換一個',
    merging: '合併中…',
    merge: '合併',
    into: (form: string) => `把「${form}」合併到…`,
    cancel: '取消合併',
    search: '搜尋同語言的詞（寫法或意思）',
    senses: (n: number) => `${n} 個意思`,
    none: '沒有符合的詞。',
    hint: '沒有寫法相近的詞，打字搜尋。',
  },
  en: {
    open: (form: string) => `Merge “${form}” into another word`,
    openTitle: 'Merge into another word…',
    relations: (n: number) => `${n} relation${n === 1 ? '' : 's'}`,
    questions: (n: number) => `${n} question${n === 1 ? '' : 's'}`,
    states: (n: number) => `${n} review record${n === 1 ? '' : 's'}`,
    findings: (n: number) => `${n} check suggestion${n === 1 ? '' : 's'}`,
    confirm: 'Confirm merge',
    move: (source: ReactNode, n: number, target: ReactNode, existing: number, carried: string[]) => (
      <>
        Move {n} meaning{n === 1 ? '' : 's'} of “{source}” under “{target}” (after its {existing} existing meaning{existing === 1 ? '' : 's'})
        {carried.length > 0 && `, along with ${carried.join(', ')}`}.
      </>
    ),
    note: (source: string) =>
      `The word “${source}” will be deleted. Tags are combined and moved meanings keep their own pronunciations. If some meanings are really the same, combine them afterwards.`,
    another: 'Pick another',
    merging: 'Merging…',
    merge: 'Merge',
    into: (form: string) => `Merge “${form}” into…`,
    cancel: 'Cancel merge',
    search: 'Search words in the same language (spelling or meaning)',
    senses: (n: number) => `${n} meaning${n === 1 ? '' : 's'}`,
    none: 'No matching words.',
    hint: 'No similarly spelled words. Type to search.',
  },
})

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
  onClose,
}: {
  graph: ContentGraph
  lexeme: Lexeme
  settings: Settings
  onChange: () => Promise<void>
  onMerged?: (targetId: string) => void
  /** 提供時直接打開、不顯示按鈕；取消時呼叫（手機的「⋯」） */
  onClose?: () => void
}) {
  const m = useMessages(M)
  const [open, setOpen] = useState(!!onClose)
  const [query, setQuery] = useState('')
  const [impact, setImpact] = useState<LexemeMerge>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const candidates = useMemo(
    () => graph.content.lexemes.filter((l) => l.lang === lexeme.lang && l.id !== lexeme.id && !graph.isUnregistered(l.id)),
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
    if (onClose) return onClose()
    setOpen(false)
    setImpact(undefined)
    setQuery('')
    setError(undefined)
  }

  if (!open) {
    return (
      <button type="button" className="icon-button word-merge" aria-label={m.open(lexeme.form)} title={m.openTitle} onClick={() => setOpen(true)}>
        <Icon name="merge" size={16} />
      </button>
    )
  }

  if (impact) {
    const carried = [
      impact.relations && m.relations(impact.relations),
      impact.questions && m.questions(impact.questions),
      impact.reviewStates && m.states(impact.reviewStates),
      impact.findings && m.findings(impact.findings),
    ].filter((x): x is string => !!x)
    return (
      <div className="word-merge-panel" role="alertdialog" aria-label={m.confirm}>
        <p>
          {m.move(
            <strong lang={lexeme.lang}>{impact.sourceForm}</strong>,
            impact.senseIds.length,
            <strong lang={lexeme.lang}>{impact.targetForm}</strong>,
            impact.targetSenses,
            carried,
          )}
        </p>
        <p className="muted small">{m.note(impact.sourceForm)}</p>
        {error && <p className="error-text small">{error}</p>}
        <div className="form-actions">
          <button type="button" className="ghost-button" disabled={busy} onClick={() => setImpact(undefined)}>
            {m.another}
          </button>
          <button type="button" className="primary" disabled={busy} onClick={() => void run(impact.targetId, false)}>
            {busy ? m.merging : m.merge}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="word-merge-panel">
      <div className="word-merge-head">
        <strong>{m.into(lexeme.form)}</strong>
        <button type="button" className="icon-button" aria-label={m.cancel} onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <input
        type="search"
        autoFocus
        lang={lexeme.lang}
        placeholder={m.search}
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
                {m.senses(graph.sensesOf(l.id).length)}{gloss(l) && `・${gloss(l)}`}
              </span>
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="muted small">{query.trim() ? m.none : m.hint}</li>}
      </ul>
      {error && <p className="error-text small">{error}</p>}
    </div>
  )
}
