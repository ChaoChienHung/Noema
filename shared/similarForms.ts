/**
 * 找卡庫裡已經有的詞：新增卡片時推薦寫法相近的詞，挑同義、反義、容易混淆、翻譯時搜尋。全部用同一套比對（作者決定）。
 * 只是推薦，不擋新增；只比同一個語言，不用 AI。
 * 不比對打錯字：在作者的卡上，差一個字母的全是不同的詞（印尼文 bias／kias、larut／parut）。
 * 設計見 docs/design/card-library-design.md〈新增卡片時推薦相近的詞〉。
 */

/** 比對用的寫法：去掉拉丁字母的重音符號、大小寫、連字號與撇號，多個空白縮成一個。只動拉丁字母，日文的濁音（ガ／カ）、韓文不受影響。 */
export function normalizeForm(form: string): string {
  return form
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[-‐‑–—'’ʼ·.]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/** 互相包含時，較短那邊至少要幾個字：漢字、假名、韓文一個字就有意義，拼音文字太短會到處命中。 */
function minContained(s: string): number {
  return CJK.test(s) ? 2 : 3
}

/** 搜尋結果的排序：寫法相同 → 開頭相同 → 寫法包含輸入 → 輸入包含寫法 → 只有意思（釋義、翻譯）包含輸入 */
export type SearchRank = 0 | 1 | 2 | 3 | 4

export interface SearchHit<T> {
  item: T
  rank: SearchRank
}

/**
 * 挑選詞義時的搜尋（同義、反義、容易混淆、翻譯）：比對寫法，也比對意思，打中文意思也找得到印尼文的詞。
 * 正規化同 `normalizeForm`（大小寫、重音、連字號不影響）。`textsOf` 給每個項目的意思文字（系統語言定義、翻譯）。
 */
export function searchForms<T>(
  query: string,
  items: readonly T[],
  formOf: (item: T) => string,
  textsOf: (item: T) => readonly string[] = () => [],
  limit = 8,
): SearchHit<T>[] {
  const q = normalizeForm(query)
  if (!q) return []
  const hits: (SearchHit<T> & { gap: number; form: string })[] = []
  for (const item of items) {
    const form = normalizeForm(formOf(item))
    let rank: SearchRank | undefined
    if (form === q) rank = 0
    else if (form.startsWith(q)) rank = 1
    else if ([...q].length >= 2 && form.includes(q)) rank = 2
    else if ([...form].length >= minContained(form) && q.includes(form)) rank = 3
    else if (([...q].length >= 2 || CJK.test(q)) && textsOf(item).some((t) => normalizeForm(t).includes(q))) rank = 4
    if (rank !== undefined) hits.push({ item, rank, gap: Math.abs([...form].length - [...q].length), form })
  }
  return hits
    .sort((a, b) => a.rank - b.rank || a.gap - b.gap || a.form.localeCompare(b.form))
    .slice(0, limit)
    .map(({ item, rank }) => ({ item, rank }))
}
