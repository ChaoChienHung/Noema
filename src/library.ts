/**
 * 卡庫清單的分頁：一頁大約 15–20 個意思（作者決定，2026-12-17），一個詞不拆到兩頁。
 */
const PAGE_MIN = 15
const PAGE_MAX = 20

/** 依意思數量切頁：累積到 15 個以上、再加下一個詞會超過 20 個時換頁 */
export function paginate<T extends { cards: unknown[] }>(rows: T[]): T[][] {
  const pages: T[][] = []
  let page: T[] = []
  let count = 0
  for (const row of rows) {
    const n = Math.max(1, row.cards.length)
    if (page.length && (count >= PAGE_MAX || (count >= PAGE_MIN && count + n > PAGE_MAX))) {
      pages.push(page)
      page = []
      count = 0
    }
    page.push(row)
    count += n
  }
  if (page.length) pages.push(page)
  return pages
}

