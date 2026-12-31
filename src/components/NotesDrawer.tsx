import { useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { usePhone } from '../phone.ts'
import { useTopModal } from '../modalLayer.ts'
import { NotesView } from '../modules/NotesView.tsx'
import { Icon } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': {
    title: '隨手筆記',
    expand: '放大成視窗',
    collapse: '縮回側邊',
    close: '關閉筆記',
    hint: '⌘. / Ctrl+.',
  },
  en: {
    title: 'Quick notes',
    expand: 'Open as a window',
    collapse: 'Back to the side',
    close: 'Close notes',
    hint: '⌘. / Ctrl+.',
  },
  id: { title: 'Catatan cepat', expand: 'Buka sebagai jendela', collapse: 'Kembali ke samping', close: 'Tutup catatan', hint: '⌘. / Ctrl+.' },
  ko: { title: '빠른 메모', expand: '창으로 크게 보기', collapse: '옆으로 되돌리기', close: '메모 닫기', hint: '⌘. / Ctrl+.' },
})

interface Props {
  open: boolean
  onClose: () => void
}

/** 看得到的高度少掉這麼多，就當成鍵盤打開了（網址列收合只差幾十 px） */
const KEYBOARD_MIN = 120

/**
 * 右側滑出筆記抽屜：在任何頁面都能隨時點開（或按 Cmd/Ctrl+.），不跳出目前的複習或閱讀進度；
 * 桌面側邊模式不加遮罩、可一邊對照左側卡片一邊書寫，右上角可以放大成置中的視窗（兩欄）；
 * 點視窗外面是縮回側邊而不是關閉。手機從下面彈出，點外面關閉，鍵盤出現時讓到鍵盤上方。
 * 關掉只是藏起來，寫到一半的內容再打開還在。
 * 有彈出視窗開著時搬進那個視窗裡（原因見 modalLayer.ts）；搬的是同一個 DOM 節點，寫到一半的內容不會不見。
 */
export function NotesDrawer({ open, onClose }: Props) {
  const m = useMessages(M)
  const [expanded, setExpanded] = useState(false)
  const phone = usePhone()
  // 打開過就留著：關掉時只藏起來
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  const topModal = useTopModal()
  const [host] = useState(() => {
    const el = document.createElement('div')
    el.className = 'notes-drawer-host'
    return el
  })

  useLayoutEffect(() => {
    const parent = topModal ?? document.body
    if (host.parentElement !== parent) parent.append(host)
    // 視窗本身會捲動，Safari 會把裡面的筆記一起裁掉（DOM 在、畫面上沒有）；用 popover 讓筆記自己進最上層
    if (topModal && open) {
      host.setAttribute('popover', 'manual')
      if (!host.matches(':popover-open')) host.showPopover()
    } else host.removeAttribute('popover')
  }, [host, topModal, open])
  useLayoutEffect(() => () => host.remove(), [host])

  // 放大成視窗時底下的頁面被蓋住：單鍵快捷鍵（例：複習的空白鍵與 1–4）不能傳過去；⌘S、⌘. 照常
  useEffect(() => {
    if (!open || !expanded) return
    const plain = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && e.key !== 'Escape'
    const outside = (e: KeyboardEvent) => {
      if (plain(e) && !(e.target instanceof Node && host.contains(e.target))) e.stopPropagation()
    }
    const inside = (e: KeyboardEvent) => {
      if (plain(e)) e.stopPropagation()
    }
    window.addEventListener('keydown', outside, true)
    host.addEventListener('keydown', inside)
    return () => {
      window.removeEventListener('keydown', outside, true)
      host.removeEventListener('keydown', inside)
    }
  }, [open, expanded, host])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // 選字中的 Esc 是取消選字
      if (e.key === 'Escape' && !e.isComposing) {
        // 只關筆記，不連底下的視窗一起關
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  // 手機鍵盤會蓋住畫面下半部，但固定在底部的東西不會自己讓開：照看得到的範圍放
  useEffect(() => {
    const view = window.visualViewport
    if (!open || !phone || !view) return
    const fit = () => {
      const covered = window.innerHeight - view.height - view.offsetTop
      const typing = view.scale === 1 && window.innerHeight - view.height > KEYBOARD_MIN
      host.classList.toggle('is-typing', typing)
      host.style.setProperty('--notes-bottom', typing ? `${Math.max(covered, 0)}px` : '0px')
      host.style.setProperty('--notes-room', `${view.height}px`)
    }
    fit()
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => {
      view.removeEventListener('resize', fit)
      view.removeEventListener('scroll', fit)
    }
  }, [open, phone, host])

  if (!mounted) return null

  return createPortal(
    <>
      {open && (expanded || phone) && <div className="notes-backdrop" onClick={phone ? onClose : () => setExpanded(false)} />}
      <aside
        hidden={!open}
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
          <NotesView compact={!expanded} active={open} />
        </div>
      </aside>
    </>,
    host,
  )
}
