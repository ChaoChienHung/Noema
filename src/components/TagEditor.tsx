import { useId, useState } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { addTag, isUserTag } from '../../shared/tags.ts'
import { useMessages } from '../i18n.ts'
import { Icon } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': {
    add: '標籤',
    placeholder: '輸入或選一個標籤…',
    remove: (tag: string) => `移除標籤「${tag}」`,
  },
  en: {
    add: 'Tag',
    placeholder: 'Type or pick a tag…',
    remove: (tag: string) => `Remove tag “${tag}”`,
  },
})

interface Props {
  tags: readonly string[]
  /** 其他卡已經用過的標籤，輸入時當建議 */
  known: readonly string[]
  /** 沒給就只顯示、不能改 */
  onSave?: (tags: string[]) => Promise<void>
}

/** 標籤膠囊：只顯示使用者自己的標籤（系統標籤保留在資料裡、不顯示）；可新增（可以是新的）與移除。 */
export function TagEditor({ tags, known, onSave }: Props) {
  const m = useMessages(M)
  const listId = useId()
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = tags.filter(isUserTag)

  const save = async (next: string[]) => {
    if (!onSave || busy) return
    setBusy(true)
    try {
      await onSave(next)
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    const next = addTag(tags, text)
    setText('')
    setAdding(false)
    if (next.length !== tags.length) await save(next)
  }

  return (
    <>
      {shown.map((t) => (
        <span key={t} className="tag user-tag">
          {t}
          {onSave && (
            <button type="button" className="tag-remove" aria-label={m.remove(t)} disabled={busy} onClick={() => void save(tags.filter((x) => x !== t))}>
              <Icon name="close" size={10} />
            </button>
          )}
        </span>
      ))}
      {onSave &&
        (adding ? (
          <form
            className="tag-add-form"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <input
              autoFocus
              list={listId}
              value={text}
              placeholder={m.placeholder}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setAdding(false)
              }}
              onBlur={() => {
                if (!text.trim()) setAdding(false)
              }}
            />
            <datalist id={listId}>
              {known
                .filter((t) => !tags.includes(t))
                .map((t) => (
                  <option key={t} value={t} />
                ))}
            </datalist>
          </form>
        ) : (
          <button type="button" className="tag tag-add" disabled={busy} onClick={() => setAdding(true)}>
            <Icon name="plus" size={10} /> {m.add}
          </button>
        ))}
    </>
  )
}
