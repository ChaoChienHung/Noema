/**
 * 從知識圖譜推導的局部視圖。只計算「以某個概念為中心、往外一層」的內容，不建整體圖。
 *
 * - 同義詞：同一語言裡連到同一個概念的詞。
 * - 反義詞：連到 opposite_of 概念的詞。
 * - 一詞多義：同一個詞連到的其他概念。
 * - 概念拆分：上層概念的各個下層概念（is_a）在每個語言各用哪些詞。
 */
import { isSymmetric, type Concept, type ContentData, type Lexeme, type RelationType, type Sense } from './model.ts'

export interface WordSense {
  lexeme: Lexeme
  sense: Sense
}

export interface Neighbor {
  concept: Concept
  /** 從中心概念看過去的關係；有方向的關係反過來看時用 *_inverse 表示 */
  relation: RelationType | 'is_a_inverse' | 'part_of_inverse'
}

export interface SplitRow {
  concept: Concept
  /** 語言代碼 → 這個下層概念在該語言的詞 */
  words: Record<string, Lexeme[]>
}

/**
 * 單字卡缺的資料；有任何一項就鎖住，不進複習。
 * - word：這個概念還沒有學習語言的詞（還不是字卡，只出現在概念頁的「待補」）
 * - translation：系統語言和學習語言不同，但沒有系統語言的詞
 * - definition：單語模式，學習語言的詞都沒有定義
 */
export type Missing = 'word' | 'translation' | 'definition'

export class ContentGraph {
  readonly content: ContentData
  private readonly concepts: Map<string, Concept>
  private readonly lexemes: Map<string, Lexeme>
  private readonly sensesByConcept = new Map<string, Sense[]>()
  private readonly sensesByLexeme = new Map<string, Sense[]>()

  constructor(content: ContentData) {
    this.content = content
    this.concepts = new Map(content.concepts.map((c) => [c.id, c]))
    this.lexemes = new Map(content.lexemes.map((l) => [l.id, l]))
    for (const s of content.senses) {
      this.sensesByConcept.set(s.conceptId, [...(this.sensesByConcept.get(s.conceptId) ?? []), s])
      this.sensesByLexeme.set(s.lexemeId, [...(this.sensesByLexeme.get(s.lexemeId) ?? []), s])
    }
  }

  concept(id: string): Concept | undefined {
    return this.concepts.get(id)
  }

  lexeme(id: string): Lexeme | undefined {
    return this.lexemes.get(id)
  }

  /** 連到某概念的詞（可限定語言），依資料順序。 */
  wordsFor(conceptId: string, lang?: string): WordSense[] {
    return (this.sensesByConcept.get(conceptId) ?? [])
      .map((sense) => ({ sense, lexeme: this.lexemes.get(sense.lexemeId)! }))
      .filter((w) => w.lexeme && (!lang || w.lexeme.lang === lang))
  }

  /** 在某語言裡有詞的概念，也就是這個語言可以複習的字卡。 */
  reviewableConcepts(lang: string): Concept[] {
    return this.content.concepts.filter((c) => this.wordsFor(c.id, lang).length > 0)
  }

  /** 單字卡缺什麼；空陣列表示資料齊全。只看直接連在概念上的詞，不跨詞推導翻譯。 */
  missing(conceptId: string, learnLang: string, systemLang: string): Missing[] {
    const learnWords = this.wordsFor(conceptId, learnLang)
    if (!learnWords.length) return ['word']
    if (systemLang === learnLang) return learnWords.some((w) => w.sense.definition) ? [] : ['definition']
    return this.wordsFor(conceptId, systemLang).length ? [] : ['translation']
  }

  /** 某語言裡寫法相同的詞（不分大小寫、忽略前後空白）。 */
  lexemesByForm(lang: string, form: string): Lexeme[] {
    const key = form.trim().toLowerCase()
    if (!key) return []
    return this.content.lexemes.filter((l) => l.lang === lang && l.form.toLowerCase() === key)
  }

  /** 某個詞連到的所有概念。 */
  conceptsOf(lexemeId: string): Concept[] {
    return (this.sensesByLexeme.get(lexemeId) ?? []).map((s) => this.concepts.get(s.conceptId)!).filter(Boolean)
  }

  /** 一詞多義：這個詞除了 exceptConceptId 之外還表示哪些概念。 */
  otherMeanings(lexemeId: string, exceptConceptId: string): Concept[] {
    return this.conceptsOf(lexemeId).filter((c) => c.id !== exceptConceptId)
  }

  /** 中心概念往外一層的鄰居。 */
  neighbors(conceptId: string): Neighbor[] {
    const result: Neighbor[] = []
    for (const r of this.content.relations) {
      if (r.from === conceptId) {
        const concept = this.concepts.get(r.to)
        if (concept) result.push({ concept, relation: r.type })
      } else if (r.to === conceptId) {
        const concept = this.concepts.get(r.from)
        if (!concept) continue
        if (isSymmetric(r.type)) result.push({ concept, relation: r.type })
        else result.push({ concept, relation: `${r.type}_inverse` as 'is_a_inverse' | 'part_of_inverse' })
      }
    }
    return result
  }

  /** 同一語言裡和這個詞共用某個概念的其他詞。 */
  synonyms(lexemeId: string): Lexeme[] {
    const lex = this.lexemes.get(lexemeId)
    if (!lex) return []
    const seen = new Set<string>([lexemeId])
    const result: Lexeme[] = []
    for (const concept of this.conceptsOf(lexemeId)) {
      for (const { lexeme } of this.wordsFor(concept.id, lex.lang)) {
        if (!seen.has(lexeme.id)) {
          seen.add(lexeme.id)
          result.push(lexeme)
        }
      }
    }
    return result
  }

  /** 同一語言裡，連到 opposite_of 概念的詞。 */
  antonyms(lexemeId: string): Lexeme[] {
    const lex = this.lexemes.get(lexemeId)
    if (!lex) return []
    const seen = new Set<string>()
    const result: Lexeme[] = []
    for (const concept of this.conceptsOf(lexemeId)) {
      for (const n of this.neighbors(concept.id)) {
        if (n.relation !== 'opposite_of') continue
        for (const { lexeme } of this.wordsFor(n.concept.id, lex.lang)) {
          if (!seen.has(lexeme.id)) {
            seen.add(lexeme.id)
            result.push(lexeme)
          }
        }
      }
    }
    return result
  }

  /**
   * 概念拆分：上層概念的下層概念（is_a 指向它的概念）在各語言的詞。
   * 沒有下層概念時回傳空陣列。
   */
  split(conceptId: string, langs: readonly string[]): SplitRow[] {
    return this.neighbors(conceptId)
      .filter((n) => n.relation === 'is_a_inverse')
      .map((n) => ({
        concept: n.concept,
        words: Object.fromEntries(langs.map((l) => [l, this.wordsFor(n.concept.id, l).map((w) => w.lexeme)])),
      }))
  }
}
