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

/** 一個詞的勾選框狀態：它列出的意思全選、部分選（半勾）或都沒選。 */
export function wordPick(ids: readonly string[], selected: ReadonlySet<string>): 'all' | 'some' | 'none' {
  const n = ids.filter((id) => selected.has(id)).length
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some'
}

/** 勾或取消一組意思（勾詞＝它列出的所有意思，勾意思＝只有那一個），回傳新的選取。 */
export function togglePick(selected: ReadonlySet<string>, ids: readonly string[], on: boolean): Set<string> {
  const next = new Set(selected)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}
