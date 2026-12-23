import { CARD_STATE_LABELS } from '../cardStatus.ts'
import { useMemo, useState } from 'react'
import { definitionIn, type ContentGraph, type WordSense } from '../../shared/graph.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { languageName } from '../../shared/languages.ts'
import { senseGloss, senseTitle, UNSURE_LABEL } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import type { Target } from '../wordDraft.ts'
import { NEW_SENSE, type useTranslationTarget } from '../useTranslationTarget.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    locked: CARD_STATE_LABELS['zh-Hant'].locked,
    unregistered: '未新增',
    search: (lang: string) => `搜尋或新增${lang}的詞…`,
    newSense: (form: string) => `「${form}」的新意思（已鎖定）`,
    newWord: (lang: string, form: string) => `連到${lang}的「${form}」（還沒新增的詞，不放卡庫）`,
    cancel: '取消',
    attach: '翻譯接到哪個意思',
    which: (form: string) => `「${form}」有好幾個意思，翻譯要接到哪一個？`,
    newMeaning: '新的意思（已鎖定）',
  },
  en: {
    locked: CARD_STATE_LABELS.en.locked,
    unregistered: 'Not added',
    search: (lang: string) => `Search or add a word (${lang})…`,
    newSense: (form: string) => `New meaning of “${form}” (locked)`,
    newWord: (lang: string, form: string) => `Link ${lang} “${form}” (not added yet; kept out of the library)`,
    cancel: 'Cancel',
    attach: 'Which meaning the translation attaches to',
    which: (form: string) => `“${form}” has several meanings. Which one does the translation belong to?`,
    newMeaning: 'A new meaning (locked)',
  },
  id: { locked: CARD_STATE_LABELS.id.locked, unregistered: 'Belum ditambahkan', search: (lang: string) => `Cari atau tambah kata (${lang})…`, newSense: (form: string) => `Makna baru “${form}” (terkunci)`, newWord: (lang: string, form: string) => `Hubungkan ${lang} “${form}” (belum ditambahkan)`, cancel: 'Batal', attach: 'Pilih makna untuk terjemahan', which: (form: string) => `“${form}” memiliki beberapa makna. Pilih makna untuk terjemahan.`, newMeaning: 'Makna baru (terkunci)' },
  ko: { locked: CARD_STATE_LABELS.ko.locked, unregistered: '추가 전', search: (lang: string) => `${lang} 단어 검색 또는 추가…`, newSense: (form: string) => `“${form}”의 새 뜻 (잠김)`, newWord: (lang: string, form: string) => `${lang} “${form}” 연결 (아직 추가되지 않음)`, cancel: '취소', attach: '번역을 연결할 뜻', which: (form: string) => `“${form}”에 여러 뜻이 있습니다. 번역을 연결할 뜻을 고르세요.`, newMeaning: '새 뜻 (잠김)' },
})

/** 選詞義時顯示的文字：詞（同形有多個意思時加編號）＋分辨意思用的小字。 */
export function SenseOption({
  graph,
  word,
  settings,
  bare,
}: {
  graph: ContentGraph
  word: WordSense
  settings: Settings
  /** 只顯示詞，不顯示釋義（例：翻譯本身就是系統語言，不用再解釋） */
  bare?: boolean
}) {
  const m = useMessages(M)
  const { unsure } = useMessages(UNSURE_LABEL)
  const gloss = senseGloss(graph, word, settings)
  return (
    <span className="sense-option">
      <span lang={word.lexeme.lang}>{senseTitle(graph, word)}</span>
      {graph.isUnregistered(word.lexeme.id) ? (
        <span className="chip-pending">{graph.unsureWord(word.lexeme.id) ? unsure : m.unregistered}</span>
      ) : (
        !bare && (gloss ? <span className="chip-note">{gloss}</span> : <span className="chip-pending">{m.locked}</span>)
      )}
    </span>
  )
}

interface PickerProps {
  graph: ContentGraph
  settings: Settings
  /** 只找這個語言的詞義 */
  lang: string
  /** 不列出的詞義（自己、已經連上的） */
  exclude?: ReadonlySet<string>
  onPick: (target: Target) => void
  onCancel?: () => void
}

/**
 * 關係的另一端：搜尋某語言的詞義；沒找到就當場新增（新的詞義還沒有定義，是一張已鎖定的卡）。
 * 搜尋和新增卡片的推薦用同一套（shared/similarForms.ts 的 searchForms）：比對寫法，也比對意思（系統語言定義、翻譯），
 * 所以打中文意思也找得到印尼文的詞。
 * 已經有這個詞時，新增的是它的新意思。
 */
export function SensePicker({ graph, settings, lang, exclude, onPick, onCancel }: PickerProps) {
  const m = useMessages(M)
  const [query, setQuery] = useState('')
  const q = query.trim()
  const results = useMemo(() => {
    if (!q) return []
    const words = graph.words(lang).filter((w) => !exclude?.has(w.sense.id))
    const meanings = (w: WordSense) => [
      definitionIn(w, settings.systemLang) ?? '',
      ...graph.translations(w.sense.id, settings.systemLang).map((t) => t.lexeme.form),
    ]
    return searchForms(q, words, (w) => w.lexeme.form, meanings).map((h) => h.item)
  }, [graph, lang, exclude, q, settings.systemLang])
  const exists = graph.lexemesByForm(lang, query).length > 0

  return (
    <div className="target-picker">
      <input
        type="search"
        autoFocus
        lang={lang}
        placeholder={m.search(languageName(lang))}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel?.()
          if (e.key === 'Enter') e.preventDefault()
        }}
      />
      {q && (
        <ul className="picker-results">
          {results.map((w) => (
            <li key={w.sense.id}>
              <button type="button" onClick={() => onPick({ kind: 'existing', senseId: w.sense.id })}>
                <SenseOption graph={graph} word={w} settings={settings} />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="picker-new" onClick={() => onPick({ kind: 'new', lang, form: query.trim() })}>
              ＋ {exists ? m.newSense(query.trim()) : m.newWord(languageName(lang), query.trim())}
            </button>
          </li>
        </ul>
      )}
      {onCancel && (
        <button type="button" className="link small" onClick={onCancel}>
          {m.cancel}
        </button>
      )}
    </div>
  )
}

/** 翻譯對到好幾個意思時的選項。 */
export function TranslationChoices({
  graph,
  settings,
  text,
  state,
}: {
  graph: ContentGraph
  settings: Settings
  text: string
  state: ReturnType<typeof useTranslationTarget>
}) {
  const m = useMessages(M)
  if (state.candidates.length < 2) return null
  const value = state.target?.kind === 'existing' ? state.target.senseId : state.target ? NEW_SENSE : undefined
  return (
    <div className="attach wide-all" role="radiogroup" aria-label={m.attach}>
      <p className="small">{m.which(text.trim())}</p>
      {state.candidates.map((c) => (
        <label key={c.sense.id} className="attach-option small">
          <input type="radio" checked={value === c.sense.id} onChange={() => state.setChosen(c.sense.id)} />
          <SenseOption graph={graph} word={c} settings={settings} />
        </label>
      ))}
      <label className="attach-option small">
        <input type="radio" checked={value === NEW_SENSE} onChange={() => state.setChosen(NEW_SENSE)} />
        {m.newMeaning}
      </label>
    </div>
  )
}
