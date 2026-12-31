import { useLayoutEffect, useRef, type RefObject } from 'react'

/** 停下來多久算滑完 */
const SETTLE_MS = 120

/** 換一頁要捲多遠 */
const stepOf = (el: HTMLElement) => {
  const [a, b] = el.children as unknown as HTMLElement[]
  return (b ? b.offsetLeft - a.offsetLeft : el.clientWidth) || 1
}

/**
 * 手機左右滑動換意思：滑動與對齊用瀏覽器內建的 scroll snap，這裡只處理它做不到的三件事：
 * 滑到哪一頁就通知 onPage、容器高度跟著目前那一頁（短的意思下面不留一大塊空白）、滑完後從那個意思的開頭看起。
 * 一頁的寬度看相鄰兩頁的距離，所以旁邊可以露出一角（BatchCards）；equalHeight 時每頁一樣高，不調整容器高度。
 */
export function useSensePager(ids: string[], activeId: string | undefined, enabled: boolean, onPage: (id: string) => void, equalHeight = false): { ref: RefObject<HTMLOListElement | null>; go: (id: string, smooth?: boolean) => void } {
  const ref = useRef<HTMLOListElement>(null)
  const latest = useRef({ ids, activeId, onPage })
  useLayoutEffect(() => {
    latest.current = { ids, activeId, onPage }
  })
  const key = ids.join('\n')

  useLayoutEffect(() => {
    const el = ref.current
    if (!enabled || !el) return
    const pages = [...el.children] as HTMLElement[]
    let settled = latest.current.activeId
    let timer: ReturnType<typeof setTimeout> | undefined
    /** 滑到一半時，高度在兩頁之間按比例變化 */
    const fit = () => {
      if (!el.clientWidth || equalHeight) return
      const at = Math.min(Math.max(el.scrollLeft / stepOf(el), 0), pages.length - 1)
      const from = pages[Math.floor(at)]?.offsetHeight ?? 0
      const to = pages[Math.ceil(at)]?.offsetHeight ?? from
      el.style.height = `${from + (to - from) * (at % 1)}px`
    }
    const align = () => {
      const i = latest.current.ids.indexOf(latest.current.activeId ?? '')
      el.scrollTo({ left: Math.max(i, 0) * stepOf(el), behavior: 'instant' })
    }
    const settle = () => {
      const { activeId: current } = latest.current
      if (current === settled) return
      settled = current
      const box = el.closest('dialog')
      if (!box) return
      const head = parseFloat(getComputedStyle(box).getPropertyValue('--modal-head-height')) || 0
      const above = box.getBoundingClientRect().top + head - el.getBoundingClientRect().top
      if (above > 0) box.scrollTop -= above
    }
    const onScroll = () => {
      // 別的意思比較長時，聚焦裡面的按鈕會把這一層直向捲走，蓋掉開頭；直向只由視窗捲
      if (el.scrollTop) el.scrollTop = 0
      fit()
      const id = latest.current.ids[Math.round(el.scrollLeft / stepOf(el))]
      if (id && id !== latest.current.activeId) latest.current.onPage(id)
      clearTimeout(timer)
      timer = setTimeout(settle, SETTLE_MS)
    }
    align()
    fit()
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      // 轉方向時寬度變了，停在同一個意思
      if (el.clientWidth !== width) {
        width = el.clientWidth
        align()
      }
      fit()
    })
    for (const page of pages) observer.observe(page)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      el.removeEventListener('scroll', onScroll)
      el.style.height = ''
    }
  }, [enabled, key, equalHeight])

  const go = (id: string, smooth = true) => {
    const el = ref.current
    const i = ids.indexOf(id)
    if (!el || i < 0) return
    const calm = !smooth || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left: i * stepOf(el), behavior: calm ? 'instant' : 'smooth' })
  }
  return { ref, go }
}
