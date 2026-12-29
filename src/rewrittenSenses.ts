/**
 * 用「補充」的「覆蓋原本內容」重寫過的詞義：一次只能送 15 個，記住做過的，下次打開才接著做還沒重寫的。
 * 只是排序用的進度，存在這個瀏覽器；清掉也不影響卡片。
 */
const KEY = 'noema.rewrittenSenses'

export function loadRewritten(): Set<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export function saveRewritten(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]))
  } catch {
    // 存不了只是下次會從頭選
  }
}
