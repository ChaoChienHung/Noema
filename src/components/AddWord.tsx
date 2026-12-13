import { useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { RELATION_TYPES, type Concept, type RelationType } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { conceptLabel, conceptSubtitle } from '../conceptLabel.ts'
import type { Settings } from '../settings.ts'
import { attachWord, emptyDraft, newConceptId, toExchangeFile } from '../wordDraft.ts'
import { IssueList } from './IssueList.tsx'
import { Select } from './Select.tsx'

/** 關係用白話顯示；方向一律是「新的這個詞 → 受詞」。 */
const RELATION_LABELS: Record<RelationType, string> = {
  is_a: '屬於',
  part_of: '是…的一部分',
  opposite_of: '反義',
  contrasts_with: '容易搞混',
  relates_to: '相關',
}

type Target = { kind: 'existing'; conceptId: string } | { kind: 'new'; lang: string; form: string }

interface RelationRow {
  key: string
  type: RelationType
  target?: Target
}

const NEW = 'new'

/**
 * 新增單字：學習語言的詞＋用系統語言寫的定義（必填）；雙語模式下翻譯與學習語言的定義選填。
 * - 翻譯對到現有的概念時直接接上，繼承那個概念已有的關係；對到好幾個時讓使用者挑。
 * - 可以加多條關係，受詞是現有的概念，或當場新增一個詞（只有詞、沒有定義，會是一張待補的鎖住卡）。
 * 全部走一般的匯入流程（驗證、合併、參照檢查）。
 */
export function AddWord({ graph, settings, onChange }: { graph: ContentGraph; settings: Settings; onChange: () => Promise<void> }) {
  const { learnLang, systemLang } = settings
  const mono = learnLang === systemLang
  const [form, setForm] = useState('')
  const [pronunciation, setPronunciation] = useState('')
  const [translation, setTranslation] = useState('')
  const [definition, setDefinition] = useState('')
  const [ownDefinition, setOwnDefinition] = useState('')
  const [example, setExample] = useState('')
  const [choice, setChoice] = useState<string>()
  const [relations, setRelations] = useState<RelationRow[]>([])
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])

  // 翻譯對到的現有概念（只看系統語言裡寫法相同的詞，不跨詞推導）
  const candidates = useMemo(() => {
    if (mono) return []
    const seen = new Map<string, Concept>()
    for (const lexeme of graph.lexemesByForm(systemLang, translation)) {
      for (const c of graph.conceptsOf(lexeme.id)) seen.set(c.id, c)
    }
    return [...seen.values()]
  }, [graph, mono, systemLang, translation])
  // 只對到一個時預設直接接上；對到好幾個時要使用者挑
  const attachTo = choice ?? (candidates.length === 1 ? candidates[0].id : candidates.length ? undefined : NEW)

  function reset() {
    setForm('')
    setPronunciation('')
    setTranslation('')
    setDefinition('')
    setOwnDefinition('')
    setExample('')
    setChoice(undefined)
    setRelations([])
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.trim() || !definition.trim()) return
    if (!attachTo) {
      setMessage('「' + translation.trim() + '」對到好幾個意思，請先選一個')
      return
    }
    const draft = emptyDraft()
    const conceptId = attachTo === NEW ? newConceptId() : attachTo
    if (attachTo === NEW) draft.concepts.push({ id: conceptId, tags: ['my-words'] })
    const added = attachWord(graph, draft, conceptId, learnLang, form, {
      pronunciation,
      // 單語模式兩個鍵相同，只會留下系統語言（也就是學習語言）的定義
      definitions: { [learnLang]: ownDefinition, [systemLang]: definition },
      example,
    })
    if (!added) {
      setMessage(`「${form.trim()}」已經在這個意思上了`)
      return
    }
    if (!mono && attachTo === NEW) attachWord(graph, draft, conceptId, systemLang, translation)
    for (const row of relations) {
      if (!row.target) continue
      let to: string
      if (row.target.kind === 'existing') {
        to = row.target.conceptId
      } else {
        to = newConceptId()
        draft.concepts.push({ id: to, tags: ['my-words'] })
        attachWord(graph, draft, to, row.target.lang, row.target.form)
      }
      if (to !== conceptId) draft.relations.push({ from: conceptId, type: row.type, to })
    }
    try {
      await api.importContent(toExchangeFile(draft))
      const placeholders = relations.filter((r) => r.target?.kind === 'new')
      const asCards = placeholders.filter((r) => r.target?.kind === 'new' && r.target.lang === learnLang).length
      const asConcepts = placeholders.length - asCards
      setMessage(
        `已新增「${form.trim()}」` +
          (attachTo !== NEW ? '，接到現有的意思' : '') +
          (asCards ? `；另外建了 ${asCards} 張待補的字卡` : '') +
          (asConcepts ? `；${asConcepts} 個還沒有${languageName(learnLang)}的詞，到「概念」頁的待補補上` : ''),
      )
      setIssues([])
      reset()
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    }
  }

  const updateRow = (key: string, patch: Partial<RelationRow>) =>
    setRelations((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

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
        {!mono && (
          <label className="field">
            <span className="field-label">翻譯（{languageName(systemLang)}，選填）</span>
            <input
              lang={systemLang}
              value={translation}
              onChange={(e) => {
                setTranslation(e.target.value)
                setChoice(undefined)
              }}
            />
          </label>
        )}

        {candidates.length > 0 && (
          <div className="attach wide-all" role="radiogroup" aria-label="接到哪個意思">
            {candidates.length === 1 && attachTo !== NEW ? (
              <p className="small">
                已接到現有的意思：<strong>{describe(graph, candidates[0], settings)}</strong>，會一起帶上它的翻譯與關係。
                <button type="button" className="link" onClick={() => setChoice(NEW)}>
                  改成新的意思
                </button>
              </p>
            ) : (
              <>
                <p className="small">「{translation.trim()}」已經有這些意思，要接到哪一個？</p>
                {candidates.map((c) => (
                  <label key={c.id} className="attach-option small">
                    <input type="radio" name="attach" checked={attachTo === c.id} onChange={() => setChoice(c.id)} />
                    {describe(graph, c, settings)}
                  </label>
                ))}
                <label className="attach-option small">
                  <input type="radio" name="attach" checked={attachTo === NEW} onChange={() => setChoice(NEW)} />
                  新的意思
                </label>
              </>
            )}
          </div>
        )}

        <label className="field wide">
          <span className="field-label">定義（{languageName(systemLang)}）</span>
          <input lang={systemLang} required value={definition} onChange={(e) => setDefinition(e.target.value)} />
        </label>
        {!mono && (
          <label className="field wide">
            <span className="field-label">定義（{languageName(learnLang)}，選填）</span>
            <input lang={learnLang} value={ownDefinition} onChange={(e) => setOwnDefinition(e.target.value)} />
          </label>
        )}
        <label className="field wide">
          <span className="field-label">例句（選填）</span>
          <input lang={learnLang} value={example} onChange={(e) => setExample(e.target.value)} />
        </label>

        <fieldset className="relations wide-all">
          <legend className="field-label">關係（選填）</legend>
          {relations.map((row) => (
            <div key={row.key} className="relation-row">
              <Select
                ariaLabel="關係"
                value={row.type}
                options={RELATION_TYPES.map((t) => ({ value: t, label: RELATION_LABELS[t] }))}
                onChange={(v) => updateRow(row.key, { type: v as RelationType })}
              />
              <TargetPicker
                graph={graph}
                settings={settings}
                target={row.target}
                onChange={(target) => updateRow(row.key, { target })}
              />
              <button
                type="button"
                className="icon-button"
                aria-label="移除這條關係"
                onClick={() => setRelations((rows) => rows.filter((r) => r.key !== row.key))}
              >
                ✕
              </button>
            </div>
          ))}
          <button
            type="button"
            className="link small"
            onClick={() => setRelations((rows) => [...rows, { key: crypto.randomUUID(), type: 'is_a' }])}
          >
            ＋ 加一條關係
          </button>
        </fieldset>

        <button className="primary" type="submit">
          加入字卡
        </button>
      </form>
      {message && <p className="message">{message}</p>}
      <IssueList issues={issues} />
    </details>
  )
}

function describe(graph: ContentGraph, c: Concept, settings: Settings): string {
  const sub = conceptSubtitle(graph, c, settings)
  const label = conceptLabel(graph, c, settings)
  const others = graph
    .wordsFor(c.id)
    .filter((w) => w.lexeme.lang !== settings.learnLang && w.lexeme.lang !== settings.systemLang)
    .map((w) => w.lexeme.form)
  return [label, sub, ...others].filter(Boolean).join(' / ')
}

/** 受詞：搜尋任何語言的詞；沒找到就當場新增一個學習語言或系統語言的詞。 */
function TargetPicker({
  graph,
  settings,
  target,
  onChange,
}: {
  graph: ContentGraph
  settings: Settings
  target?: Target
  onChange: (t?: Target) => void
}) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const results = useMemo(() => {
    if (!q) return []
    return graph.content.concepts
      .filter((c) => graph.wordsFor(c.id).some((w) => w.lexeme.form.toLowerCase().includes(q)))
      .slice(0, 8)
  }, [graph, q])

  if (target) {
    const label =
      target.kind === 'existing'
        ? describe(graph, graph.concept(target.conceptId)!, settings)
        : `${target.form}（新的${languageName(target.lang)}詞，待補）`
    return (
      <span className="target-chosen">
        <span>{label}</span>
        <button type="button" className="link small" onClick={() => onChange(undefined)}>
          換
        </button>
      </span>
    )
  }

  const langs = [...new Set([settings.learnLang, settings.systemLang])]
  return (
    <div className="target-picker">
      <input type="search" placeholder="搜尋或新增…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {q && (
        <ul className="picker-results">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onChange({ kind: 'existing', conceptId: c.id })}>
                {describe(graph, c, settings)}
              </button>
            </li>
          ))}
          {langs.map((lang) => (
            <li key={lang}>
              <button type="button" className="picker-new" onClick={() => onChange({ kind: 'new', lang, form: query.trim() })}>
                ＋ 新增{languageName(lang)}「{query.trim()}」
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
