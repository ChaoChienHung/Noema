import { useState } from 'react'
import type { ContentGraph, RelationKind } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { api, ApiError } from '../api.ts'
import { RELATION_LABELS, senseGloss, senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { addSense, emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { IssueList } from './IssueList.tsx'
import { Select } from './Select.tsx'
import { SensePicker, TranslationChoices } from './SensePicker.tsx'
import { useTranslationTarget } from '../useTranslationTarget.ts'

/** 新增單字時能加的關係（翻譯另有欄位） */
const ROW_KINDS: RelationKind[] = ['synonym', 'antonym', 'contrast']

interface RelationRow {
  key: string
  kind: RelationKind
  target?: Target
}

/**
 * 新增單字：學習語言的詞＋用系統語言寫的定義（必填），也就是一個新的詞義、一張新的字卡。
 * - 同一個詞已經存在時，加的是它的新意思（一詞多義）。
 * - 翻譯（雙語模式、選填）是連到系統語言的詞義；那個詞有好幾個意思時讓使用者挑，沒有就新增一個待補的。
 * - 可以加多條同義、反義、容易混淆；受詞是現有的詞義，或當場新增的詞（還沒有定義，會是一張待補的鎖住卡）。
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
  const [relations, setRelations] = useState<RelationRow[]>([])
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  const translationTarget = useTranslationTarget(graph, systemLang, mono ? '' : translation)

  // 同一個詞已經有的意思：新增的會是另一個意思
  const existing = graph.lexemesByForm(learnLang, form)[0]
  const existingSenses = existing ? graph.sensesOf(existing.id).map((sense) => ({ lexeme: existing, sense })) : []

  function reset() {
    setForm('')
    setPronunciation('')
    setTranslation('')
    setDefinition('')
    setOwnDefinition('')
    setExample('')
    setRelations([])
    translationTarget.setChosen(undefined)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.trim() || !definition.trim()) return
    if (translationTarget.ambiguous) {
      setMessage(`「${translation.trim()}」有好幾個意思，請先選一個`)
      return
    }
    const draft = emptyDraft()
    const senseId = addSense(graph, draft, learnLang, form, {
      pronunciation,
      // 單語模式兩個鍵相同，只會留下系統語言（也就是學習語言）的定義
      definitions: { [learnLang]: ownDefinition, [systemLang]: definition },
      example,
      source: 'manual',
      tags: ['my-words'],
    })!
    let placeholders = 0
    const link = (kind: RelationKind, target: Target) => {
      const other = resolveTarget(graph, draft, target)
      if (target.kind === 'new') placeholders++
      if (other) relate(graph, draft, senseId, kind, other)
    }
    if (translationTarget.target) link('translation', translationTarget.target)
    for (const row of relations) if (row.target) link(row.kind, row.target)
    try {
      await api.importContent(toExchangeFile(draft))
      setMessage(
        `已新增「${form.trim()}」` +
          (existing ? `（第 ${existingSenses.length + 1} 個意思）` : '') +
          (placeholders ? `；另外建了 ${placeholders} 個待補的詞，補上定義後才會進複習` : ''),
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
                translationTarget.setChosen(undefined)
              }}
            />
          </label>
        )}

        {existingSenses.length > 0 && (
          <p className="small muted wide-all">
            「{existing!.form}」已經有 {existingSenses.length} 個意思：
            {existingSenses.map((w) => `${senseTitle(graph, w)} ${senseGloss(graph, w, settings) || '（還沒有定義）'}`).join('；')}。
            這次會加上新的意思。
          </p>
        )}
        {!mono && <TranslationChoices graph={graph} settings={settings} text={translation} state={translationTarget} />}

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
          <legend className="field-label">同義、反義（選填）</legend>
          {relations.map((row) => (
            <div key={row.key} className="relation-row">
              <Select
                ariaLabel="關係"
                value={row.kind}
                options={ROW_KINDS.map((k) => ({ value: k, label: RELATION_LABELS[k] }))}
                onChange={(v) => updateRow(row.key, { kind: v as RelationKind })}
              />
              {row.target ? (
                <span className="target-chosen">
                  <span>
                    {row.target.kind === 'existing'
                      ? (() => {
                          const w = graph.word(row.target.senseId)!
                          const gloss = senseGloss(graph, w, settings)
                          return `${senseTitle(graph, w)}${gloss ? `（${gloss}）` : ''}`
                        })()
                      : `${row.target.form}（新的詞，待補）`}
                  </span>
                  <button type="button" className="link small" onClick={() => updateRow(row.key, { target: undefined })}>
                    換
                  </button>
                </span>
              ) : (
                <SensePicker graph={graph} settings={settings} lang={learnLang} onPick={(target) => updateRow(row.key, { target })} />
              )}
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
            onClick={() => setRelations((rows) => [...rows, { key: crypto.randomUUID(), kind: 'synonym' }])}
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
