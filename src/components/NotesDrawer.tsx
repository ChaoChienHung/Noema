import { useEffect, useState } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { NotesView } from '../modules/NotesView.tsx'
import { Icon } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': {
    title: '隨手筆記',
    expand: '展開兩欄檢視',
    collapse: '收窄側邊抽屜',
    close: '關閉筆記',
    hint: '⌘. / Ctrl+.',
  },
  en: {
    title: 'Quick notes',
    expand: 'Expand to two columns',
    collapse: 'Collapse to side drawer',
    close: 'Close notes',
    hint: '⌘. / Ctrl+.',
  },
  id: { title: 'Catatan cepat', expand: 'Perluas menjadi dua kolom', collapse: 'Perkecil ke laci samping', close: 'Tutup catatan', hint: '⌘. / Ctrl+.' },
  ko: { title: '빠른 메모', expand: '두 열로 펼치기', collapse: '측면 서랍으로 접기', close: '메모 닫기', hint: '⌘. / Ctrl+.' },
})

interface Props {
  open: boolean
  onClose: () => void
}

/**
 * 右側滑出筆記抽屜：在任何頁面都能隨時點開（或按 Cmd/Ctrl+.），不跳出目前的複習或閱讀進度；
 * 桌面側邊模式不加遮罩、可一邊對照左側卡片一邊書寫，也支援右上角一鍵展開為寬版兩欄。
 */
export function NotesDrawer({ open, onClose }: Props) {
  const m = useMessages(M)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <aside
      className={expanded ? 'notes-drawer is-expanded' : 'notes-drawer'}
      role="dialog"
      aria-label={m.title}
    >
      <header className="notes-drawer-head">
        <div className="notes-drawer-title">
          <Icon name="note" size={17} />
          <h2>{m.title}</h2>
          <span className="muted small notes-drawer-kbd">{m.hint}</span>
        </div>
        <div className="notes-drawer-controls">
          <button
            type="button"
            className="icon-button notes-drawer-expand"
            aria-label={expanded ? m.collapse : m.expand}
            title={expanded ? m.collapse : m.expand}
            onClick={() => setExpanded((v) => !v)}
          >
            <Icon name="expand" size={15} />
          </button>
          <button type="button" className="icon-button" aria-label={m.close} title={m.close} onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>
      <div className="notes-drawer-body">
        <NotesView compact={!expanded} />
      </div>
    </aside>
  )
}
