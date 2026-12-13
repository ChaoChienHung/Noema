import { useState } from 'react'
import type { ContentGraph, Missing } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { Concept } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import type { Settings } from '../settings.ts'
import { attachWord, emptyDraft, splitDefinitions, toExchangeFile } from '../wordDraft.ts'
import { IssueList } from './IssueList.tsx'

function missingText(m: Missing, settings: Settings): string {
  if (m === 'word') return `缺${languageName(settings.learnLang)}的詞`
  return `缺${languageName(settings.systemLang)}定義`
}

/** 鎖住的單字卡／待補概念的標記：寫出缺什麼。 */
export function MissingBadge({ missing, settings }: { missing: Missing[]; settings: Settings }) {
  return (
    <span className="missing-badge" title="資料補齊後才會進複習">
      🔒 {missing.map((m) => missingText(m, settings)).join('、')}
    </span>
  )
}

interface Props {
  graph: ContentGraph
  concept: Concept
  missing: Missing[]
  settings: Settings
  onChange: () => Promise<void>
  onDone?: () => void
}

/**
 * 補資料：缺學習語言的詞、缺系統語言的定義（鎖住的原因），以及選填的系統語言翻譯。
 * 詞與翻譯是「再接一個詞到概念上」；定義寫在學習語言那個詞的詞義上，用系統語言寫。
 * missing 是空的時候，就是單純的「補翻譯」。
 */
export function FillMissing({ graph, concept, missing, settings, onChange, onDone }: Props) {
  const { learnLang, systemLang } = settings
  const [word, setWord] = useState('')
  const [translation, setTranslation] = useState('')
  const [definition, setDefinition] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<{ path: string; message: string }[]>([])

  const needs = (m: Missing) => missing.includes(m)
  // 缺學習語言的詞時，新的詞會一起帶上定義；已經有詞時，定義寫到第一個詞的詞義上
  const firstLearnSense = graph.wordsFor(concept.id, learnLang)[0]?.sense
  const askTranslation = graph.needsTranslation(concept.id, learnLang, systemLang)
  const definitionNeeded = needs('definition') || needs('word')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const draft = emptyDraft()
    const resolutions: Record<string, 'incoming'> = {}
    const definitions = { [systemLang]: definition }
    if (needs('word')) attachWord(graph, draft, concept.id, learnLang, word, { definitions })
    if (askTranslation) attachWord(graph, draft, concept.id, systemLang, translation)
    if (needs('definition') && firstLearnSense && definition.trim()) {
      // 用系統語言寫的定義：學習語言和系統語言相同時是 definition，否則併進 definitionTranslations
      const split = splitDefinitions(learnLang, definitions)
      draft.senses.push({
        ...firstLearnSense,
        ...(split.definition ? { definition: split.definition } : {}),
        ...(split.definitionTranslations
          ? { definitionTranslations: { ...firstLearnSense.definitionTranslations, ...split.definitionTranslations } }
          : {}),
      })
      resolutions[`senses:${firstLearnSense.id}`] = 'incoming'
    }
    if (!draft.senses.length) return
    setBusy(true)
    try {
      await api.importContent(toExchangeFile(draft), { resolutions })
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
          <span className="muted"> · 補齊後才會進複習</span>
        </p>
      )}
      <div className="fill-fields">
        {needs('word') && (
          <label className="field">
            <span className="field-label">{languageName(learnLang)}</span>
            <input lang={learnLang} required value={word} onChange={(e) => setWord(e.target.value)} />
          </label>
        )}
        {definitionNeeded && (
          <label className="field wide">
            <span className="field-label">定義（{languageName(systemLang)}）</span>
            <input lang={systemLang} required value={definition} onChange={(e) => setDefinition(e.target.value)} />
          </label>
        )}
        {askTranslation && (
          <label className="field">
            <span className="field-label">
              翻譯（{languageName(systemLang)}，選填）
            </span>
            <input lang={systemLang} value={translation} onChange={(e) => setTranslation(e.target.value)} />
          </label>
        )}
        <button className="primary" type="submit" disabled={busy}>
          補上
        </button>
      </div>
      {message && <p className="error-text">{message}</p>}
      <IssueList issues={issues} />
    </form>
  )
}
