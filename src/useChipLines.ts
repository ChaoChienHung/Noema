import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { chipsInLines } from './chipLines.ts'

/**
 * 量出標籤的寬度，算出收起來時顯示前幾個（手機的複習卡背）。放不下的仍留在版面外，寬度才量得到。
 * 用 offsetWidth（四捨五入，所以加 0.5）：卡片翻面時 getBoundingClientRect 量到的是轉到一半的寬度。
 * enabled 為 false 時一律顯示全部。
 */
export function useChipLines(count: number, enabled: boolean): { ref: RefObject<HTMLElement | null>; shown: number } {
  const ref = useRef<HTMLElement>(null)
  const [fits, setFits] = useState(count)
  useLayoutEffect(() => {
    const el = ref.current
    if (!enabled || !el) return
    const measure = () => {
      if (!el.clientWidth) return
      const style = getComputedStyle(el)
      const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const chips = [...el.querySelectorAll<HTMLElement>(':scope > .chip, :scope > .collocation-chip')]
      setFits(chipsInLines(chips.map((c) => c.offsetWidth + 0.5), width, parseFloat(style.columnGap) || 0))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [count, enabled])
  return { ref, shown: enabled ? Math.min(fits, count) : count }
}
