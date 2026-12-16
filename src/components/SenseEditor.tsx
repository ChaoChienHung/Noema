import { useState } from 'react'
import { noteIn, withNoteIn, type ContentGraph, type WordSense } from '../../shared/graph.ts'

import type { Sense } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import type { Settings } from '../settings.ts'
import { exampleOf, toExchangeFile } from '../wordDraft.ts'
import { FieldLabel } from './FieldLabel.tsx'
import { langInText } from '../langInText.ts'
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
 * 編輯一個詞義，欄位規則和新增單字相同（docs/design/card-language-design.md〈新增卡片〉）：
 * - 系統語言的定義（必填）；詞和系統語言不同語言時，多一個選填的原文定義。
 * - 用法說明編輯的是系統語言那一份（noteIn），其他語言的版本保留不動。
 * - 例句是原文，詞和系統語言不同語言時可附系統語言的翻譯。
 * 寫入走一般的匯入流程，以這份為準覆蓋原本的詞義。
 */
export function SenseEditor({ word, settings, onChange, onDone }: Props) {
  const { lexeme, sense } = word
  const { systemLang } = settings
  const sameLang = lexeme.lang === systemLang
  const mono = sameLang
  const system = langInText(systemLang)
  const own = langInText(lexeme.lang)
  const [definition, setDefinition] = useState((sameLang ? sense.definition : sense.definitionTranslations?.[systemLang]) ?? '')
  const [ownDefinition, setOwnDefinition] = useState(sameLang ? '' : (sense.definition ?? ''))
  const [note, setNote] = useState(noteIn(word, systemLang) ?? '')
  const [examples, setExamples] = useState(
    sense.examples.map((ex) => ({ key: crypto.randomUUID(), text: ex.text, translation: ex.translations?.[systemLang] ?? '', rest: ex.translations })),
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])

  function build(): Sense {
    const { definition: _d, definitionTranslations: _t, note: _n, noteTranslations: _nt, ...rest } = withNoteIn(word, systemLang, note)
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
      ...(_n ? { note: _n } : {}),
      ...(_nt ? { noteTranslations: _nt } : {}),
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
        <textarea
          className="prose-input"
          rows={2}
          lang={systemLang}
          required
          placeholder={`用${system}寫，必填`}
          value={definition}
          onChange={(e) => setDefinition(e.target.value)}
        />
      </label>
      {!sameLang && (
        <label className="field">
          <FieldLabel text="定義" lang={lexeme.lang} optional />
          <textarea
            className="prose-input"
            rows={2}
            lang={lexeme.lang}
            placeholder={`用${own}寫，選填`}
            value={ownDefinition}
            onChange={(e) => setOwnDefinition(e.target.value)}
          />
        </label>
      )}
      <label className="field">
        <FieldLabel text="用法說明" lang={systemLang} optional />
        <textarea
          className="prose-input"
          rows={2}
          lang={systemLang}
          placeholder={`用${system}寫，選填：語感、搭配詞、正式程度、地區差異…`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="field">
        <FieldLabel text="例句" optional />
        {examples.map((ex) => (
          <div key={ex.key} className="example-edit">
            <div className="example-edit-fields">
              <label className="field">
                <span className="example-input-label">原文 · {own.trim()}</span>
                <input lang={lexeme.lang} placeholder={`${own}的句子`.trim()} value={ex.text} onChange={(e) => updateExample(ex.key, { text: e.target.value })} />
              </label>
              {!mono && (
                <label className="field">
                <span className="example-input-label">翻譯 · {system.trim()}</span>
                <input
                  lang={systemLang}
                  placeholder={`${system}翻譯，選填`.trim()}
                  value={ex.translation}
                  onChange={(e) => updateExample(ex.key, { translation: e.target.value })}
                />
                </label>
              )}
            </div>
            <button
              type="button"
              className="icon-button example-remove"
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
        <button className="primary" type="submit" disabled={busy || !definition.trim()}>
          儲存
        </button>
      </div>
      <IssueList issues={issues} />
    </form>
  )
}
