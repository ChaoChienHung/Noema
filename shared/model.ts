/**
 * 資料模型與交換格式的 schema（唯一來源）。
 * 契約見 docs/specs/data-model-spec.md；修改欄位前先詢問作者。
 *
 * 知識圖譜：
 *   Lexeme（某語言的詞）──Sense（詞義）──▶ Concept（語言無關的意義）
 *   Concept ──ConceptRelation（is_a、part_of、opposite_of…）──▶ Concept
 * 一個詞可以連到多個概念（一詞多義），一個概念也可以有多個詞（同義詞）。
 */
import { z } from 'zod'
import { isKnownLanguage } from './languages.ts'

/** ID 也會被當成 Vault 的檔名，只允許安全字元，避免路徑穿越。 */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

const id = z.string().regex(ID_PATTERN, 'ID 只能包含英數字、點、底線、連字號，且以英數字開頭（最多 128 字元）')
const lang = z.string().refine(isKnownLanguage, { message: '不在語言註冊表中的語言代碼' })
const timestamp = z.iso.datetime({ offset: true })
const tags = z.array(z.string().min(1)).default([])
/** 例句；translations 以語言代碼為鍵，依使用者的系統語言顯示。 */
const example = z.object({
  text: z.string().min(1),
  translations: z.record(lang, z.string().min(1)).optional(),
})

export const conceptSchema = z.object({
  id,
  gloss: z.string().min(1),
  image: z.string().optional(),
  tags,
  createdAt: timestamp,
  updatedAt: timestamp,
})

/** 有方向的關係：from is_a to（from 是 to 的一種）、from part_of to。 */
export const DIRECTED_RELATIONS = ['is_a', 'part_of'] as const
/** 對稱的關係：存一筆，兩個方向都成立。 */
export const SYMMETRIC_RELATIONS = ['opposite_of', 'contrasts_with', 'relates_to'] as const
export const RELATION_TYPES = [...DIRECTED_RELATIONS, ...SYMMETRIC_RELATIONS] as const
export type RelationType = (typeof RELATION_TYPES)[number]

export function isSymmetric(type: RelationType): boolean {
  return (SYMMETRIC_RELATIONS as readonly string[]).includes(type)
}

export const conceptRelationSchema = z
  .object({
    from: id,
    type: z.enum(RELATION_TYPES),
    to: id,
  })
  .refine((r) => r.from !== r.to, { message: '關係不能指向自己', path: ['to'] })

export const lexemeSchema = z.object({
  id,
  lang,
  form: z.string().min(1),
  pronunciation: z.string().optional(),
  /** 語言特有欄位，例：中文量詞 { measureWord: "碗" }、印尼文詞根 { root: "makan" } */
  langData: z.record(z.string(), z.unknown()).optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
})

export const REGISTERS = ['formal', 'neutral', 'informal'] as const

/** 詞義：詞與概念之間的一條邊。語感、正式程度、用法差異寫在這裡，不另開概念。 */
export const senseSchema = z.object({
  id,
  lexemeId: id,
  conceptId: id,
  note: z.string().min(1).optional(),
  register: z.enum(REGISTERS).optional(),
  examples: z.array(example).default([]),
})

export const passageSchema = z.object({
  id,
  lang,
  title: z.string().min(1),
  body: z.string().min(1),
  conceptIds: z.array(id).default([]),
  tags,
})

/** 填空題的空格語法：{{答案}} */
export const BLANK_PATTERN = /\{\{([^{}]+)\}\}/g

export const questionSchema = z
  .object({
    id,
    type: z.enum(['mcq', 'fill_in_blank']),
    lang,
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).optional(),
    answer: z.string().optional(),
    explanation: z.string().optional(),
    passageId: id.optional(),
    conceptIds: z.array(id).default([]),
    difficulty: z.number().int().min(1).max(5).optional(),
    source: z.enum(['manual', 'ai', 'import']),
    tags,
  })
  .superRefine((q, ctx) => {
    if (q.type === 'mcq') {
      if (!q.options || q.options.length < 2) {
        ctx.addIssue({ code: 'custom', message: '選擇題至少要有兩個選項', path: ['options'] })
      } else if (!q.answer || !q.options.includes(q.answer)) {
        ctx.addIssue({ code: 'custom', message: '選擇題的答案必須是選項之一', path: ['answer'] })
      }
    } else if (!q.prompt.match(BLANK_PATTERN)) {
      ctx.addIssue({ code: 'custom', message: '填空題的題目至少要有一個 {{答案}} 空格', path: ['prompt'] })
    }
  })

/**
 * 複習進度。字卡不另外存：概念在學習語言裡有詞，就是一張卡，
 * 所以概念的進度依「概念 × 語言」分開記（itemType: concept 時必須有 lang）。
 */
export const reviewStateSchema = z
  .object({
  itemType: z.enum(['concept', 'question']),
  itemId: id,
  lang: lang.optional(),
  easeFactor: z.number().min(1.3),
  intervalDays: z.number().int().min(0),
  repetitions: z.number().int().min(0),
  dueDate: z.iso.date(),
  lastReviewedAt: timestamp.optional(),
})
  .refine((s) => s.itemType !== 'concept' || s.lang !== undefined, { message: '概念的進度必須有 lang', path: ['lang'] })

export const EXCHANGE_VERSION = 1

export const exchangeFileSchema = z.object({
  format: z.literal('noema'),
  version: z.literal(EXCHANGE_VERSION),
  exportedAt: timestamp.optional(),
  concepts: z.array(conceptSchema).default([]),
  relations: z.array(conceptRelationSchema).default([]),
  lexemes: z.array(lexemeSchema).default([]),
  senses: z.array(senseSchema).default([]),
  passages: z.array(passageSchema).default([]),
  questions: z.array(questionSchema).default([]),
})

export const progressFileSchema = z.object({
  format: z.literal('noema-progress'),
  version: z.literal(EXCHANGE_VERSION),
  exportedAt: timestamp.optional(),
  reviewStates: z.array(reviewStateSchema).default([]),
})

export type Concept = z.infer<typeof conceptSchema>
export type ConceptRelation = z.infer<typeof conceptRelationSchema>
export type Lexeme = z.infer<typeof lexemeSchema>
export type Sense = z.infer<typeof senseSchema>
export type Passage = z.infer<typeof passageSchema>
export type Question = z.infer<typeof questionSchema>
export type ReviewState = z.infer<typeof reviewStateSchema>
export type ExchangeFile = z.infer<typeof exchangeFileSchema>
export type ProgressFile = z.infer<typeof progressFileSchema>

/** 內容本體（交換格式去掉檔頭），也是 Vault 載入後的記憶體表示。 */
export type ContentData = Omit<ExchangeFile, 'format' | 'version' | 'exportedAt'>

export const ENTITY_KINDS = ['concepts', 'relations', 'lexemes', 'senses', 'passages', 'questions'] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

export function emptyContent(): ContentData {
  return { concepts: [], relations: [], lexemes: [], senses: [], passages: [], questions: [] }
}

/**
 * 每種實體在合併時用的鍵。概念關係沒有自己的 ID，以「from:type:to」識別；
 * 對稱關係把兩端排序，讓 a↔b 與 b↔a 視為同一筆。
 */
export function entityKey(kind: EntityKind, item: object): string {
  if (kind === 'relations') {
    const r = item as ConceptRelation
    if (isSymmetric(r.type)) {
      const [a, b] = [r.from, r.to].sort()
      return `${a}:${r.type}:${b}`
    }
    return `${r.from}:${r.type}:${r.to}`
  }
  return (item as { id: string }).id
}
