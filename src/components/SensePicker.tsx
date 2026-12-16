import { useMemo, useState } from 'react'
import { definitionIn, type ContentGraph, type WordSense } from '../../shared/graph.ts'
import { searchForms } from '../../shared/similarForms.ts'
import { languageName } from '../../shared/languages.ts'
import { senseGloss, senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import type { Target } from '../wordDraft.ts'
import { NEW_SENSE, type useTranslationTarget } from '../useTranslationTarget.ts'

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
  const gloss = senseGloss(graph, word, settings)
  return (
    <span className="sense-option">
      <span lang={word.lexeme.lang}>{senseTitle(graph, word)}</span>
      {!bare && (gloss ? <span className="chip-note">{gloss}</span> : <span className="chip-pending">已鎖定</span>)}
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
        placeholder={`搜尋或新增${languageName(lang)}的詞…`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel?.()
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
              ＋ {exists ? `「${query.trim()}」的新意思（已鎖定）` : `新增${languageName(lang)} 的「${query.trim()}」（已鎖定）`}
            </button>
          </li>
        </ul>
      )}
      {onCancel && (
        <button type="button" className="link small" onClick={onCancel}>
          取消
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
  if (state.candidates.length < 2) return null
  const value = state.target?.kind === 'existing' ? state.target.senseId : state.target ? NEW_SENSE : undefined
  return (
    <div className="attach wide-all" role="radiogroup" aria-label="翻譯接到哪個意思">
      <p className="small">「{text.trim()}」有好幾個意思，翻譯要接到哪一個？</p>
      {state.candidates.map((c) => (
        <label key={c.sense.id} className="attach-option small">
          <input type="radio" checked={value === c.sense.id} onChange={() => state.setChosen(c.sense.id)} />
          <SenseOption graph={graph} word={c} settings={settings} />
        </label>
      ))}
      <label className="attach-option small">
        <input type="radio" checked={value === NEW_SENSE} onChange={() => state.setChosen(NEW_SENSE)} />
        新的意思（已鎖定）
      </label>
    </div>
  )
}
