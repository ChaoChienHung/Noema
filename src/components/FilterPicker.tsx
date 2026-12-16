import { useCallback, useId, useRef, useState } from 'react'
import { Icon } from './Icon.tsx'
import { useDismiss } from './useDismiss.ts'

export interface FilterOption<T extends string> {
  value: T
  label: string
  /** 右邊的數字，例：到期幾題 */
  count?: number
}

interface Props<T extends string> {
  label: string
  options: FilterOption<T>[]
  selected: readonly T[]
  onChange: (values: T[]) => void
  /** 按「全選」：預設是選所有選項；語言篩選用它存成「全部」（之後新加的語言也算在內） */
  onSelectAll?: () => void
}

/**
 * 多選篩選：按鈕顯示「全部（N）」「k / N」或「沒有選」，展開後有全選、清除、搜尋與可捲動的勾選清單。
 * 選項多（語言、題型越來越多）也不會撐爆版面。點外面或 Esc 關閉。
 */
export function FilterPicker<T extends string>({ label, options, selected, onChange, onSelectAll }: Props<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
  }, [])
  useDismiss(rootRef, open, close)

  const chosen = options.filter((o) => selected.includes(o.value))
  const all = options.length > 0 && chosen.length === options.length
  const summary = all
    ? `全部（${options.length}）`
    : chosen.length === 0
      ? '沒有選'
      : chosen.length === 1
        ? chosen[0].label
        : `${chosen.length} / ${options.length}`
  const q = query.trim().toLocaleLowerCase()
  const visible = options.filter((o) => !q || o.label.toLocaleLowerCase().includes(q) || o.value.toLowerCase().includes(q))

  return (
    <div className="filter-picker" ref={rootRef}>
      <span className="filter-picker-label">{label}</span>
      <button
        type="button"
        className={open ? 'filter-picker-trigger open' : 'filter-picker-trigger'}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${label}：${summary}`}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="filter-picker-summary">{summary}</span>
        <Icon name="chevronDown" size={16} className="select-chevron" />
      </button>
      {open && (
        <div className="filter-picker-menu" id={listId}>
          <div className="filter-picker-actions">
            <button
              type="button"
              className="link small"
              disabled={options.every((o) => selected.includes(o.value))}
              onClick={() => (onSelectAll ? onSelectAll() : onChange(options.map((o) => o.value)))}
            >
              全選
            </button>
            <button type="button" className="link small" disabled={selected.length === 0} onClick={() => onChange([])}>
              清除
            </button>
          </div>
          {options.length > 6 && (
            <label className="search filter-picker-search">
              <Icon name="search" size={14} />
              <input type="search" autoFocus placeholder={`搜尋${label}`} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          )}
          <div className="filter-picker-list" role="group" aria-label={label}>
            {visible.map((o) => (
              <label key={o.value} className="filter-picker-option">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={selected.includes(o.value)}
                  onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value))}
                />
                <span className="filter-picker-option-label">{o.label}</span>
                {o.count !== undefined && <span className="filter-picker-count tabular">{o.count}</span>}
              </label>
            ))}
            {visible.length === 0 && <p className="muted small">沒有符合的選項。</p>}
          </div>
        </div>
      )}
    </div>
  )
}
