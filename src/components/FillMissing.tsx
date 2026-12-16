import { useState } from 'react'
import type { ContentGraph, Missing, WordSense } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { api, ApiError } from '../api.ts'
import type { Settings } from '../settings.ts'
import { emptyDraft, relate, resolveTarget, splitDefinitions, toExchangeFile } from '../wordDraft.ts'
import { IssueList } from './IssueList.tsx'
import { TranslationChoices } from './SensePicker.tsx'
import { useTranslationTarget } from '../useTranslationTarget.ts'
import { FieldLabel } from './FieldLabel.tsx'

/** 鎖住的單字卡的標記：寫出缺什麼。 */
export function MissingBadge({ missing, settings }: { missing: Missing[]; settings: Settings }) {
  if (!missing.length) return null
  return (
    <span className="missing-badge" title="資料補齊後才會進複習">
      🔒 缺{languageName(settings.systemLang)}定義
    </span>
  )
}

interface Props {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  onChange: () => Promise<void>
  onDone?: () => void
  /** 還沒啟用的卡：「補上後開始複習」勾選框（按了卡片的「解鎖」就是勾上的） */
  activate?: { checked: boolean; set: (v: boolean) => void }
}

/**
 * 補資料：缺系統語言的定義（鎖住的原因），以及雙語模式下選填的翻譯。
 * 定義寫在這個詞義上；翻譯是連到系統語言的一個詞義（跨語言的同義詞），沒有那個詞就新增一個已鎖定的。
 * 不缺定義時，就是單純的「補翻譯」。
 */
export function FillMissing({ graph, word, settings, onChange, onDone, activate }: Props) {
  const { systemLang } = settings
  const { sense, lexeme } = word
  const [translation, setTranslation] = useState('')
  const [definition, setDefinition] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])
  const target = useTranslationTarget(graph, systemLang, translation)

  const missing = graph.missing(sense.id, systemLang)
  const askTranslation = lexeme.lang !== systemLang && graph.needsTranslation(sense.id, systemLang)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (target.ambiguous) {
      setMessage(`「${translation.trim()}」有好幾個意思，請先選一個`)
      return
    }
    const draft = emptyDraft()
    const resolutions: Record<string, 'incoming'> = {}
    if (missing.length && definition.trim()) {
      // 用系統語言寫的定義：和詞同語言時是 definition，否則併進 definitionTranslations
      const split = splitDefinitions(lexeme.lang, { [systemLang]: definition })
      draft.senses.push({
        ...sense,
        ...(split.definition ? { definition: split.definition } : {}),
        ...(split.definitionTranslations
          ? { definitionTranslations: { ...sense.definitionTranslations, ...split.definitionTranslations } }
          : {}),
      })
      resolutions[`senses:${sense.id}`] = 'incoming'
    }
    if (askTranslation && target.target) {
      const other = resolveTarget(graph, draft, target.target)
      if (other) relate(graph, draft, sense.id, 'translation', other)
    }
    if (!draft.senses.length && !draft.relations.length) return
    setBusy(true)
    try {
      await api.importContent(toExchangeFile(draft), { resolutions })
      if (activate?.checked && missing.length && definition.trim()) await api.setLocked({ itemType: 'sense', itemId: sense.id }, false)
      setMessage(undefined)
      setIssues([])
      onDone?.()
      await onChange()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
      setIssues(err instanceof ApiError ? err.issues : [])
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="fill-missing" onSubmit={(e) => void submit(e)}>
      {missing.length > 0 && (
        <p className="small">
          <MissingBadge missing={missing} settings={settings} />
          <span className="muted"> · 補上後就能用；加入複習才會排程</span>
        </p>
      )}
      <div className="fill-fields">
        {missing.length > 0 && (
          <label className="field wide">
            <FieldLabel text="定義" lang={systemLang} />
            <input lang={systemLang} required value={definition} onChange={(e) => setDefinition(e.target.value)} />
          </label>
        )}
        {askTranslation && (
          <label className="field">
            <FieldLabel text="翻譯" lang={systemLang} optional />
            <input
              lang={systemLang}
              value={translation}
              onChange={(e) => {
                setTranslation(e.target.value)
                target.setChosen(undefined)
              }}
            />
          </label>
        )}
        {activate && missing.length > 0 && (
          <label className="mastered-toggle">
            <input type="checkbox" checked={activate.checked} onChange={(e) => activate.set(e.target.checked)} />
            補上後開始複習
          </label>
        )}
        <button className="primary" type="submit" disabled={busy}>
          補上
        </button>
      </div>
      {askTranslation && <TranslationChoices graph={graph} settings={settings} text={translation} state={target} />}
      {message && <p className="error-text">{message}</p>}
      <IssueList issues={issues} />
    </form>
  )
}
