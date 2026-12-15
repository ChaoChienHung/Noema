/**
 * 舊版（version 1，以 Concept 為核心）交換格式與進度檔遷移到 version 2（以詞義為核心）。
 * 只處理還沒驗證的原始 JSON；遷移完再交給 model.ts 的 schema 驗證。
 * 決策與對應規則見 docs/design/sense-centric-model-design.md。
 *
 * - 同一個概念上的所有詞義（不分語言）兩兩互為 synonym；跨語言的就是翻譯。
 * - opposite_of 兩端概念上、同一語言的詞義互為 antonym；contrasts_with 同理變成 contrast。
 * - is_a、part_of、relates_to 與概念的 gloss、image 捨棄，回報捨棄的筆數。
 * - 概念的 tags 併進連到它的詞；題目、文章、練習紀錄的 conceptIds 換成同語言的詞義。
 * - 進度 concept:<id>:<lang> 換成那個概念在該語言的每個詞義（有好幾個就各複製一份）。
 */
import { SAME_LANG_RELATIONS, type RelationType } from './model.ts'

type Raw = Record<string, unknown>

export interface MigrationReport {
  /** 捨棄的概念關係，依 v1 的類型計數 */
  droppedRelations: Record<string, number>
  /** 題目、文章、練習紀錄裡找不到同語言詞義而拿掉的概念參照 */
  droppedConceptRefs: number
  /** 找不到對應詞義而捨棄的單字卡進度 */
  droppedReviewStates: number
}

/** 概念 → 連到它的詞義（附語言），遷移進度時用。 */
export type ConceptSenseMap = Map<string, { senseId: string; lang: string }[]>

export function emptyReport(): MigrationReport {
  return { droppedRelations: {}, droppedConceptRefs: 0, droppedReviewStates: 0 }
}

export function isVersion1(raw: unknown): raw is Raw {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) && (raw as Raw).version === 1
}

const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter((x): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x)) : []

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [])

const V1_RELATION_MAP: Record<string, RelationType | undefined> = { opposite_of: 'antonym', contrasts_with: 'contrast' }

/** 把 v1 內容檔遷移成 v2；回傳遷移後的原始物件、概念對照表與報告。 */
export function migrateContentV1(raw: Raw, report = emptyReport()): { file: Raw; map: ConceptSenseMap } {
  const concepts = list(raw.concepts)
  const lexemes = list(raw.lexemes)
  const senses: Raw[] = list(raw.senses).map((s) => ({ ...s, id: s.id ?? globalThis.crypto.randomUUID() }))
  const lexLang = new Map(lexemes.map((l) => [l.id, l.lang]))
  const conceptTags = new Map(concepts.map((c) => [c.id, strings(c.tags)]))

  const map: ConceptSenseMap = new Map()
  const lexemeTags = new Map<unknown, Set<string>>()
  for (const s of senses) {
    const lang = lexLang.get(s.lexemeId)
    if (typeof s.conceptId === 'string' && typeof lang === 'string') {
      map.set(s.conceptId, [...(map.get(s.conceptId) ?? []), { senseId: String(s.id), lang }])
    }
    const tags = lexemeTags.get(s.lexemeId) ?? new Set<string>()
    for (const t of conceptTags.get(s.conceptId) ?? []) tags.add(t)
    lexemeTags.set(s.lexemeId, tags)
  }

  const relations = new Map<string, { from: string; type: RelationType; to: string }>()
  const add = (a: string, type: RelationType, b: string) => {
    if (a === b) return
    const [from, to] = a < b ? [a, b] : [b, a]
    relations.set(`${from}:${type}:${to}`, { from, type, to })
  }
  for (const entries of map.values()) {
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) add(entries[i].senseId, 'synonym', entries[j].senseId)
    }
  }
  for (const r of list(raw.relations)) {
    const type = V1_RELATION_MAP[String(r.type)]
    if (!type) {
      const key = String(r.type)
      report.droppedRelations[key] = (report.droppedRelations[key] ?? 0) + 1
      continue
    }
    for (const a of map.get(String(r.from)) ?? []) {
      for (const b of map.get(String(r.to)) ?? []) {
        if (!SAME_LANG_RELATIONS.includes(type) || a.lang === b.lang) add(a.senseId, type, b.senseId)
      }
    }
  }

  const { concepts: _concepts, ...rest } = raw
  return {
    file: {
      ...rest,
      version: 2,
      lexemes: lexemes.map((l) => {
        const tags = [...new Set([...strings(l.tags), ...(lexemeTags.get(l.id) ?? [])])]
        return tags.length ? { ...l, tags } : l
      }),
      senses: senses.map(({ conceptId: _c, ...s }) => ({ ...s, source: s.source ?? 'import' })),
      relations: [...relations.values()],
      passages: list(raw.passages).map((p) => replaceConceptIds(p, map, report)),
      questions: list(raw.questions).map((q) => replaceConceptIds(q, map, report)),
    },
    map,
  }
}

/** conceptIds → 同語言（item.lang）的詞義 senseIds。找不到的概念拿掉並計數。 */
function replaceConceptIds(item: Raw, map: ConceptSenseMap, report: MigrationReport): Raw {
  const { conceptIds, ...rest } = item
  if (conceptIds === undefined) return item
  const senseIds = new Set(strings(rest.senseIds))
  for (const cid of strings(conceptIds)) {
    const found = (map.get(cid) ?? []).filter((e) => e.lang === item.lang)
    if (!found.length) report.droppedConceptRefs++
    for (const e of found) senseIds.add(e.senseId)
  }
  return { ...rest, senseIds: [...senseIds] }
}

/**
 * 把 v1 進度檔遷移成 v2。單字卡的進度需要概念對照表才知道對到哪些詞義：
 * 和內容一起遷移（升級 Vault）時給 map；單獨匯入舊進度檔時沒有 map，單字卡進度會被捨棄並計數。
 */
export function migrateProgressV1(raw: Raw, map: ConceptSenseMap = new Map(), report = emptyReport()): Raw {
  return {
    ...raw,
    version: 2,
    reviewStates: migrateReviewStatesV1(list(raw.reviewStates), map, report),
    practiceSessions: list(raw.practiceSessions).map((s) => replaceConceptIds(s, map, report)),
  }
}

export function migrateReviewStatesV1(states: Raw[], map: ConceptSenseMap, report = emptyReport()): Raw[] {
  const result = new Map<string, Raw>()
  const put = (state: Raw) => {
    const key = `${String(state.itemType)}:${String(state.itemId)}`
    const current = result.get(key)
    if (!current || String(state.lastReviewedAt ?? '') > String(current.lastReviewedAt ?? '')) result.set(key, state)
  }
  for (const { lang, ...state } of states) {
    if (state.itemType !== 'concept') {
      put(state)
      continue
    }
    const found = (map.get(String(state.itemId)) ?? []).filter((e) => e.lang === lang)
    if (!found.length) report.droppedReviewStates++
    for (const e of found) put({ ...state, itemType: 'sense', itemId: e.senseId })
  }
  return [...result.values()]
}
