import { LANGUAGES } from './languages.ts'

/**
 * 標籤（tag）：使用者自己建立的群組（例：GRE、旅遊、國文），一張卡可以有好幾個。
 * 系統自動加的標籤（新增方式、語言名稱、閱讀的模式：cloze、sentence-building）只是紀錄，不顯示成標籤、也不出現在篩選裡。
 */
export const AUTO_TAGS: ReadonlySet<string> = new Set(['ai-made', 'manual', 'cloze', 'sentence-building'])

const LANGUAGE_NAMES: ReadonlySet<string> = new Set(LANGUAGES.map((l) => l.name))

/** 篩選裡「沒有標籤」的選項值 */
export const NO_TAG = '\u0000none'

export function isUserTag(tag: string): boolean {
  return !AUTO_TAGS.has(tag) && !LANGUAGE_NAMES.has(tag)
}

export function userTags(tags: readonly string[]): string[] {
  return tags.filter(isUserTag)
}

/** 所有出現過的使用者標籤與各自的數量，依數量多到少、同數量照名稱排 */
export function tagCounts(tagLists: Iterable<readonly string[]>): { tag: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const tags of tagLists) for (const t of new Set(userTags(tags))) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** selected 是 undefined 代表全部（不篩）；否則有任一個選中的標籤就算，選了 NO_TAG 時沒有標籤的也算 */
export function matchesTags(tags: readonly string[], selected: readonly string[] | undefined): boolean {
  if (!selected) return true
  const own = userTags(tags)
  if (!own.length) return selected.includes(NO_TAG)
  return own.some((t) => selected.includes(t))
}

/** 新增一個標籤：去掉前後空白、不重複；空字串或已經有了就原樣回傳 */
export function addTag(tags: readonly string[], tag: string): string[] {
  const t = tag.trim().replace(/\s+/g, ' ')
  return !t || tags.includes(t) ? [...tags] : [...tags, t]
}
