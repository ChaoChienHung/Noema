import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { addTag, isUserTag } from '../../shared/tags.ts'
import { useMessages } from '../i18n.ts'
import { Icon } from './Icon.tsx'
import { useDismiss } from './useDismiss.ts'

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
  id: { add: 'Tag', placeholder: 'Ketik atau pilih tag…', remove: (tag: string) => `Hapus tag “${tag}”` },
  ko: { add: '태그', placeholder: '태그를 입력하거나 선택하세요…', remove: (tag: string) => `태그 “${tag}” 제거` },
})

interface TagInputProps {
  value: string
  onChange: (value: string) => void
  suggestions: readonly string[]
  placeholder: string
  onSubmit: (value: string) => void
  onCancel: () => void
  className?: string
  /** 往下展開容易超出畫面時（例如浮在底部的多選動作列），改往上展開 */
  dropUp?: boolean
}

/**
 * 帶自訂建議清單的標籤輸入框：不用原生 <datalist>（展開清單無法套用 design tokens），
 * 鍵盤支援 ↑↓ 挑選建議、Enter 送出（輸入法組字中不攔截）、Esc 關閉。
 */
export function TagInput({ value, onChange, suggestions, placeholder, onSubmit, onCancel, className, dropUp }: TagInputProps) {
  const listId = useId()
  const rootRef = useRef<HTMLFormElement>(null)
  const [open, setOpen] = useState(true)
  const [active, setActive] = useState(-1)

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase()
    return q ? suggestions.filter((t) => t.toLowerCase().includes(q)) : suggestions
  }, [suggestions, value])

  const dismiss = useCallback(() => {
    if (!value.trim()) onCancel()
    else setOpen(false)
  }, [value, onCancel])

  useDismiss(rootRef, true, dismiss)

  const showList = open && matches.length > 0

  return (
    <form
      ref={rootRef}
      className={['tag-add-form', className ?? ''].join(' ').trim()}
      onSubmit={(e) => {
        e.preventDefault()
        const picked = active >= 0 && active < matches.length ? matches[active] : value
        onSubmit(picked)
      }}
    >
      <input
        type="text"
        autoFocus
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={showList ? listId : undefined}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value)
          setActive(-1)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          } else if (e.key === 'ArrowDown' && matches.length > 0) {
            e.preventDefault()
            setOpen(true)
            setActive((i) => Math.min(matches.length - 1, i + 1))
          } else if (e.key === 'ArrowUp' && matches.length > 0) {
            e.preventDefault()
            setActive((i) => Math.max(-1, i - 1))
          }
        }}
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className={dropUp ? 'select-list tag-suggestions drop-up' : 'select-list tag-suggestions'}
        >
          {matches.map((t, i) => (
            <li
              key={t}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'select-option active' : 'select-option'}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => onSubmit(t)}
            >
              <span>{t}</span>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}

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
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = tags.filter(isUserTag)
  const suggestions = useMemo(() => known.filter((t) => !tags.includes(t)), [known, tags])

  const save = async (next: string[]) => {
    if (!onSave || busy) return
    setBusy(true)
    try {
      await onSave(next)
    } finally {
      setBusy(false)
    }
  }

  const submit = async (raw: string) => {
    const next = addTag(tags, raw)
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
          <TagInput
            value={text}
            onChange={setText}
            suggestions={suggestions}
            placeholder={m.placeholder}
            onSubmit={(raw) => void submit(raw)}
            onCancel={() => {
              setText('')
              setAdding(false)
            }}
          />
        ) : (
          <button type="button" className="tag tag-add" disabled={busy} onClick={() => setAdding(true)}>
            <Icon name="plus" size={10} /> {m.add}
          </button>
        ))}
    </>
  )
}
