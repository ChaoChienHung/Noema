/**
 * 卡庫清單的分頁：一頁固定 20 張卡（一個詞一張卡，不管它有幾個意思；作者 2026-12-19 改，原本是 15–20 個意思）。
 */
const PAGE_SIZE = 20

/** 每 20 張卡（列）一頁 */
export function paginate<T>(rows: T[]): T[][] {
  const pages: T[][] = []
  for (let i = 0; i < rows.length; i += PAGE_SIZE) pages.push(rows.slice(i, i + PAGE_SIZE))
  return pages
}

