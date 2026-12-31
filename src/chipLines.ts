/** 收起來時最多幾行 */
const MAX_LINES = 2
/** 留給「+N」按鈕的寬度，要和 app.css 的 .chip-more 最小寬度一致 */
const MORE_WIDTH = 64

/**
 * 一排會換行的標籤，最多兩行時放得下前幾個。全部放得下就回傳全部；
 * 放不下時最後一行要留出「+N」的位置，至少留一個標籤。
 */
export function chipsInLines(widths: number[], width: number, gap: number, more = MORE_WIDTH, maxLines = MAX_LINES): number {
  /** 依序排進去，回傳行數與最後一行用掉的寬度 */
  const lay = (list: number[]) => {
    let lines = 1
    let used = 0
    for (const w of list) {
      const next = used ? used + gap + w : w
      if (used && next > width) {
        lines++
        used = w
      } else used = next
    }
    return lines
  }
  if (lay(widths) <= maxLines) return widths.length
  let n = widths.length - 1
  while (n > 1 && lay([...widths.slice(0, n), more]) > maxLines) n--
  return n
}
