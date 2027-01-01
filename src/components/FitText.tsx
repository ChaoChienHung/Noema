import { useLayoutEffect, useRef } from 'react'

/**
 * 單字卡上的詞：先用 CSS 的字級排成一行量實際寬度，放不下才把字級縮到剛好；縮到 minPx 還放不下才換行（只在詞與詞之間）。
 * 外框寬度或字型變了會重算。
 */
export function FitText({ text, lang, className, box, ratio = 1, minPx }: {
  text: string
  lang: string
  className: string
  /** 量寬度的外框（選擇器）；找不到就不縮 */
  box: string
  /** 最多佔外框寬度的比例 */
  ratio?: number
  minPx: number
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const frame = el?.closest<HTMLElement>(box)
    if (!el || !frame) return
    const fit = () => {
      el.style.fontSize = ''
      el.style.whiteSpace = 'nowrap'
      const style = getComputedStyle(frame)
      const room = Math.min(frame.clientWidth * ratio, frame.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
      const natural = el.scrollWidth
      if (natural <= room) return
      const size = Math.floor(((parseFloat(getComputedStyle(el).fontSize) * room) / natural) * 10) / 10
      el.style.fontSize = `${Math.max(minPx, size)}px`
      if (size < minPx) el.style.whiteSpace = 'normal'
    }
    fit()
    let live = true
    void document.fonts?.ready.then(() => live && fit())
    const observer = new ResizeObserver(fit)
    observer.observe(frame)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [text, box, ratio, minPx])
  return (
    <span ref={ref} className={className} lang={lang}>
      {text}
    </span>
  )
}

/** 詳細頁與複習卡背面的標題：單字縮到放得下一行；長片語縮到 1.25rem 還放不下就換行，不會小到看不清楚 */
export function FitTitle({ form, lang }: { form: string; lang: string }) {
  return (
    <h2 className="fit-title">
      <FitText className="fit-title-text" text={form} lang={lang} box=".fit-title" minPx={/\s/.test(form) ? 20 : 12} />
    </h2>
  )
}
