import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { pages: '分頁', prev: '‹ 上一頁', page: (i: number, n: number) => `第 ${i} / ${n} 頁`, next: '下一頁 ›' },
  en: { pages: 'Pages', prev: '‹ Previous', page: (i: number, n: number) => `Page ${i} of ${n}`, next: 'Next ›' },
  id: { pages: 'Halaman', prev: '‹ Sebelumnya', page: (i: number, n: number) => `Halaman ${i} / ${n}`, next: 'Berikutnya ›' },
  ko: { pages: '페이지', prev: '‹ 이전', page: (i: number, n: number) => `${i} / ${n}페이지`, next: '다음 ›' },
})

/** 清單下面的上一頁／下一頁（卡庫、題庫、內容包共用）；只有一頁時不顯示。index 從 0 起算。 */
export function Pager({ index, total, onGo }: { index: number; total: number; onGo: (index: number) => void }) {
  const m = useMessages(M)
  if (total <= 1) return null
  return (
    <nav className="library-pages" aria-label={m.pages}>
      <button type="button" className="ghost-button" disabled={index === 0} onClick={() => onGo(index - 1)}>
        {m.prev}
      </button>
      <span className="muted small">{m.page(index + 1, total)}</span>
      <button type="button" className="ghost-button" disabled={index >= total - 1} onClick={() => onGo(index + 1)}>
        {m.next}
      </button>
    </nav>
  )
}
