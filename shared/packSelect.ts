/**
 * 內容包的挑選匯入：內容包是原始 JSON（content/），使用者只挑一部分卡（詞義）、字母與題目加進 Vault。
 * 已經在 Vault 裡（同 id）的項目不能再挑，畫面上排在最底下；挑出來的部分補齊參照（詞、題目用到的詞義、文章、故事），
 * 再交給一般的匯入流程（shared/exchange.ts）驗證與合併。
 * 內容包裡未註冊的詞（只有拼法，讓卡片連到包外的詞；shared/placeholders.ts）不是卡：不列、不計數，跟著連到它的卡一起帶進去。
 */
import { migrateQuestionLinks, type ContentData } from './model.ts'
import { unregisteredIds } from './placeholders.ts'

/** 可以挑的三種項目：卡（詞義）、字母／音標、題目 */
export const PACK_PICK_KINDS = ['senses', 'symbols', 'questions'] as const
export type PackPickKind = (typeof PACK_PICK_KINDS)[number]

type Item = Record<string, unknown> & { id?: string }
type PackData = Record<string, unknown>

const list = (data: PackData, key: string): Item[] => (Array.isArray(data[key]) ? (data[key] as Item[]) : [])

/** 內容包裡未註冊的詞 id；原始 JSON 可能省略 tags */
export function packUnregistered(data: PackData): Set<string> {
  const lexemes = list(data, 'lexemes').map((l) => ({ ...l, tags: l.tags ?? [] }))
  return unregisteredIds({ lexemes, senses: list(data, 'senses') } as unknown as ContentData)
}

/** 可以挑的項目：卡要扣掉未註冊的詞 */
function pickable(data: PackData): Record<PackPickKind, Item[]> {
  const outside = packUnregistered(data)
  // 內建包會附上關係另一端、不在這一包裡的使用者的卡（shared/packLibrary.ts），只給預覽用
  const context = new Set((data.contextSenses as string[] | undefined) ?? [])
  return {
    senses: list(data, 'senses').filter((s) => !outside.has(s.lexemeId as string) && !context.has(s.id as string)),
    symbols: list(data, 'symbols'),
    questions: list(data, 'questions'),
  }
}

/** Vault 裡已有的 id（各種類分開） */
export interface ExistingIds {
  lexemes: ReadonlySet<string>
  senses: ReadonlySet<string>
  symbols: ReadonlySet<string>
  questions: ReadonlySet<string>
  passages: ReadonlySet<string>
  grammar: ReadonlySet<string>
}

/** 內容包裡還沒進 Vault 的卡、字母與題目 */
export function remainingItems(data: PackData, existing: ExistingIds): Record<PackPickKind, Item[]> {
  const all = pickable(data)
  const left = (kind: PackPickKind) => all[kind].filter((item) => typeof item.id === 'string' && !existing[kind].has(item.id))
  return { senses: left('senses'), symbols: left('symbols'), questions: left('questions') }
}

/** 內容包裡已經在 Vault 的卡、字母與題目 */
export function addedItems(data: PackData, existing: ExistingIds): Record<PackPickKind, Item[]> {
  const all = pickable(data)
  const added = (kind: PackPickKind) => all[kind].filter((item) => typeof item.id === 'string' && existing[kind].has(item.id))
  return { senses: added('senses'), symbols: added('symbols'), questions: added('questions') }
}

/** 內容包是還沒驗證的原始資料：題目可能還是舊的 `senseIds` */
function linkedIds(q: Item, type: string): string[] {
  const { links } = migrateQuestionLinks(q) as { links?: unknown }
  return Array.isArray(links) ? links.flatMap((l: { type?: unknown; id?: unknown } | null) => (l?.type === type && typeof l.id === 'string' ? [l.id] : [])) : []
}

/**
 * 依挑選的 id 做出要匯入的交換檔內容：
 * - 卡帶上它的詞（Vault 已有的詞不帶，免得覆蓋使用者改過的詞）；
 * - 題目用到、Vault 又沒有的詞義一起帶上（連同詞），題目的文章也帶上；
 * - 題目連到、Vault 又沒有的文法點一起帶上；
 * - 關係只帶兩端都在（Vault 或這次匯入）、且至少一端是這次新加的；
 * - 挑到的卡連到包外的詞時，連同那個未註冊的詞一起帶上（存檔時同拼法的詞已經在卡庫就自動接上）；
 * - 挑到的字母或題目屬於某一集時，帶上內容包的故事。
 */
export function pickFromPack(data: PackData, picked: Record<PackPickKind, ReadonlySet<string>>, existing: ExistingIds): PackData {
  const senseById = new Map(list(data, 'senses').map((s) => [s.id, s]))
  const questions = list(data, 'questions').filter((q) => q.id && picked.questions.has(q.id) && !existing.questions.has(q.id))
  const symbols = list(data, 'symbols').filter((s) => s.id && picked.symbols.has(s.id) && !existing.symbols.has(s.id))

  const senseIds = new Set([...picked.senses].filter((id) => senseById.has(id) && !existing.senses.has(id)))
  for (const q of questions) {
    for (const id of linkedIds(q, 'sense')) {
      if (!existing.senses.has(id) && senseById.has(id)) senseIds.add(id)
    }
  }
  const outside = packUnregistered(data)
  const isOutside = (id: unknown) => outside.has(senseById.get(id as string)?.lexemeId as string)
  for (const r of list(data, 'relations')) {
    for (const [own, other] of [[r.from, r.to], [r.to, r.from]] as string[][]) {
      if (senseIds.has(own) && !isOutside(own) && isOutside(other) && !existing.senses.has(other)) senseIds.add(other)
    }
  }
  const senses = [...senseIds].map((id) => senseById.get(id)!)
  const lexemeIds = new Set(senses.map((s) => s.lexemeId as string))
  const lexemes = list(data, 'lexemes').filter((l) => l.id && lexemeIds.has(l.id) && !existing.lexemes.has(l.id))

  const present = (id: unknown) => typeof id === 'string' && (senseIds.has(id) || existing.senses.has(id))
  const relations = list(data, 'relations').filter(
    (r) => present(r.from) && present(r.to) && (senseIds.has(r.from as string) || senseIds.has(r.to as string)),
  )

  const passageIds = new Set(questions.flatMap((q) => [q.passageId, ...linkedIds(q, 'passage')]).filter((id): id is string => typeof id === 'string' && !existing.passages.has(id)))
  const passages = list(data, 'passages').filter((p) => p.id && passageIds.has(p.id))

  const grammarIds = new Set(questions.flatMap((q) => linkedIds(q, 'grammar')))
  const grammar = list(data, 'grammar').filter((g) => g.id && grammarIds.has(g.id) && !existing.grammar.has(g.id))

  const needsStory = [...questions, ...symbols].some((item) => typeof item.episodeId === 'string')
  return {
    format: data.format ?? 'noema',
    version: data.version ?? 2,
    lexemes,
    senses,
    relations,
    symbols,
    grammar,
    passages,
    questions,
    stories: needsStory ? list(data, 'stories') : [],
  }
}

/** 還沒加入的全部挑起來（「全部加入」） */
export function pickEverything(data: PackData, existing: ExistingIds): PackData {
  const left = remainingItems(data, existing)
  const ids = (kind: PackPickKind) => new Set(left[kind].map((item) => item.id!))
  return pickFromPack(data, { senses: ids('senses'), symbols: ids('symbols'), questions: ids('questions') }, existing)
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
    grammar: ids(content.grammar),
  }
}

/** 內容包還沒加入的項目，以及這些卡屬於幾個詞 */
export function remainingCounts(data: PackData, existing: ExistingIds) {
  const left = remainingItems(data, existing)
  return { left, words: new Set(left.senses.map((s) => s.lexemeId)).size }
}
