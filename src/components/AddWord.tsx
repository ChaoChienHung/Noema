import { useState } from 'react'
import type { ContentGraph, RelationKind } from '../../shared/graph.ts'
import { api, ApiError } from '../api.ts'
import { splitForm } from '../../shared/splitForms.ts'
import { RELATION_LABELS, senseGloss, senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { addSense, emptyDraft, relate, resolveTarget, toExchangeFile, type Target } from '../wordDraft.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { Icon } from './Icon.tsx'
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
 * 只問系統語言的定義；詞本身語言的定義等需要時再到詞庫補（不一次要求填好幾種語言）。
 * - 同一個詞已經存在時，加的是它的新意思（一詞多義）。
 * - 翻譯（雙語模式、選填）是連到系統語言的詞義；多個詞用「、」分開，每個各自成為一個詞（見 shared/splitForms.ts）。
 * - 用法說明（note）與例句（可附系統語言的翻譯）都是選填。
 * - 可以加多條同義、反義、容易混淆；受詞是現有的詞義，或當場新增的詞（還沒有定義，會是一張待補的鎖住卡）。
 * 全部走一般的匯入流程（驗證、合併、參照檢查）。
 */
export function AddWord({ graph, settings, onChange }: { graph: ContentGraph; settings: Settings; onChange: () => Promise<void> }) {
  const { learnLang, systemLang } = settings
  const mono = learnLang === systemLang
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState('')
  const [pronunciation, setPronunciation] = useState('')
  const [translation, setTranslation] = useState('')
  const [definition, setDefinition] = useState('')
  const [note, setNote] = useState('')
  const [example, setExample] = useState('')
  const [exampleTranslation, setExampleTranslation] = useState('')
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
    setNote('')
    setExample('')
    setExampleTranslation('')
    setRelations([])
    translationTarget.setChosen(undefined)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.trim() || !definition.trim()) return
    if (translationTarget.ambiguous && splitForm(translation).length <= 1) {
      setMessage(`「${translation.trim()}」有好幾個意思，請先選一個`)
      return
    }
    const draft = emptyDraft()
    const senseId = addSense(graph, draft, learnLang, form, {
      pronunciation,
      definitions: { [systemLang]: definition },
      note,
      example,
      exampleTranslations: mono ? {} : { [systemLang]: exampleTranslation },
      source: 'manual',
      tags: ['my-words'],
    })!
    let placeholders = 0
    const link = (kind: RelationKind, target: Target) => {
      const other = resolveTarget(graph, draft, target)
      if (target.kind === 'new') placeholders++
      if (other) relate(graph, draft, senseId, kind, other)
    }
    // 好幾個翻譯（「鹿、梅花鹿」）各自連一個詞：已經有、而且只有一個意思的詞直接連，其他新增待補的
    const parts = mono ? [] : splitForm(translation)
    if (parts.length > 1) {
      for (const part of parts) {
        const senses = graph.lexemesByForm(systemLang, part).flatMap((l) => graph.sensesOf(l.id))
        link('translation', senses.length === 1 ? { kind: 'existing', senseId: senses[0].id } : { kind: 'new', lang: systemLang, form: part })
      }
    } else if (translationTarget.target) link('translation', translationTarget.target)
    for (const row of relations) if (row.target) link(row.kind, row.target)
    try {
      await api.importContent(toExchangeFile(draft))
      setMessage(
        `已新增「${form.trim()}」` +
          (existing ? `（第 ${existingSenses.length + 1} 個意思）` : '') +
          (placeholders ? `；另外建了待補的詞，補上定義後才會進複習` : ''),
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
    <section className={open ? 'panel add-word open' : 'panel add-word'}>
      <button type="button" className="add-word-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="add-word-icon" aria-hidden="true">
          <Icon name={open ? 'close' : 'plus'} size={16} />
        </span>
        <span className="add-word-title">新增單字</span>
        {!open && <span className="muted small">一個意思就是一張字卡</span>}
      </button>
      {open && (
        <form className="add-word-form" onSubmit={(e) => void submit(e)}>
          <label className="field">
            <FieldLabel text="單字" lang={learnLang} />
            <input lang={learnLang} required autoFocus value={form} onChange={(e) => setForm(e.target.value)} />
          </label>
          <label className="field">
            <FieldLabel text="讀音" optional />
            <input value={pronunciation} onChange={(e) => setPronunciation(e.target.value)} />
          </label>

          {existingSenses.length > 0 && (
            <p className="form-note wide-all">
              「{existing!.form}」已經有 {existingSenses.length} 個意思：
              {existingSenses.map((w) => `${senseTitle(graph, w)} ${senseGloss(graph, w, settings) || '待補'}`).join('；')}。這次會加上新的意思。
            </p>
          )}

          <label className="field wide-all">
            <FieldLabel text="定義" lang={systemLang} />
            <input lang={systemLang} required value={definition} onChange={(e) => setDefinition(e.target.value)} />
          </label>

          {!mono && (
            <label className="field wide-all">
              <FieldLabel text="翻譯" lang={systemLang} optional />
              <input
                lang={systemLang}
                placeholder="多個詞用「、」分開，例：揭穿、駁斥"
                value={translation}
                onChange={(e) => {
                  setTranslation(e.target.value)
                  translationTarget.setChosen(undefined)
                }}
              />
            </label>
          )}
          {!mono && splitForm(translation).length <= 1 && (
            <TranslationChoices graph={graph} settings={settings} text={translation} state={translationTarget} />
          )}

          <label className="field wide-all">
            <FieldLabel text="用法說明" optional />
            <textarea
              className="prose-input"
              rows={2}
              placeholder="語感、搭配詞、正式程度、地區差異…例：美式常用 acclimate (to)；英式常用 acclimatize (to)。"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>

          <label className="field wide-all">
            <FieldLabel text="例句" lang={learnLang} optional />
            <input lang={learnLang} value={example} onChange={(e) => setExample(e.target.value)} />
          </label>
          {!mono && (
            <label className="field wide-all">
              <FieldLabel text="例句翻譯" lang={systemLang} optional />
              <input
                lang={systemLang}
                value={exampleTranslation}
                disabled={!example.trim()}
                placeholder={example.trim() ? '' : '先填例句'}
                onChange={(e) => setExampleTranslation(e.target.value)}
              />
            </label>
          )}

          <fieldset className="relations wide-all">
            <legend>
              <FieldLabel text="同義、反義、容易混淆" optional />
            </legend>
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
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ghost-button small"
              onClick={() => setRelations((rows) => [...rows, { key: crypto.randomUUID(), kind: 'synonym' }])}
            >
              <Icon name="plus" size={14} /> 加一條關係
            </button>
          </fieldset>

          <div className="form-actions wide-all">
            {message && <p className="message">{message}</p>}
            <button type="button" className="link" onClick={() => setOpen(false)}>
              收起
            </button>
            <button className="primary" type="submit" disabled={!form.trim() || !definition.trim()}>
              加入字卡
            </button>
          </div>
          <IssueList issues={issues} />
        </form>
      )}
      {!open && message && <p className="message">{message}</p>}
    </section>
  )
}
