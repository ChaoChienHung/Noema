import { useSyncExternalStore } from 'react'

/** 和 app.css 的手機斷點相同；手機版的卡片詳情內容順序與收合方式不同，只靠 CSS 做不到時才用。 */
const QUERY = '(max-width: 760px)'

function subscribe(notify: () => void) {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}

export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false)
}
