import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './Icon.tsx'
import { useDismiss } from './useDismiss.ts'

export interface SelectOption {
  value: string
  label: string
  /** 選項右側的淡色補充，例如語言代碼 */
  hint?: string
}

interface Props {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  /** 沒有可見標籤時給螢幕閱讀器的名稱 */
  ariaLabel?: string
  /** 與外部 <span id> 標籤連結 */
  labelId?: string
  className?: string
}

/**
 * 自訂下拉選單：取代瀏覽器原生 <select>，讓展開後的清單也跟著 design tokens 走。
 * 鍵盤：↑↓ 移動、Home/End、Enter/空白鍵選擇、Esc 關閉、輸入字首跳到該選項。
 */
export function Select({ value, options, onChange, ariaLabel, labelId, className }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const selected = options[selectedIndex]

  const close = useCallback(() => setOpen(false), [])
  useDismiss(rootRef, open, close)

  const openList = () => {
    setActive(selectedIndex)
    setOpen(true)
  }

  const choose = (index: number) => {
    const option = options[index]
    if (option && option.value !== value) onChange(option.value)
    setOpen(false)
    buttonRef.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const last = options.length - 1
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        openList()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActive((i) => Math.min(last, i + 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActive((i) => Math.max(0, i - 1))
        break
      case 'Home':
        e.preventDefault()
        setActive(0)
        break
      case 'End':
        e.preventDefault()
        setActive(last)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        choose(active)
        break
      case 'Tab':
        setOpen(false)
        break
      default:
        if (e.key.length === 1) {
          const key = e.key.toLowerCase()
          const next = options.findIndex((o, i) => i > active && o.label.toLowerCase().startsWith(key))
          const wrap = options.findIndex((o) => o.label.toLowerCase().startsWith(key))
          const target = next >= 0 ? next : wrap
          if (target >= 0) setActive(target)
        }
    }
  }

  return (
    <div className={['select', open ? 'open' : '', className ?? ''].join(' ').trim()} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={labelId}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
      >
        <span className="select-value">{selected?.label}</span>
        <Icon name="chevronDown" size={16} className="select-chevron" />
      </button>
      {open && (
        <ul className="select-list" role="listbox" id={listId} aria-label={ariaLabel} aria-labelledby={labelId}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={i === active ? 'select-option active' : 'select-option'}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span>{o.label}</span>
              {o.hint && <span className="select-hint">{o.hint}</span>}
              {o.value === value && <Icon name="check" size={16} className="select-check" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
