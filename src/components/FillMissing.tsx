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
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    badgeTitle: '資料補齊後才會進複習',
    missingDef: (lang: string) => `缺${lang}定義`,
    ambiguous: (form: string) => `「${form}」有好幾個意思，請先選一個`,
    definition: '定義',
    translation: '翻譯',
    startAfter: '補上後開始複習',
    fill: '補上',
  },
  en: {
    badgeTitle: 'Reviewed once the missing data is filled in',
    missingDef: (lang: string) => `No ${lang} definition`,
    ambiguous: (form: string) => `“${form}” has several meanings. Pick one first.`,
    definition: 'Definition',
    translation: 'Translation',
    startAfter: 'Start reviewing after filling in',
    fill: 'Fill in',
  },
  id: { badgeTitle: 'Diulas setelah data dilengkapi', missingDef: (lang: string) => `Definisi ${lang} belum ada`, ambiguous: (form: string) => `“${form}” memiliki beberapa makna. Pilih satu dahulu.`, definition: 'Definisi', translation: 'Terjemahan', startAfter: 'Mulai ulasan setelah dilengkapi', fill: 'Lengkapi' },
  ko: { badgeTitle: '누락된 정보를 채운 후 복습할 수 있습니다', missingDef: (lang: string) => `${lang} 정의 없음`, ambiguous: (form: string) => `“${form}”에 여러 뜻이 있습니다. 먼저 하나를 선택하세요.`, definition: '정의', translation: '번역', startAfter: '입력 후 복습 시작', fill: '입력' },
})

/** 鎖住的單字卡的標記：寫出缺什麼。 */
export function MissingBadge({ missing, settings }: { missing: Missing[]; settings: Settings }) {
  const m = useMessages(M)
  if (!missing.length) return null
  return (
    <span className="missing-badge" title={m.badgeTitle}>
      <Icon name="lock" size={13} />
      {m.missingDef(languageName(settings.systemLang))}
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
  const m = useMessages(M)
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
      setMessage(m.ambiguous(translation.trim()))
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
      if (activate?.checked && missing.length && definition.trim()) await api.setArchived({ itemType: 'sense', itemId: sense.id }, false)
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
        <div className="fill-missing-head">
          <MissingBadge missing={missing} settings={settings} />
        </div>
      )}
      <div className="fill-fields">
        {missing.length > 0 && (
          <label className="field wide">
            <FieldLabel text={m.definition} lang={systemLang} />
            <input lang={systemLang} required value={definition} onChange={(e) => setDefinition(e.target.value)} />
          </label>
        )}
        {askTranslation && (
          <label className="field">
            <FieldLabel text={m.translation} lang={systemLang} optional />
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
            {m.startAfter}
          </label>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {m.fill}
        </button>
      </div>
      {askTranslation && <TranslationChoices graph={graph} settings={settings} text={translation} state={target} />}
      {message && <p className="error-text">{message}</p>}
      <IssueList issues={issues} />
    </form>
  )
}
