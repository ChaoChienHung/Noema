import { useCallback, useId, useRef, useState } from 'react'
import { Icon } from './Icon.tsx'
import { useDismiss } from './useDismiss.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { all: (n: number) => `全部（${n}）`, none: '沒有選', selectAll: '全選', clear: '清除', search: (label: string) => `搜尋${label}`, noMatch: '沒有符合的選項。' },
  en: { all: (n: number) => `All (${n})`, none: 'None selected', selectAll: 'Select all', clear: 'Clear', search: (label: string) => `Search ${label.toLowerCase()}`, noMatch: 'No matching options.' },
  id: { all: (n: number) => `Semua (${n})`, none: 'Belum dipilih', selectAll: 'Pilih semua', clear: 'Hapus pilihan', search: (label: string) => `Cari ${label}`, noMatch: 'Tidak ada pilihan yang cocok.' },
  ko: { all: (n: number) => `전체 (${n})`, none: '선택 없음', selectAll: '모두 선택', clear: '지우기', search: (label: string) => `${label} 검색`, noMatch: '일치하는 항목이 없습니다.' },
})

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
  const m = useMessages(M)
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
    ? m.all(options.length)
    : chosen.length === 0
      ? m.none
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
              {m.selectAll}
            </button>
            <button type="button" className="link small" disabled={selected.length === 0} onClick={() => onChange([])}>
              {m.clear}
            </button>
          </div>
          {options.length > 6 && (
            <label className="search filter-picker-search">
              <Icon name="search" size={14} />
              <input type="search" autoFocus placeholder={m.search(label)} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          )}
          <div className="filter-picker-list" role="group" aria-label={label}>
            {visible.map((o) => (
              <label key={o.value} className="filter-picker-option">
                <input
                  type="checkbox"
                 
                  checked={selected.includes(o.value)}
                  onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value))}
                />
                <span className="filter-picker-option-label">{o.label}</span>
                {o.count !== undefined && <span className="filter-picker-count tabular">{o.count}</span>}
              </label>
            ))}
            {visible.length === 0 && <p className="muted small">{m.noMatch}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
