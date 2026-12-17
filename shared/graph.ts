/**
 * 從知識圖譜推導的局部視圖。圖的節點是詞義（Sense），只計算「以某個詞義為中心、往外一層」，不建整體圖。
 *
 * - 一詞多義：同一個詞（Lexeme）底下的其他詞義，不另外存。
 * - 同義詞：同語言的 synonym；翻譯：跨語言的 synonym。
 * - 反義詞（antonym）、容易混淆（contrast）：只連同語言。
 * 關係都是雙向、不遞移：同義詞的同義詞不會自動成立，只當推薦（見 recommend）。
 */
import { type ContentData, type Lexeme, type RelationType, type Sense, type SenseRelation } from './model.ts'

export interface WordSense {
  lexeme: Lexeme
  sense: Sense
}

/** 畫面上的關係分組：synonym 依兩端語言是否相同分成同義詞與翻譯。 */
export type RelationKind = 'synonym' | 'translation' | 'antonym' | 'contrast'

export const RELATION_KINDS: readonly RelationKind[] = ['synonym', 'translation', 'antonym', 'contrast']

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
export function pronunciationOf({ sense, lexeme }: WordSense): string | undefined {
  return sense.pronunciation ?? lexeme.pronunciation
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

export class ContentGraph {
  readonly content: ContentData
  private readonly lexemes: Map<string, Lexeme>
  private readonly senses: Map<string, Sense>
  private readonly sensesByLexeme = new Map<string, Sense[]>()
  private readonly relationsBySense = new Map<string, SenseRelation[]>()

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

  /** 中心詞義往外一層的所有鄰居。 */
  neighbors(senseId: string): Neighbor[] {
    const center = this.word(senseId)
    if (!center) return []
    const result: Neighbor[] = []
    for (const relation of this.relationsBySense.get(senseId) ?? []) {
      const other = this.word(relation.from === senseId ? relation.to : relation.from)
      if (!other) continue
      result.push({ ...other, relation, kind: relationKind(relation.type, other.lexeme.lang === center.lexeme.lang) })
    }
    return result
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
   * - contrast：同義詞的「容易混淆」
   * - translation：同義詞的翻譯、翻譯的同義詞（可限定語言）
   * 已經連上的與自己不推薦。
   */
  recommend(senseId: string, kind: RelationKind, lang?: string): WordSense[] {
    const via: [RelationKind, RelationKind][] =
      kind === 'synonym'
        ? [['synonym', 'synonym']]
        : kind === 'antonym'
          ? [
              ['antonym', 'synonym'],
              ['synonym', 'antonym'],
            ]
          : kind === 'contrast'
            ? [['synonym', 'contrast']]
            : [
                ['synonym', 'translation'],
                ['translation', 'synonym'],
              ]
    const existing = new Set([senseId, ...this.related(senseId, kind).map((w) => w.sense.id)])
    const result = new Map<string, WordSense>()
    for (const [first, second] of via) {
      for (const hop of this.related(senseId, first)) {
        for (const w of this.related(hop.sense.id, second)) {
          if (existing.has(w.sense.id) || (lang && w.lexeme.lang !== lang)) continue
          result.set(w.sense.id, w)
        }
      }
    }
    return [...result.values()]
  }
}
