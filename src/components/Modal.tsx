import { useEffect, useRef } from 'react'
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { registerModal } from '../modalLayer.ts'

const M = defineMessages({ 'zh-Hant': { close: '關閉' }, en: { close: 'Close' }, id: { close: 'Tutup' }, ko: { close: '닫기' } })

/**
 * 彈出視窗：原生 <dialog>（Esc 關閉、焦點留在視窗裡、背景不能點）。關掉只是藏起來，表單內容保留。
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  head,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  /** 取代標題列左邊的內容（例：書籤） */
  head?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  const m = useMessages(M)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!open) {
      if (dialog.open) dialog.close()
      return
    }
    if (!dialog.open) dialog.showModal()
    return registerModal(dialog)
  }, [open])
  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : 'modal'}
      aria-label={title}
      onClose={onClose}
      // 點背景（dialog 本身，不是裡面的內容）關閉
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-body">
        <div className="modal-head">
          {head ?? (
            <div>
              <h2>{title}</h2>
              {subtitle && <p className="muted small">{subtitle}</p>}
            </div>
          )}
          <button type="button" className="icon-button" aria-label={m.close} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
