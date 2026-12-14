/**
 * 資料模型與交換格式的 schema（唯一來源）。
 * 契約見 docs/specs/data-model-spec.md；修改欄位前先詢問作者。
 *
 * 知識圖譜：
 *   Lexeme（某語言的詞）──Sense（詞義）──▶ Concept（語言無關的意義）
 *   Concept ──ConceptRelation（is_a、part_of、opposite_of…）──▶ Concept
 * 一個詞可以連到多個概念（一詞多義），一個概念也可以有多個詞（同義詞）。
 *
 * 學習路線：故事（Story）分成章（Chapter）與集（Episode），一個故事可以用在多個語言。
 * 集帶進該語言的字母／音標（Symbol）與題目（Question），學完後進 SRS 用不同題型複習。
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

/**
 * 概念：語言無關的錨點，意思由連到它的詞決定，畫面上也用詞來顯示。
 * gloss 是選填的備註（給編輯的人看），不當作翻譯或定義。
 */
export const conceptSchema = z.object({
  id,
  gloss: z.string().min(1).optional(),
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
export const senseSchema = z
  .object({
    id,
    lexemeId: id,
    conceptId: id,
    /** 這個詞在這個意思下的定義，用詞本身的語言寫 */
    definition: z.string().min(1).optional(),
    /**
     * 同一個定義用其他語言寫的版本，以語言代碼為鍵。單字卡要有用系統語言寫的定義才不會鎖住：
     * 系統語言和詞同語言時看 definition，否則看這裡（見 graph.ts 的 definitionIn）。
     */
    definitionTranslations: z.record(lang, z.string().min(1)).optional(),
    note: z.string().min(1).optional(),
    register: z.enum(REGISTERS).optional(),
    examples: z.array(example).default([]),
  })

/** 字母／音標的例詞：只是文字，不連到圖譜。 */
const symbolExample = z.object({
  text: z.string().min(1),
  reading: z.string().min(1).optional(),
  translations: z.record(lang, z.string().min(1)).optional(),
})

/**
 * 語言包裡的發音單位：韓文字母、注音符號、KK 音標、印尼文的特殊拼法等。
 * 不屬於概念圖譜，語意只透過例詞選填。
 */
export const symbolSchema = z.object({
  id,
  lang,
  /** 卡片正面顯示的符號，例：ㄱ、ㄅ、[æ]、ny */
  symbol: z.string().min(1),
  /** 分組，依語言自訂，例：基本子音、複合母音、聲調 */
  group: z.string().min(1),
  /** 標音方式 → 值，例：{ rr: "g/k", ipa: "/k/" }；標籤見 shared/languages.ts 的 READING_LABELS */
  readings: z.record(z.string().min(1), z.string().min(1)).default({}),
  note: z.string().min(1).optional(),
  examples: z.array(symbolExample).default([]),
  /** 學習順序，小的先出 */
  order: z.number().int().min(0),
  /** 屬於哪一集；屬於某一集的字母要在那一集練習過才會進複習 */
  episodeId: id.optional(),
  tags,
})

/** 台詞裡要強調的部分（通常是這一集的文法）用 [[ ]] 標起來，例：I [[am]] Mia. */
export const HIGHLIGHT_PATTERN = /\[\[([^[\]]+)\]\]/g

/**
 * 多語言文字：語言代碼 → 文字。故事是語言無關的，同一個故事換學習語言就成立：
 * 旁白、標題用系統語言顯示；台詞用學習語言顯示，系統語言的版本當翻譯。
 */
const localized = z
  .record(lang, z.string().min(1))
  .refine((r) => Object.keys(r).length > 0, { message: '至少要有一種語言的文字' })

/** 集說明的段落：文字、提示、表格（例：動詞變化表）、例句。 */
export const lessonBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1) }),
  z.object({ type: z.literal('tip'), text: z.string().min(1) }),
  z.object({
    type: z.literal('table'),
    headers: z.array(z.string()).min(1),
    rows: z.array(z.array(z.string())).min(1),
  }),
  z.object({ type: z.literal('examples'), items: z.array(example).min(1) }),
])

/** 劇本的一段：旁白（系統語言）或某個角色的台詞（學習語言，系統語言的版本當翻譯）。 */
export const scriptLineSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('narration'), text: localized }),
  z.object({ type: z.literal('line'), speaker: id, text: localized }),
])

/** 某個語言版本在這一集要學的東西：例：英文版學 be 動詞、韓文版學 이다。 */
export const episodeLessonSchema = z.object({
  topic: z.string().min(1),
  summary: z.string().min(1).optional(),
  blocks: z.array(lessonBlockSchema).default([]),
})

/**
 * 集（Episode）：故事的一段。先讀劇本，再看這個語言版本的說明，最後做練習。
 * 練習的字母與題目用 episodeId 指回集，並且只屬於某個語言。
 */
export const storyEpisodeSchema = z.object({
  id,
  title: localized,
  /** 場景說明，例：「Mia 到了宿舍，室友 Jake 來開門。」 */
  setting: localized.optional(),
  script: z.array(scriptLineSchema).default([]),
  /** 語言代碼 → 這一集在該語言要學什麼；沒有的語言，這一集在那個語言只能讀劇本 */
  lessons: z.record(lang, episodeLessonSchema).default({}),
})

export const chapterSchema = z.object({
  id,
  title: localized,
  summary: localized.optional(),
  episodes: z.array(storyEpisodeSchema).min(1),
})

export const characterSchema = z.object({
  id,
  name: localized,
})

/**
 * 故事：整套學習路線的劇本，分成多個章（Chapter），每章有多個集（Episode）。
 * 從零開始：第一章先學發音，台詞從最短的句子開始。可以有多個故事，讓路線不無聊。
 */
export const storySchema = z
  .object({
    id,
    title: localized,
    summary: localized.optional(),
    characters: z.array(characterSchema).default([]),
    chapters: z.array(chapterSchema).min(1),
    tags,
  })
  .superRefine((story, ctx) => {
    const speakers = new Set(story.characters.map((c) => c.id))
    // 章與集的 ID 在故事裡不能重複（集 ID 也會被題目與字母的 episodeId 參照）
    const ids = new Set<string>()
    story.chapters.forEach((chapter, ci) => {
      if (ids.has(chapter.id)) ctx.addIssue({ code: 'custom', message: `ID 重複：${chapter.id}`, path: ['chapters', ci, 'id'] })
      ids.add(chapter.id)
      chapter.episodes.forEach((episode, ui) => {
        if (ids.has(episode.id)) {
          ctx.addIssue({ code: 'custom', message: `ID 重複：${episode.id}`, path: ['chapters', ci, 'episodes', ui, 'id'] })
        }
        ids.add(episode.id)
        episode.script.forEach((line, li) => {
          if (line.type === 'line' && !speakers.has(line.speaker)) {
            ctx.addIssue({
              code: 'custom',
              message: `找不到角色 ${line.speaker}`,
              path: ['chapters', ci, 'episodes', ui, 'script', li, 'speaker'],
            })
          }
        })
      })
    })
  })

export const passageSchema = z.object({
  id,
  lang,
  title: z.string().min(1),
  body: z.string().min(1),
  conceptIds: z.array(id).default([]),
  tags,
})

/** 填空題的空格語法：{{答案}}；可接受多種寫法時用 | 分隔，第一個是標準答案，例：{{is not|isn't}} */
export const BLANK_PATTERN = /\{\{([^{}]+)\}\}/g

/**
 * 題型：
 *   mcq            選擇題（options + answer，只有一個正確）
 *   multi_select   多選題（options + answers，一個或多個正確，例：選出所有同義詞）
 *   fill_in_blank  填空題（prompt 裡的 {{答案}}）
 *   transform      句子改寫（prompt 是原句，instruction 說要怎麼改，answer 用 | 分隔可接受的寫法）
 */
export const QUESTION_TYPES = ['mcq', 'multi_select', 'fill_in_blank', 'transform'] as const

export const questionSchema = z
  .object({
    id,
    type: z.enum(QUESTION_TYPES),
    lang,
    /** 題目支援的系統語言（未填則不限）；與目前系統語言不一致時不出題。 */
    systemLang: lang.optional(),
    /** 作答說明，例：「選出正確的形式」「改成過去式」 */
    instruction: z.string().min(1).optional(),
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).optional(),
    answer: z.string().optional(),
    /** 多選題的所有正確選項（一個或多個），每個都必須是選項之一 */
    answers: z.array(z.string().min(1)).optional(),
    explanation: z.string().optional(),
    passageId: id.optional(),
    /** 屬於哪一集；屬於某一集的題目要在那一集練習過才會進複習 */
    episodeId: id.optional(),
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
    } else if (q.type === 'multi_select') {
      if (!q.options || q.options.length < 2) {
        ctx.addIssue({ code: 'custom', message: '多選題至少要有兩個選項', path: ['options'] })
      } else if (new Set(q.options).size !== q.options.length) {
        ctx.addIssue({ code: 'custom', message: '多選題的選項不能重複', path: ['options'] })
      } else if (!q.answers?.length) {
        ctx.addIssue({ code: 'custom', message: '多選題至少要有一個正確答案', path: ['answers'] })
      } else if (!q.answers.every((a) => q.options!.includes(a))) {
        ctx.addIssue({ code: 'custom', message: '多選題的每個答案都必須是選項之一', path: ['answers'] })
      }
    } else if (q.type === 'transform') {
      if (!q.answer?.split('|').some((a) => a.trim())) {
        ctx.addIssue({ code: 'custom', message: '改寫題必須有答案', path: ['answer'] })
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
  itemType: z.enum(['concept', 'symbol', 'question']),
  itemId: id,
  lang: lang.optional(),
  easeFactor: z.number().min(1.3),
  intervalDays: z.number().int().min(0),
  repetitions: z.number().int().min(0),
  dueDate: z.iso.date(),
  lastReviewedAt: timestamp.optional(),
  /** 已熟練：不再進複習；取消時可選重新計算或接續原本的排程 */
  mastered: z.boolean().optional(),
})
  .refine((s) => s.itemType !== 'concept' || s.lang !== undefined, { message: '概念的進度必須有 lang', path: ['lang'] })

/** 實戰與題組練習模式（不進 SM-2 排程）：閱讀測驗、對話練習、翻譯練習 */
export const PRACTICE_MODES = ['reading', 'dialogue', 'translation'] as const
export type PracticeMode = (typeof PRACTICE_MODES)[number]

export const practiceSessionSchema = z.object({
  id,
  mode: z.enum(PRACTICE_MODES),
  lang,
  systemLang: lang.optional(),
  title: z.string().min(1),
  passageId: id.optional(),
  conceptIds: z.array(id).default([]),
  prompt: z.string().optional(),
  input: z.string().default(''),
  feedback: z.string().default(''),
  score: z
    .object({
      correct: z.number().int().min(0),
      total: z.number().int().min(1),
    })
    .optional(),
  reviewSource: z.enum(['bridge', 'api', 'static', 'manual']).default('manual'),
  createdAt: timestamp,
})

export const EXCHANGE_VERSION = 1

export const exchangeFileSchema = z.object({
  format: z.literal('noema'),
  version: z.literal(EXCHANGE_VERSION),
  exportedAt: timestamp.optional(),
  concepts: z.array(conceptSchema).default([]),
  relations: z.array(conceptRelationSchema).default([]),
  lexemes: z.array(lexemeSchema).default([]),
  senses: z.array(senseSchema).default([]),
  symbols: z.array(symbolSchema).default([]),
  stories: z.array(storySchema).default([]),
  passages: z.array(passageSchema).default([]),
  questions: z.array(questionSchema).default([]),
})

export const progressFileSchema = z.object({
  format: z.literal('noema-progress'),
  version: z.literal(EXCHANGE_VERSION),
  exportedAt: timestamp.optional(),
  reviewStates: z.array(reviewStateSchema).default([]),
  practiceSessions: z.array(practiceSessionSchema).default([]),
})

export type Concept = z.infer<typeof conceptSchema>
export type ConceptRelation = z.infer<typeof conceptRelationSchema>
export type Lexeme = z.infer<typeof lexemeSchema>
export type Sense = z.infer<typeof senseSchema>
export type LangSymbol = z.infer<typeof symbolSchema>
export type LessonBlock = z.infer<typeof lessonBlockSchema>
export type ScriptLine = z.infer<typeof scriptLineSchema>
export type EpisodeLesson = z.infer<typeof episodeLessonSchema>
export type StoryEpisode = z.infer<typeof storyEpisodeSchema>
export type Chapter = z.infer<typeof chapterSchema>
export type Story = z.infer<typeof storySchema>
export type Localized = Record<string, string>
export type Passage = z.infer<typeof passageSchema>
export type Question = z.infer<typeof questionSchema>
export type ReviewState = z.infer<typeof reviewStateSchema>
export type PracticeSession = z.infer<typeof practiceSessionSchema>
export type ExchangeFile = z.infer<typeof exchangeFileSchema>
export type ProgressFile = z.infer<typeof progressFileSchema>

/** 內容本體（交換格式去掉檔頭），也是 Vault 載入後的記憶體表示。 */
export type ContentData = Omit<ExchangeFile, 'format' | 'version' | 'exportedAt'>

export const ENTITY_KINDS = ['concepts', 'relations', 'lexemes', 'senses', 'symbols', 'stories', 'passages', 'questions'] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

export function emptyContent(): ContentData {
  return { concepts: [], relations: [], lexemes: [], senses: [], symbols: [], stories: [], passages: [], questions: [] }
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
