/**
 * 內容包的挑選匯入：內容包是原始 JSON（content/），使用者只挑一部分卡（詞義）、字母與題目加進 Vault。
 * 已經在 Vault 裡（同 id）的項目不能再挑，畫面上排在最底下；挑出來的部分補齊參照（詞、題目用到的詞義、文章、故事），
 * 再交給一般的匯入流程（shared/exchange.ts）驗證與合併。
 */

/** 可以挑的三種項目：卡（詞義）、字母／音標、題目 */
export const PACK_PICK_KINDS = ['senses', 'symbols', 'questions'] as const
export type PackPickKind = (typeof PACK_PICK_KINDS)[number]

type Item = Record<string, unknown> & { id?: string }
type PackData = Record<string, unknown>

const list = (data: PackData, key: string): Item[] => (Array.isArray(data[key]) ? (data[key] as Item[]) : [])

/** Vault 裡已有的 id（各種類分開） */
export interface ExistingIds {
  lexemes: ReadonlySet<string>
  senses: ReadonlySet<string>
  symbols: ReadonlySet<string>
  questions: ReadonlySet<string>
  passages: ReadonlySet<string>
}

/** 內容包裡還沒進 Vault 的卡、字母與題目 */
export function remainingItems(data: PackData, existing: ExistingIds): Record<PackPickKind, Item[]> {
  const left = (kind: PackPickKind) => list(data, kind).filter((item) => typeof item.id === 'string' && !existing[kind].has(item.id))
  return { senses: left('senses'), symbols: left('symbols'), questions: left('questions') }
}

/** 內容包裡已經在 Vault 的卡、字母與題目 */
export function addedItems(data: PackData, existing: ExistingIds): Record<PackPickKind, Item[]> {
  const added = (kind: PackPickKind) => list(data, kind).filter((item) => typeof item.id === 'string' && existing[kind].has(item.id))
  return { senses: added('senses'), symbols: added('symbols'), questions: added('questions') }
}

/**
 * 依挑選的 id 做出要匯入的交換檔內容：
 * - 卡帶上它的詞（Vault 已有的詞不帶，免得覆蓋使用者改過的詞）；
 * - 題目用到、Vault 又沒有的詞義一起帶上（連同詞），題目的文章也帶上；
 * - 關係只帶兩端都在（Vault 或這次匯入）、且至少一端是這次新加的；
 * - 挑到的字母或題目屬於某一集時，帶上內容包的故事。
 */
export function pickFromPack(data: PackData, picked: Record<PackPickKind, ReadonlySet<string>>, existing: ExistingIds): PackData {
  const senseById = new Map(list(data, 'senses').map((s) => [s.id, s]))
  const questions = list(data, 'questions').filter((q) => q.id && picked.questions.has(q.id) && !existing.questions.has(q.id))
  const symbols = list(data, 'symbols').filter((s) => s.id && picked.symbols.has(s.id) && !existing.symbols.has(s.id))

  const senseIds = new Set([...picked.senses].filter((id) => senseById.has(id) && !existing.senses.has(id)))
  for (const q of questions) {
    for (const id of Array.isArray(q.senseIds) ? (q.senseIds as string[]) : []) {
      if (!existing.senses.has(id) && senseById.has(id)) senseIds.add(id)
    }
  }
  const senses = [...senseIds].map((id) => senseById.get(id)!)
  const lexemeIds = new Set(senses.map((s) => s.lexemeId as string))
  const lexemes = list(data, 'lexemes').filter((l) => l.id && lexemeIds.has(l.id) && !existing.lexemes.has(l.id))

  const present = (id: unknown) => typeof id === 'string' && (senseIds.has(id) || existing.senses.has(id))
  const relations = list(data, 'relations').filter(
    (r) => present(r.from) && present(r.to) && (senseIds.has(r.from as string) || senseIds.has(r.to as string)),
  )

  const passageIds = new Set(questions.flatMap((q) => (typeof q.passageId === 'string' && !existing.passages.has(q.passageId) ? [q.passageId] : [])))
  const passages = list(data, 'passages').filter((p) => p.id && passageIds.has(p.id))

  const needsStory = [...questions, ...symbols].some((item) => typeof item.episodeId === 'string')
  return {
    format: data.format ?? 'noema',
    version: data.version ?? 2,
    lexemes,
    senses,
    relations,
    symbols,
    passages,
    questions,
    stories: needsStory ? list(data, 'stories') : [],
  }
}

/** 從 Vault 內容取出各種類已有的 id */
export function existingIdsOf(content: Record<keyof ExistingIds, readonly { id: string }[]>): ExistingIds {
  const ids = (items: readonly { id: string }[]) => new Set(items.map((i) => i.id))
  return {
    lexemes: ids(content.lexemes),
    senses: ids(content.senses),
    symbols: ids(content.symbols),
    questions: ids(content.questions),
    passages: ids(content.passages),
  }
}

/** 內容包還沒加入的項目，以及這些卡屬於幾個詞 */
export function remainingCounts(data: PackData, existing: ExistingIds) {
  const left = remainingItems(data, existing)
  return { left, words: new Set(left.senses.map((s) => s.lexemeId)).size }
}
