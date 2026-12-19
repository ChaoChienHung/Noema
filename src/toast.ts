/**
 * 全畫面固定的通知（toast）：存檔、新增完畢等一次性的結果，固定在畫面底部幾秒後消失，
 * 不依賴觸發它的面板還在不在、捲到哪裡。畫面由 components/ToastHost.tsx 顯示。
 */
export interface Toast {
  id: number
  text: string
  kind: 'done' | 'error'
}

type Listener = (toast: Toast) => void
const listeners = new Set<Listener>()
let next = 1

export function showToast(text: string, kind: Toast['kind'] = 'done'): void {
  const toast = { id: next++, text, kind }
  for (const listener of listeners) listener(toast)
}

export function onToast(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
