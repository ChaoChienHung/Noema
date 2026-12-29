/**
 * 從知識圖譜推導的局部視圖。圖的節點是詞義（Sense），只計算「以某個詞義為中心、往外一層」，不建整體圖。
 *
 * - 一詞多義：同一個詞（Lexeme）底下的其他詞義，不另外存。
 * - 同義詞：同語言的 synonym；翻譯：跨語言的 synonym。
 * - 反義詞（antonym）、容易混淆（contrast）、同詞族（family）：只連同語言。
 * 關係都是雙向、不遞移：同義詞的同義詞不會自動成立，只當推薦（見 recommend）。
 */
import { type ContentData, type Lexeme, type RelationType, type Sense, type SenseRelation } from './model.ts'
import { formKey, unregisteredIds } from './placeholders.ts'
import { senseIdsOf } from './questionLinks.ts'

export interface WordSense {
  lexeme: Lexeme
  sense: Sense
}

/** 畫面上的關係分組：synonym 依兩端語言是否相同分成同義詞與翻譯。 */
export type RelationKind = 'synonym' | 'translation' | 'antonym' | 'contrast' | 'family'

/**
 * 畫面上的順序：翻譯、同義、反義、同詞族、容易混淆
 * （作者決定，2026-12-17：先看母語意思，再看同語言的近義與對立；2026-12-19：同詞族放在反義下面）
 */
export const RELATION_KINDS: readonly RelationKind[] = ['translation', 'synonym', 'antonym', 'family', 'contrast']

export interface Neighbor extends WordSense {
  kind: RelationKind
  relation: SenseRelation
}

/**
 * 單字卡缺的資料；有的話鎖住，不進複習。
 * - definition：這個詞義沒有用系統語言寫的定義
 * 翻譯是選填，缺了不鎖，見 ContentGraph.needsTranslation。
 */
export type Missing = 'definition'

/**
 * 詞義用某個語言寫的定義：和詞同語言時是 definition，否則是 definitionTranslations 裡那個語言的版本。
 * 系統語言是使用者的母語，字卡上的定義一律用系統語言顯示。
 */
export function definitionIn({ sense, lexeme }: WordSense, lang: string): string | undefined {
  return lexeme.lang === lang ? sense.definition : sense.definitionTranslations?.[lang]
}

/** 這個意思的讀音：詞義自己有寫就用它，否則用詞的讀音 */
export function pronunciationOf({ sense }: WordSense): string | undefined {
  return sense.pronunciation
}

/** 若同一個詞的所有意思都有相同讀音，回傳該讀音（供列表或卡片格精簡顯示）；否則回傳 undefined */
export function sharedPronunciation(senses: readonly Sense[]): string | undefined {
  if (!senses.length) return undefined
  const first = senses[0].pronunciation
  if (!first) return undefined
  return senses.every((s) => s.pronunciation === first) ? first : undefined
}

/** 用某個語言寫的用法說明：和詞同語言時是 note，否則是 noteTranslations 裡那個語言的版本。 */
export function noteIn({ sense, lexeme }: WordSense, lang: string): string | undefined {
  return lexeme.lang === lang ? sense.note : sense.noteTranslations?.[lang]
}

/** 把用某個語言寫的用法說明放回詞義（和詞同語言時是 note）；空白就拿掉那一份。 */
export function withNoteIn({ sense, lexeme }: WordSense, lang: string, text: string | undefined): Sense {
  const value = text?.trim() || undefined
  if (lexeme.lang === lang) {
    const { note: _n, ...rest } = sense
    return value ? { ...rest, note: value } : rest
  }
  const map = { ...sense.noteTranslations }
  if (value) map[lang] = value
  else delete map[lang]
  const { noteTranslations: _t, ...rest } = sense
  return Object.keys(map).length ? { ...rest, noteTranslations: map } : rest
}

/** 寫入某個語言的定義（和 definitionIn 對應）：和詞同語言時是 definition，否則是 definitionTranslations 裡那個語言的版本。 */
export function withDefinitionIn({ sense, lexeme }: WordSense, lang: string, text: string): Sense {
  if (lexeme.lang === lang) return { ...sense, definition: text }
  return { ...sense, definitionTranslations: { ...sense.definitionTranslations, [lang]: text } }
}

/** 關係在畫面上屬於哪一組。 */
export function relationKind(type: RelationType, sameLang: boolean): RelationKind {
  return type === 'synonym' && !sameLang ? 'translation' : type
}

/** 畫面上的一組要存成哪種關係。 */
export function relationTypeOf(kind: RelationKind): RelationType {
  return kind === 'translation' ? 'synonym' : kind
}

/** 這種關係能不能連這兩個語言。 */
export function relationAllowed(kind: RelationKind, fromLang: string, toLang: string): boolean {
  return kind === 'translation' ? fromLang !== toLang : fromLang === toLang
}

/**
 * 局部圖超過上限時，依關係類型輪流抽樣（round-robin），避免排在後面的關係整類被截掉；
 * 抽完後依 RELATION_KINDS 重新排列，讓同類連線在圖上仍然相鄰。
 */
export function pickBalancedNeighbors(neighbors: readonly Neighbor[], limit: number): Neighbor[] {
  if (neighbors.length <= limit) {
    return [...neighbors].sort((a, b) => RELATION_KINDS.indexOf(a.kind) - RELATION_KINDS.indexOf(b.kind))
  }
  const buckets = RELATION_KINDS.map((k) => neighbors.filter((n) => n.kind === k)).filter((b) => b.length > 0)
  const picked: Neighbor[] = []
  let round = 0
  while (picked.length < limit) {
    let added = false
    for (const bucket of buckets) {
      if (round < bucket.length && picked.length < limit) {
        picked.push(bucket[round])
        added = true
      }
    }
    if (!added) break
    round++
  }
  return picked.sort((a, b) => RELATION_KINDS.indexOf(a.kind) - RELATION_KINDS.indexOf(b.kind))
}

/** 推薦單字每組最多幾個 */
export const RECOMMEND_LIMIT = 5

export class ContentGraph {
  readonly content: ContentData
  private readonly lexemes: Map<string, Lexeme>
  private readonly senses: Map<string, Sense>
  private readonly sensesByLexeme = new Map<string, Sense[]>()
  private readonly relationsBySense = new Map<string, SenseRelation[]>()
  private readonly refCountBySense = new Map<string, number>()
  private unregisteredCache?: Set<string>
  private registeredByForm?: Map<string, Lexeme[]>

  constructor(content: ContentData) {
    this.content = content
    this.lexemes = new Map(content.lexemes.map((l) => [l.id, l]))
    this.senses = new Map(content.senses.map((s) => [s.id, s]))
    for (const s of content.senses) {
      this.sensesByLexeme.set(s.lexemeId, [...(this.sensesByLexeme.get(s.lexemeId) ?? []), s])
    }
    for (const r of content.relations) {
      this.relationsBySense.set(r.from, [...(this.relationsBySense.get(r.from) ?? []), r])
      this.relationsBySense.set(r.to, [...(this.relationsBySense.get(r.to) ?? []), r])
    }
    for (const q of content.questions) {
      for (const sid of senseIdsOf(q)) this.refCountBySense.set(sid, (this.refCountBySense.get(sid) ?? 0) + 1)
    }
    for (const p of content.passages) {
      for (const sid of p.senseIds) this.refCountBySense.set(sid, (this.refCountBySense.get(sid) ?? 0) + 1)
    }
  }

  /** 未註冊的詞（新增別的詞時順帶出現、還沒新增過的；規則見 shared/placeholders.ts 的 isUnregistered） */
  isUnregistered(lexemeId: string): boolean {
    this.unregisteredCache ??= unregisteredIds(this.content)
    return this.unregisteredCache.has(lexemeId)
  }

  /** 同語言、同拼法、已註冊的詞 */
  registeredForms(lang: string, form: string): Lexeme[] {
    if (!this.registeredByForm) {
      this.registeredByForm = new Map()
      for (const l of this.content.lexemes) {
        if (this.isUnregistered(l.id)) continue
        const key = `${l.lang}\u0000${formKey(l.form)}`
        const list = this.registeredByForm.get(key)
        if (list) list.push(l)
        else this.registeredByForm.set(key, [l])
      }
    }
    return this.registeredByForm.get(`${lang}\u0000${formKey(form)}`) ?? []
  }

  /**
   * 連到這個未註冊的詞的關係是不是「待確認」：卡庫已經有同拼法的詞、合起來有好幾個意思，不知道要接哪一個。
   * 是的話回傳那個詞（點連結就打開它，讓使用者選意思）；不是就回傳 undefined。
   */
  unsureWord(lexemeId: string): Lexeme | undefined {
    const lexeme = this.lexemes.get(lexemeId)
    if (!lexeme || !this.isUnregistered(lexemeId)) return undefined
    const same = this.registeredForms(lexeme.lang, lexeme.form)
    return same.reduce((n, l) => n + this.sensesOf(l.id).length, 0) > 1 ? same[0] : undefined
  }

  lexeme(id: string): Lexeme | undefined {
    return this.lexemes.get(id)
  }

  sense(id: string): Sense | undefined {
    return this.senses.get(id)
  }

  /** 詞義連同它的詞。 */
  word(senseId: string): WordSense | undefined {
    const sense = this.senses.get(senseId)
    const lexeme = sense && this.lexemes.get(sense.lexemeId)
    return sense && lexeme ? { sense, lexeme } : undefined
  }

  /** 一個詞的所有詞義（一詞多義），依資料順序。 */
  sensesOf(lexemeId: string): Sense[] {
    return this.sensesByLexeme.get(lexemeId) ?? []
  }

  /** 詞義在它的詞裡是第幾個（從 1 開始）；只有一個詞義時回傳 undefined，畫面上不用編號。 */
  senseNumber(senseId: string): number | undefined {
    const sense = this.senses.get(senseId)
    if (!sense) return undefined
    const all = this.sensesOf(sense.lexemeId)
    return all.length > 1 ? all.findIndex((s) => s.id === senseId) + 1 : undefined
  }

  /** 某語言的所有詞義，也就是這個語言的單字卡。 */
  words(lang: string): WordSense[] {
    return this.content.senses
      .map((sense) => ({ sense, lexeme: this.lexemes.get(sense.lexemeId)! }))
      .filter((w) => w.lexeme && w.lexeme.lang === lang)
  }

  /** 單字卡缺什麼；空陣列表示資料齊全：要有用系統語言寫的定義。 */
  missing(senseId: string, systemLang: string): Missing[] {
    const w = this.word(senseId)
    return w && definitionIn(w, systemLang) ? [] : ['definition']
  }

  /** 雙語模式下還沒有系統語言的翻譯：選填，不鎖卡，只是待填。 */
  needsTranslation(senseId: string, systemLang: string): boolean {
    const w = this.word(senseId)
    return !!w && w.lexeme.lang !== systemLang && !this.translations(senseId, systemLang).length
  }

  /** 某語言裡寫法相同的詞（不分大小寫、忽略前後空白）。 */
  lexemesByForm(lang: string, form: string): Lexeme[] {
    const key = form.trim().toLowerCase()
    if (!key) return []
    return this.content.lexemes.filter((l) => l.lang === lang && l.form.toLowerCase() === key)
  }

  /** 中心詞義往外一層的所有鄰居。已在同義／反義出現的詞義，不再重複列在容易混淆（contrast）。 */
  neighbors(senseId: string): Neighbor[] {
    const center = this.word(senseId)
    if (!center) return []
    const raw: Neighbor[] = []
    const stronger = new Set<string>()
    for (const relation of this.relationsBySense.get(senseId) ?? []) {
      const other = this.word(relation.from === senseId ? relation.to : relation.from)
      if (!other) continue
      const kind = relationKind(relation.type, other.lexeme.lang === center.lexeme.lang)
      if (kind === 'synonym' || kind === 'antonym') stronger.add(other.sense.id)
      raw.push({ ...other, relation, kind })
    }
    return raw.filter((n) => n.kind !== 'contrast' || !stronger.has(n.sense.id))
  }

  /** 單一詞義的被連結總數：詞義關係數 + 關聯題目與文章數。 */
  senseLinkCount(senseId: string): number {
    return this.neighbors(senseId).length + (this.refCountBySense.get(senseId) ?? 0)
  }

  /** 整個詞所有詞義的被連結總數（0 表示完全沒有關係、題目或文章連到它）。 */
  lexemeLinkCount(lexemeId: string): number {
    return this.sensesOf(lexemeId).reduce((sum, s) => sum + this.senseLinkCount(s.id), 0)
  }

  /** 某一組的鄰居；translation 可以限定語言。 */
  related(senseId: string, kind: RelationKind, lang?: string): WordSense[] {
    return this.neighbors(senseId)
      .filter((n) => n.kind === kind && (!lang || n.lexeme.lang === lang))
      .map(({ lexeme, sense }) => ({ lexeme, sense }))
  }

  synonyms(senseId: string): WordSense[] {
    return this.related(senseId, 'synonym')
  }

  antonyms(senseId: string): WordSense[] {
    return this.related(senseId, 'antonym')
  }

  translations(senseId: string, lang?: string): WordSense[] {
    return this.related(senseId, 'translation', lang)
  }

  /** 兩個詞義之間已經有這種關係了嗎。 */
  hasRelation(a: string, kind: RelationKind, b: string): boolean {
    return this.neighbors(a).some((n) => n.kind === kind && n.sense.id === b)
  }

  /**
   * 推薦單字：只走一層，不自動寫入，使用者點了才連上。
   * - synonym：同義詞的同義詞
   * - antonym：反義詞的同義詞、同義詞的反義詞
   * - translation：同義詞的翻譯、翻譯的同義詞（可限定語言）
   * - contrast：不推薦。容易混淆是兩個詞之間的事（多半是拼法像），不會跟著同義詞傳下去。
   * - family：不推薦。同詞族看詞形，同義詞的派生詞不一定是這個詞的派生詞。
   * 按證據排序（作者決定，2026-12-17）：一個候選有幾條路走得到（經過幾個不同的中間詞）就是幾分。
   * 中間詞有兩個以上時，只列至少兩條路走得到的；只有一個中間詞時，一條路也列。
   * 同分照寫法排，每組最多 RECOMMEND_LIMIT 個。已經連上的與自己不推薦。
   * 待確認的詞（unsureWord）不知道是哪個意思，不當中間詞也不推薦。
   */
  recommend(senseId: string, kind: RelationKind, lang?: string): WordSense[] {
    if (kind === 'contrast' || kind === 'family') return []
    const via: [RelationKind, RelationKind][] =
      kind === 'synonym'
        ? [['synonym', 'synonym']]
        : kind === 'antonym'
          ? [
              ['antonym', 'synonym'],
              ['synonym', 'antonym'],
            ]
          : [
              ['synonym', 'translation'],
              ['translation', 'synonym'],
            ]
    const existing = new Set([senseId, ...this.related(senseId, kind).map((w) => w.sense.id)])
    const hops = new Set<string>()
    const found = new Map<string, { word: WordSense; via: Set<string> }>()
    for (const [first, second] of via) {
      for (const hop of this.related(senseId, first)) {
        if (this.unsureWord(hop.lexeme.id)) continue
        hops.add(hop.sense.id)
        for (const w of this.related(hop.sense.id, second)) {
          if (existing.has(w.sense.id) || (lang && w.lexeme.lang !== lang) || this.unsureWord(w.lexeme.id)) continue
          const entry = found.get(w.sense.id) ?? { word: w, via: new Set<string>() }
          entry.via.add(hop.sense.id)
          found.set(w.sense.id, entry)
        }
      }
    }
    const minPaths = hops.size >= 2 ? 2 : 1
    return [...found.values()]
      .filter((e) => e.via.size >= minPaths)
      .sort((a, b) => b.via.size - a.via.size || a.word.lexeme.form.localeCompare(b.word.lexeme.form))
      .slice(0, RECOMMEND_LIMIT)
      .map((e) => e.word)
  }
}
