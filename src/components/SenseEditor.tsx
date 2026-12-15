import { useState } from 'react'
import type { ContentGraph, WordSense } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { Sense } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { isMonolingual, type Settings } from '../settings.ts'
import { exampleOf, toExchangeFile } from '../wordDraft.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'

interface Props {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  onChange: () => Promise<void>
  onDone: () => void
}

/**
 * 編輯一個詞義：系統語言的定義、用法說明、例句（可附系統語言的翻譯）。
 * 詞本身語言的定義是選填，按了「加…定義」才出現（需要時才填，不一次要求好幾種語言）。
 * 寫入走一般的匯入流程，以這份為準覆蓋原本的詞義。
 */
export function SenseEditor({ word, settings, onChange, onDone }: Props) {
  const { lexeme, sense } = word
  const { systemLang } = settings
  const mono = isMonolingual(settings)
  const sameLang = lexeme.lang === systemLang
  const [definition, setDefinition] = useState((sameLang ? sense.definition : sense.definitionTranslations?.[systemLang]) ?? '')
  const [ownDefinition, setOwnDefinition] = useState(sameLang ? '' : (sense.definition ?? ''))
  const [showOwn, setShowOwn] = useState(!sameLang && !!sense.definition)
  const [note, setNote] = useState(sense.note ?? '')
  const [examples, setExamples] = useState(
    sense.examples.map((ex) => ({ key: crypto.randomUUID(), text: ex.text, translation: ex.translations?.[systemLang] ?? '', rest: ex.translations })),
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])

  function build(): Sense {
    const { definition: _d, definitionTranslations: _t, note: _n, ...rest } = sense
    const translations = { ...sense.definitionTranslations }
    let own: string | undefined
    if (sameLang) own = definition.trim() || undefined
    else {
      own = ownDefinition.trim() || undefined
      if (definition.trim()) translations[systemLang] = definition.trim()
      else delete translations[systemLang]
    }
    return {
      ...rest,
      ...(own ? { definition: own } : {}),
      ...(Object.keys(translations).length ? { definitionTranslations: translations } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      examples: examples
        .filter((ex) => ex.text.trim())
        .map((ex) => {
          const others = Object.fromEntries(Object.entries(ex.rest ?? {}).filter(([l]) => l !== systemLang))
          return exampleOf(ex.text, mono ? others : { ...others, [systemLang]: ex.translation })
        }),
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api.importContent(toExchangeFile({ lexemes: [], senses: [build()], relations: [] }), {
        resolutions: { [`senses:${sense.id}`]: 'incoming' },
      })
      onDone()
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  const updateExample = (key: string, patch: Partial<{ text: string; translation: string }>) =>
    setExamples((list) => list.map((ex) => (ex.key === key ? { ...ex, ...patch } : ex)))

  return (
    <form className="sense-editor" onSubmit={(e) => void submit(e)}>
      <label className="field">
        <FieldLabel text="定義" lang={systemLang} />
        <textarea className="prose-input" rows={2} lang={systemLang} value={definition} onChange={(e) => setDefinition(e.target.value)} />
      </label>
      {!sameLang &&
        (showOwn ? (
          <label className="field">
            <FieldLabel text="定義" lang={lexeme.lang} optional />
            <textarea className="prose-input" rows={2} lang={lexeme.lang} value={ownDefinition} onChange={(e) => setOwnDefinition(e.target.value)} />
          </label>
        ) : (
          <button type="button" className="ghost-button small" onClick={() => setShowOwn(true)}>
            <Icon name="plus" size={14} /> 加{languageName(lexeme.lang)}的定義
          </button>
        ))}
      <label className="field">
        <FieldLabel text="用法說明" optional />
        <textarea
          className="prose-input"
          rows={2}
          placeholder="語感、搭配詞、正式程度、地區差異…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="field">
        <FieldLabel text="例句" optional />
        {examples.map((ex) => (
          <div key={ex.key} className="example-edit">
            <div className="example-edit-fields">
              <input lang={lexeme.lang} placeholder="例句" value={ex.text} onChange={(e) => updateExample(ex.key, { text: e.target.value })} />
              {!mono && (
                <input
                  lang={systemLang}
                  placeholder={`翻譯（${languageName(systemLang)}，選填）`}
                  value={ex.translation}
                  onChange={(e) => updateExample(ex.key, { translation: e.target.value })}
                />
              )}
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="刪除這個例句"
              onClick={() => setExamples((list) => list.filter((x) => x.key !== ex.key))}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="ghost-button small"
          onClick={() => setExamples((list) => [...list, { key: crypto.randomUUID(), text: '', translation: '', rest: undefined }])}
        >
          <Icon name="plus" size={14} /> 加例句
        </button>
      </div>
      <div className="form-actions">
        {message && <p className="error-text">{message}</p>}
        <button type="button" className="link" onClick={onDone}>
          取消
        </button>
        <button className="primary" type="submit" disabled={busy}>
          儲存
        </button>
      </div>
      <IssueList issues={issues} />
    </form>
  )
}
