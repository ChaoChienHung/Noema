import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({ 'zh-Hant': { view: '查看' }, en: { view: 'View' } })
/**
 * 卡庫裡已經有的詞的推薦清單（新增卡片的單字欄、翻譯欄共用）。點詞就選用它；有「查看」時可以在詞庫打開。
 * 比對在 shared/similarForms.ts 的 searchForms，挑選器也用同一套。
 */
export interface WordSuggestion {
  id: string
  form: string
  lang: string
  /** 狀態、意思等小字 */
  info?: string
}

export function WordSuggestions({
  title,
  items,
  pickLabel,
  onPick,
  onView,
}: {
  title: string
  items: WordSuggestion[]
  /** 點詞時做什麼（滑鼠提示用），例：「改用這個詞」 */
  pickLabel: (form: string) => string
  onPick: (item: WordSuggestion) => void
  onView?: (item: WordSuggestion) => void
}) {
  const m = useMessages(M)
  if (!items.length) return null
  return (
    <div className="similar-words wide-all">
      <p className="similar-words-title">{title}</p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="link similar-word-form" lang={item.lang} title={pickLabel(item.form)} onClick={() => onPick(item)}>
              {item.form}
            </button>
            {item.info && <span className="similar-word-info">{item.info}</span>}
            {onView && (
              <button type="button" className="link small" onClick={() => onView(item)}>
                {m.view}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
