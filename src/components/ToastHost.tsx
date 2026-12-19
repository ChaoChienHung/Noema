import { useEffect, useState } from 'react'
import { onToast, type Toast } from '../toast.ts'
import { Icon } from './Icon.tsx'

const VISIBLE_MS = 4500

/** 顯示 showToast() 的通知：固定在畫面底部中央，幾秒後自動消失，點了也會關掉 */
export function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([])
  useEffect(
    () =>
      onToast((toast) => {
        setToasts((list) => [...list.slice(-2), toast])
        setTimeout(() => setToasts((list) => list.filter((t) => t.id !== toast.id)), VISIBLE_MS)
      }),
    [],
  )
  if (!toasts.length) return null
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} type="button" className={`toast ${t.kind}`} onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))}>
          <Icon name={t.kind === 'done' ? 'check' : 'close'} size={15} />
          <span>{t.text}</span>
        </button>
      ))}
    </div>
  )
}
