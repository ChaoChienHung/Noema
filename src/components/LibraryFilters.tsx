import { useState, type ReactNode, type Ref } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { usePhone } from '../phone.ts'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'

const M = defineMessages({
  'zh-Hant': { filters: '篩選與排序', open: (n: number) => (n ? `篩選與排序（已套用 ${n} 項）` : '篩選與排序'), show: (n: number) => `看 ${n} 個結果`, clear: '清除篩選', count: (cards: number, words: number) => `${words} 個詞、${cards} 張卡`, select: '選取', done: '完成' },
  en: { filters: 'Filter and sort', open: (n: number) => (n ? `Filter and sort (${n} applied)` : 'Filter and sort'), show: (n: number) => `Show ${n} result${n === 1 ? '' : 's'}`, clear: 'Clear filters', count: (cards: number, words: number) => `${words} word${words === 1 ? '' : 's'}, ${cards} card${cards === 1 ? '' : 's'}`, select: 'Select', done: 'Done' },
  id: { filters: 'Filter dan urutan', open: (n: number) => (n ? `Filter dan urutan (${n} aktif)` : 'Filter dan urutan'), show: (n: number) => `Lihat ${n} hasil`, clear: 'Hapus filter', count: (cards: number, words: number) => `${words} kata, ${cards} kartu`, select: 'Pilih', done: 'Selesai' },
  ko: { filters: '필터 및 정렬', open: (n: number) => (n ? `필터 및 정렬 (${n}개 적용)` : '필터 및 정렬'), show: (n: number) => `결과 ${n}개 보기`, clear: '필터 지우기', count: (cards: number, words: number) => `단어 ${words}개, 카드 ${cards}장`, select: '선택', done: '완료' },
})

/**
 * 卡庫與題庫共用的篩選區。桌面全部攤開（children 是各個選單，meta 是下面那一行）；
 * 手機只留搜尋和一顆「篩選」，選單收進整頁的視窗，一打開就看得到清單。
 */
export function LibraryFilters({ sectionRef, query, onQuery, placeholder, applied, results, onClear, children, meta }: {
  sectionRef: Ref<HTMLElement>
  query: string
  onQuery: (query: string) => void
  placeholder: string
  /** 套用了幾項篩選（不含搜尋與排序） */
  applied: number
  results: number
  onClear: () => void
  children: ReactNode
  meta: ReactNode
}) {
  const m = useMessages(M)
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const search = (
    <label className="search">
      <Icon name="search" size={16} />
      <input type="search" placeholder={placeholder} value={query} onChange={(e) => onQuery(e.target.value)} />
    </label>
  )
  if (!phone)
    return (
      <section className="panel library-filters" ref={sectionRef}>
        {search}
        {children}
        {meta}
      </section>
    )
  return (
    <section className="library-filters" ref={sectionRef}>
      <div className="library-search-row">
        {search}
        <button type="button" className={applied ? 'icon-button library-filter-open is-active' : 'icon-button library-filter-open'} aria-label={m.open(applied)} title={m.filters} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon name="filter" size={18} />
          {applied > 0 && <span className="library-filter-count" aria-hidden="true">{applied}</span>}
        </button>
      </div>
      {meta}
      <Modal open={open} onClose={() => setOpen(false)} title={m.filters} className="filter-page">
        {children}
        <div className="filter-page-actions">
          <button type="button" className="ghost-button" disabled={!applied && !query} onClick={onClear}>
            {m.clear}
          </button>
          <button type="button" className="primary" onClick={() => setOpen(false)}>
            {m.show(results)}
          </button>
        </div>
      </Modal>
    </section>
  )
}

/** 手機卡庫清單上面那一行：平常只寫數量，按「選取」才出現勾選框 */
export function SelectBar({ cards, words, selecting, onSelecting, children }: { cards: number; words: number; selecting: boolean; onSelecting: (on: boolean) => void; children: ReactNode }) {
  const m = useMessages(M)
  return (
    <div className="library-meta">
      {selecting ? children : <span>{m.count(cards, words)}</span>}
      <button type="button" className="link" onClick={() => onSelecting(!selecting)}>
        {selecting ? m.done : m.select}
      </button>
    </div>
  )
}
