/**
 * 資料模型與交換格式的 schema（唯一來源）。
 * 契約見 docs/specs/data-model-spec.md；修改欄位前先詢問作者。
 */
import { z } from 'zod'
import { isKnownLanguage } from './languages.ts'

/** ID 也會被當成 Vault 的檔名，只允許安全字元，避免路徑穿越。 */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

const id = z.string().regex(ID_PATTERN, 'ID 只能包含英數字、點、底線、連字號，且以英數字開頭（最多 128 字元）')
const lang = z.string().refine(isKnownLanguage, { message: '不在語言註冊表中的語言代碼' })
const timestamp = z.iso.datetime({ offset: true })
const tags = z.array(z.string().min(1)).default([])

export const conceptSchema = z.object({
  id,
  gloss: z.string().min(1),
  image: z.string().optional(),
  tags,
  createdAt: timestamp,
  updatedAt: timestamp,
})

export const lexemeSchema = z.object({
  id,
  conceptId: id,
  lang,
  form: z.string().min(1),
  pronunciation: z.string().optional(),
  examples: z.array(z.object({ text: z.string().min(1), translation: z.string().optional() })).default([]),
  langData: z.record(z.string(), z.unknown()).optional(),
  createdAt: timestamp,
  updatedAt: timestamp,
})

export const conceptSplitSchema = z.object({
  conceptId: id,
  lang,
  note: z.string().min(1),
  lexemeIds: z.array(id).min(2, '概念拆分至少要有兩個詞'),
})

export const relationSchema = z
  .object({
    id,
    type: z.enum(['synonym', 'antonym']),
    fromLexemeId: id,
    toLexemeId: id,
  })
  .refine((r) => r.fromLexemeId !== r.toLexemeId, { message: '關係不能指向自己', path: ['toLexemeId'] })

export const cardSchema = z
  .object({
    id,
    conceptId: id,
    frontLang: lang,
    backLang: lang,
  })
  .refine((c) => c.frontLang !== c.backLang, { message: '正反面語言不能相同', path: ['backLang'] })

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

export const reviewStateSchema = z.object({
  itemType: z.enum(['card', 'question']),
  itemId: id,
  easeFactor: z.number().min(1.3),
  intervalDays: z.number().int().min(0),
  repetitions: z.number().int().min(0),
  dueDate: z.iso.date(),
  lastReviewedAt: timestamp.optional(),
})

export const EXCHANGE_VERSION = 1

export const exchangeFileSchema = z.object({
  format: z.literal('noema'),
  version: z.literal(EXCHANGE_VERSION),
  exportedAt: timestamp.optional(),
  concepts: z.array(conceptSchema).default([]),
  lexemes: z.array(lexemeSchema).default([]),
  splits: z.array(conceptSplitSchema).default([]),
  relations: z.array(relationSchema).default([]),
  cards: z.array(cardSchema).default([]),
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
export type Lexeme = z.infer<typeof lexemeSchema>
export type ConceptSplit = z.infer<typeof conceptSplitSchema>
export type Relation = z.infer<typeof relationSchema>
export type Card = z.infer<typeof cardSchema>
export type Passage = z.infer<typeof passageSchema>
export type Question = z.infer<typeof questionSchema>
export type ReviewState = z.infer<typeof reviewStateSchema>
export type ExchangeFile = z.infer<typeof exchangeFileSchema>
export type ProgressFile = z.infer<typeof progressFileSchema>

/** 內容本體（交換格式去掉檔頭），也是 Vault 載入後的記憶體表示。 */
export type ContentData = Omit<ExchangeFile, 'format' | 'version' | 'exportedAt'>

export const ENTITY_KINDS = ['concepts', 'lexemes', 'splits', 'relations', 'cards', 'passages', 'questions'] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

export function emptyContent(): ContentData {
  return { concepts: [], lexemes: [], splits: [], relations: [], cards: [], passages: [], questions: [] }
}

/** 每種實體在合併時用的鍵；Concept Split 沒有自己的 ID，以「概念 + 語言」識別。 */
export function entityKey(kind: EntityKind, item: { id?: string; conceptId?: string; lang?: string }): string {
  if (kind === 'splits') return `${item.conceptId}:${item.lang}`
  return item.id as string
}
