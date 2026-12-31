import { useContext, useEffect, useRef } from 'react'
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { registerModal } from '../modalLayer.ts'
import { NotesToggle } from '../notesToggle.ts'

const M = defineMessages({
  'zh-Hant': { close: '關閉', notes: '隨手筆記' },
  en: { close: 'Close', notes: 'Quick notes' },
  id: { close: 'Tutup', notes: 'Catatan cepat' },
  ko: { close: '닫기', notes: '빠른 메모' },
})

/**
 * 彈出視窗：原生 <dialog>（Esc 關閉、焦點留在視窗裡、背景不能點）。關掉只是藏起來，表單內容保留。
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  head,
  headActions,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** 取代標題列左邊的內容（例：書籤） */
  head?: React.ReactNode
  /** 標題列上，關閉之後的按鈕（打開時的焦點仍在關閉） */
  headActions?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  const m = useMessages(M)
  const notes = useContext(NotesToggle)
  const ref = useRef<HTMLDialogElement>(null)
  const notesRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!open) {
      if (dialog.open) dialog.close()
      return
    }
    if (!dialog.open) {
      dialog.showModal()
      // 瀏覽器會聚焦第一顆按鈕；別停在筆記按鈕上，免得按空白鍵誤開筆記
      if (document.activeElement === notesRef.current) closeRef.current?.focus()
    }
    return registerModal(dialog)
  }, [open])
  // 標題列黏在上面時，內容裡也要黏住的東西（意思清單）排在它下面
  const headRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = headRef.current
    if (!el) return
    const observer = new ResizeObserver(() => ref.current?.style.setProperty('--modal-head-height', `${el.offsetHeight}px`))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : 'modal'}
      aria-label={title}
      // React 會把裡面那層視窗的 close 傳上來：只處理自己的，免得關裡面的連外面一起關
      onClose={(e) => e.target === e.currentTarget && onClose()}
      // 點背景（dialog 本身，不是裡面的內容）關閉
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-body">
        <div className="modal-head" ref={headRef}>
          {head ?? (
            <div>
              <h2>{title}</h2>
              {subtitle && <p className="muted small">{subtitle}</p>}
            </div>
          )}
          <div className="modal-head-actions">
            {notes && (
              <button
                ref={notesRef}
                type="button"
                className={notes.open ? 'icon-button modal-notes is-active' : 'icon-button modal-notes'}
                aria-label={m.notes}
                aria-expanded={notes.open}
                title={`${m.notes}（⌘. / Ctrl+.）`}
                onClick={notes.toggle}
              >
                <Icon name="note" size={17} />
              </button>
            )}
            <button ref={closeRef} type="button" className="icon-button modal-close" aria-label={m.close} onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
            {headActions}
          </div>
        </div>
        {children}
      </div>
    </dialog>
  )
}
