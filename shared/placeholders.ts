/**
 * 未註冊的詞（佔位）：新增別的詞時順帶出現的詞（翻譯、AI 帶出來的同義／反義），使用者還沒新增過它。
 * - 用語言＋拼法推出的 id 建立（`placeholderIds`）。未註冊＝推出來的 id **而且沒有內容**（`isUnregistered`）：
 *   舊版補了內容的佔位卡保留推出來的 id，但它已經是一張卡（卡庫列它、關係膠囊不標「未新增」）。
 *   使用者自己新增的詞（已註冊）一律是隨機 id，沒有內容也是卡庫裡的鎖定卡。
 * - 記憶體裡它和一般的詞一樣（ContentData 裡有詞、意思、關係），圖與推薦照常用；卡庫不列它。
 * - Vault 不替它建詞檔：存在連到它的那個詞的檔裡（`links`：意思、關係、語言、拼法），讀 Vault 時再還原。
 * - 註冊：新增一個同語言、同拼法的詞時，連到它的關係全部接到新詞（新詞只有一個意思時自動，見 adoptPlaceholders；
 *   有好幾個意思時由使用者逐條選，見 adoptPlaceholder）。
 * - 待確認：同拼法已經有註冊的詞、而且有好幾個意思，不知道要接哪一個。不另外存狀態，由圖推導（ContentGraph.unsureWord）。
 * 設計見 docs/design/placeholder-card-storage-design.md；規則在 docs/specs/vault-spec.md。
 */
import { AUTO_TAGS } from './tags.ts'
import type { ContentData, Lexeme, PlaceholderLink, RelationType, Sense, SenseRelation } from './model.ts'

/** 佔位卡的 id 前綴（詞與意思的 id 都由語言＋拼法推出：`lex.<lang>.p-<hash>`、`sense.<lang>.p-<hash>`） */
const PREFIX = 'p-'

/** 比對拼法用的鍵：去前後空白、NFC、不分大小寫（和 ContentGraph.lexemesByForm 一致） */
export function formKey(form: string): string {
  return form.trim().normalize('NFC').toLowerCase()
}

/** 64-bit FNV-1a（兩個 32-bit 半部），輸出 16 個十六進位字元；只用來推 id，不是安全用途 */
function hash(text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193 ^ 0x5bd1e995
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0
    h2 = (h2 ^ (h2 >>> 15)) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}

/** 某語言、某拼法的佔位卡 id（同一組永遠推出同一個 id） */
export function placeholderIds(lang: string, form: string): { lexemeId: string; senseId: string } {
  const h = hash(`${lang}\u0000${formKey(form)}`)
  return { lexemeId: `lex.${lang}.${PREFIX}${h}`, senseId: `sense.${lang}.${PREFIX}${h}` }
}

export function isPlaceholderId(lexemeId: string): boolean {
  return /^lex\.[^.]+\.p-[0-9a-f]{16}$/.test(lexemeId)
}

/** 未註冊的詞：推出來的 id，而且只有一個空的意思、詞本身沒有內容（補了內容就是一張卡） */
export function isUnregistered(lexeme: Lexeme, senses: readonly Sense[]): boolean {
  return isPlaceholderId(lexeme.id) && senses.length === 1 && emptySense(senses[0]) && emptyLexeme(lexeme)
}

/** 內容裡所有未註冊的詞 id */
export function unregisteredIds(content: ContentData): Set<string> {
  const sensesOf = new Map<string, Sense[]>()
  for (const s of content.senses) sensesOf.set(s.lexemeId, [...(sensesOf.get(s.lexemeId) ?? []), s])
  return new Set(content.lexemes.filter((l) => isUnregistered(l, sensesOf.get(l.id) ?? [])).map((l) => l.id))
}


/** 意思除了 id、lexemeId、source 與空的 examples、只有系統標籤的 tags 之外，沒有任何欄位 */
function emptySense(s: Sense): boolean {
  return Object.entries(s).every(
    ([k, v]) =>
      k === 'id' ||
      k === 'lexemeId' ||
      k === 'source' ||
      (k === 'examples' && Array.isArray(v) && !v.length) ||
      (k === 'tags' && Array.isArray(v) && v.every((t) => typeof t === 'string' && AUTO_TAGS.has(t))),
  )
}

function emptyLexeme(l: Lexeme): boolean {
  return !l.etymology && !(l.langData && Object.keys(l.langData).length) && l.tags.every((t) => AUTO_TAGS.has(t))
}

/** 存檔時判斷要不要寫成佔位卡需要的「外部參照」：有進度、被題目／文章／練習／檢查回報引用的意思或詞 */
export interface PlaceholderGuards {
  /**
   * 舊 Vault 升級用：不看 id，沒有內容的詞都當未註冊（升級前未註冊的詞也是隨機 id）。
   * 平常存檔不用：使用者自己新增、還沒寫內容的詞要留在卡庫。
   */
  legacyEmpty?: boolean
  /** 被進度、題目、文章、練習、隱藏參照引用的意思 id */
  referencedSenses: ReadonlySet<string>
  /** 有檢查回報（review/）或其他原因要保留詞檔的詞 id */
  keepLexemes?: ReadonlySet<string>
}

export interface PackResult {
  /** 拿掉佔位卡之後要寫成詞檔的內容 */
  content: ContentData
  /** 每個詞檔要帶的 `links`（依詞 id） */
  links: Map<string, PlaceholderLink[]>
  /** 這次收成連結的詞 id（含原本的隨機 id） */
  packed: Set<string>
  /** 沒有任何關係、直接拿掉的佔位卡 id */
  dropped: Set<string>
}

/**
 * 存檔前：找出佔位卡，把連到它的關係改寫成另一端詞檔的 `links`，佔位卡本身不寫。
 * 佔位卡的條件：只有一個空的意思、詞沒有內容、沒有被引用，而且至少一條關係、每條關係的另一端都不是空的詞。
 * 兩個空的詞互相連著時都寫成詞檔（沒有地方存那條關係）。
 * 由佔位卡還原出來（id 是推出來的）卻已經沒有任何關係的，直接拿掉（最後一條關係刪了，卡跟著消失）。
 */
export function packPlaceholders(content: ContentData, guards: PlaceholderGuards): PackResult {
  const sensesOf = new Map<string, Sense[]>()
  for (const s of content.senses) {
    const list = sensesOf.get(s.lexemeId)
    if (list) list.push(s)
    else sensesOf.set(s.lexemeId, [s])
  }
  const empty = new Map<string, { lexeme: Lexeme; sense: Sense }>()
  for (const l of content.lexemes) {
    if (!guards.legacyEmpty && !isPlaceholderId(l.id)) continue
    const senses = sensesOf.get(l.id) ?? []
    if (senses.length !== 1 || !emptySense(senses[0]) || !emptyLexeme(l)) continue
    if (guards.referencedSenses.has(senses[0].id) || guards.keepLexemes?.has(l.id)) continue
    empty.set(senses[0].id, { lexeme: l, sense: senses[0] })
  }
  const relationsOf = new Map<string, SenseRelation[]>()
  for (const r of content.relations) {
    for (const end of [r.from, r.to]) {
      if (!empty.has(end)) continue
      const list = relationsOf.get(end)
      if (list) list.push(r)
      else relationsOf.set(end, [r])
    }
  }
  const packedSenses = new Set<string>()
  const dropped = new Set<string>()
  for (const [senseId, { lexeme }] of empty) {
    const rels = relationsOf.get(senseId) ?? []
    if (!rels.length) {
      if (isPlaceholderId(lexeme.id)) {
        dropped.add(lexeme.id)
        packedSenses.add(senseId)
      }
      continue
    }
    if (rels.every((r) => !empty.has(r.from === senseId ? r.to : r.from))) packedSenses.add(senseId)
  }
  if (!packedSenses.size) return { content, links: new Map(), packed: new Set(), dropped }

  const links = new Map<string, PlaceholderLink[]>()
  const lexemeOfSense = new Map(content.senses.map((s) => [s.id, s.lexemeId]))
  const relations: SenseRelation[] = []
  for (const r of content.relations) {
    const fromPacked = packedSenses.has(r.from)
    const toPacked = packedSenses.has(r.to)
    if (!fromPacked && !toPacked) {
      relations.push(r)
      continue
    }
    const own = fromPacked ? r.to : r.from
    const target = empty.get(fromPacked ? r.from : r.to)!.lexeme
    const ownerId = lexemeOfSense.get(own)!
    const list = links.get(ownerId) ?? []
    list.push({ sense: own, type: r.type, lang: target.lang, form: target.form })
    links.set(ownerId, list)
  }
  for (const list of links.values()) list.sort(compareLinks)
  const packed = new Set([...packedSenses].map((s) => empty.get(s)!.lexeme.id))
  return {
    content: {
      ...content,
      lexemes: content.lexemes.filter((l) => !packed.has(l.id)),
      senses: content.senses.filter((s) => !packedSenses.has(s.id)),
      relations,
    },
    links,
    packed,
    dropped,
  }
}

function compareLinks(a: PlaceholderLink, b: PlaceholderLink): number {
  return a.sense.localeCompare(b.sense) || a.type.localeCompare(b.type) || a.lang.localeCompare(b.lang) || formKey(a.form).localeCompare(formKey(b.form))
}

/** 讀 Vault 時每個詞檔帶來的連結，加上那個詞（拿來推佔位卡的時間與來源） */
export interface OwnedLinks {
  owner: Lexeme
  links: readonly PlaceholderLink[]
}

/**
 * 讀 Vault 後：把所有詞檔的 `links` 依語言＋拼法聚合成佔位卡，加進內容（就地修改 content）。
 * - 同語言、同拼法（不分大小寫）是同一張卡；拼法用第一個出現的寫法。
 * - 推出來的 id 已經是一個有內容的詞（佔位卡解鎖後寫成了詞檔）時，連結直接連到那個詞的同 id 意思。
 * - 時間用連到它的詞裡最早的；來源用那個詞第一個意思的來源。
 */
export function unpackPlaceholders(content: ContentData, owned: readonly OwnedLinks[]): void {
  const lexemeIds = new Set(content.lexemes.map((l) => l.id))
  const senseIds = new Set(content.senses.map((s) => s.id))
  const sourceOf = new Map<string, Sense['source']>()
  for (const s of content.senses) if (!sourceOf.has(s.lexemeId)) sourceOf.set(s.lexemeId, s.source)
  const made = new Map<string, { lexeme: Lexeme; sense: Sense }>()
  const relationKeys = new Set(content.relations.map((r) => relationKey(r.from, r.type, r.to)))
  for (const { owner, links } of owned) {
    for (const link of links) {
      const { lexemeId, senseId } = placeholderIds(link.lang, link.form)
      if (!senseIds.has(senseId) || made.has(senseId)) {
        const existing = made.get(senseId)
        if (existing) {
          if (owner.createdAt < existing.lexeme.createdAt) {
            existing.lexeme.createdAt = owner.createdAt
            existing.lexeme.updatedAt = owner.createdAt
          }
        } else if (!lexemeIds.has(lexemeId)) {
          const lexeme: Lexeme = { id: lexemeId, lang: link.lang, form: link.form.trim(), tags: [], createdAt: owner.createdAt, updatedAt: owner.createdAt }
          const sense: Sense = { id: senseId, lexemeId, examples: [], tags: [], source: sourceOf.get(owner.id) ?? 'manual' }
          made.set(senseId, { lexeme, sense })
        } else {
          // 推出來的詞 id 被一個沒有同 id 意思的詞佔走（不該發生）：跳過，不連到別的意思
          continue
        }
      }
      const key = relationKey(link.sense, link.type, senseId)
      if (relationKeys.has(key) || link.sense === senseId) continue
      relationKeys.add(key)
      content.relations.push({ from: link.sense, type: link.type, to: senseId })
    }
  }
  for (const { lexeme, sense } of made.values()) {
    content.lexemes.push(lexeme)
    content.senses.push(sense)
  }
}

/** 關係是對稱的：兩端排序後的鍵 */
function relationKey(a: string, type: RelationType, b: string): string {
  return a < b ? `${a}|${type}|${b}` : `${b}|${type}|${a}`
}

/**
 * 註冊時自動接上：每個未註冊的詞，如果同語言、同拼法正好有一個已註冊的詞、而且它只有一個意思，
 * 就把連到未註冊詞的關係全部改接到那個意思，未註冊的詞拿掉。有好幾個意思（或好幾個同拼法的詞）時不動，等使用者選。
 * 回傳新的內容與接上了幾個未註冊的詞。
 */
export function adoptPlaceholders(content: ContentData): { content: ContentData; adopted: number } {
  const sensesOf = new Map<string, Sense[]>()
  for (const s of content.senses) {
    const list = sensesOf.get(s.lexemeId)
    if (list) list.push(s)
    else sensesOf.set(s.lexemeId, [s])
  }
  const registered = new Map<string, Lexeme[]>()
  for (const l of content.lexemes) {
    if (isUnregistered(l, sensesOf.get(l.id) ?? [])) continue
    const key = `${l.lang}\u0000${formKey(l.form)}`
    const list = registered.get(key)
    if (list) list.push(l)
    else registered.set(key, [l])
  }
  const moves = new Map<string, string>()
  for (const l of content.lexemes) {
    if (!isPlaceholderId(l.id)) continue
    const own = sensesOf.get(l.id) ?? []
    if (own.length !== 1 || !emptySense(own[0])) continue
    const same = registered.get(`${l.lang}\u0000${formKey(l.form)}`) ?? []
    if (same.length !== 1) continue
    const target = sensesOf.get(same[0].id) ?? []
    if (target.length !== 1) continue
    moves.set(own[0].id, target[0].id)
  }
  const settled = dropSettled(content, registered, sensesOf)
  if (!moves.size) return { content: settled, adopted: 0 }
  return { content: repoint(settled, moves), adopted: moves.size }
}

/**
 * 「待確認」已經有答案的關係拿掉：同一張卡已經用同一種關係接到那個詞的某個意思
 * （從內建擴充包加入多義詞時，字庫知道要接哪一個），就不用再問。
 */
function dropSettled(content: ContentData, registered: ReadonlyMap<string, Lexeme[]>, sensesOf: ReadonlyMap<string, Sense[]>): ContentData {
  const targets = new Map<string, string[]>()
  for (const l of content.lexemes) {
    const own = sensesOf.get(l.id) ?? []
    if (!isUnregistered(l, own)) continue
    const same = registered.get(`${l.lang}\u0000${formKey(l.form)}`)
    if (same) targets.set(own[0].id, same.flatMap((x) => (sensesOf.get(x.id) ?? []).map((s) => s.id)))
  }
  if (!targets.size) return content
  const keys = new Set(content.relations.map((r) => relationKey(r.from, r.type, r.to)))
  const relations = content.relations.filter((r) => {
    const [pending, own] = targets.has(r.from) ? [r.from, r.to] : [r.to, r.from]
    return !targets.get(pending)?.some((id) => keys.has(relationKey(own, r.type, id)))
  })
  return relations.length === content.relations.length ? content : { ...content, relations }
}

/** 使用者選了意思：把連到某個未註冊詞的關係改接到 senseId。有給 only 時只接那一條；沒有關係連著時未註冊的詞拿掉。 */
export function adoptPlaceholder(content: ContentData, placeholderSenseId: string, senseId: string, only?: SenseRelation): ContentData {
  const moves = new Map([[placeholderSenseId, senseId]])
  if (!only) return repoint(content, moves)
  const key = relationKey(only.from, only.type, only.to)
  const rest = content.relations.filter(
    (r) => (r.from === placeholderSenseId || r.to === placeholderSenseId) && relationKey(r.from, r.type, r.to) !== key,
  )
  if (!rest.length) return repoint(content, moves)
  const next = repoint({ ...content, relations: content.relations.filter((r) => !rest.includes(r)) }, moves)
  return { ...next, lexemes: content.lexemes, senses: content.senses, relations: [...next.relations, ...rest] }
}

/** 把關係的一端從 from 改成 to（去掉重複與連到自己），並拿掉被取代的未註冊詞與它的意思 */
function repoint(content: ContentData, moves: ReadonlyMap<string, string>): ContentData {
  const gone = new Set(content.senses.filter((s) => moves.has(s.id)).map((s) => s.lexemeId))
  const seen = new Set<string>()
  const relations: SenseRelation[] = []
  for (const r of content.relations) {
    const from = moves.get(r.from) ?? r.from
    const to = moves.get(r.to) ?? r.to
    if (from === to) continue
    const key = relationKey(from, r.type, to)
    if (seen.has(key)) continue
    seen.add(key)
    relations.push({ ...r, from, to })
  }
  return {
    ...content,
    lexemes: content.lexemes.filter((l) => !gone.has(l.id)),
    senses: content.senses.filter((s) => !moves.has(s.id)),
    relations,
  }
}

/** 某個已註冊的詞同拼法、還沒接上的未註冊詞（畫面用：多義詞時讓使用者逐條選要接到哪個意思） */
export function pendingPlaceholdersFor(content: ContentData, lexeme: Lexeme): Lexeme[] {
  const unregistered = unregisteredIds(content)
  if (unregistered.has(lexeme.id)) return []
  const key = formKey(lexeme.form)
  return content.lexemes.filter((l) => unregistered.has(l.id) && l.lang === lexeme.lang && formKey(l.form) === key)
}
