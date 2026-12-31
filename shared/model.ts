/**
 * 資料模型與交換格式的 schema（唯一來源）。
 * 契約見 docs/specs/data-model-spec.md；修改欄位前先詢問作者。
 *
 * 知識圖譜（詞義為核心）：
 *   Lexeme（某語言的詞）──▶ Sense（詞義：一個定義、一張單字卡）
 *   Sense ──SenseRelation（synonym、antonym、contrast、family）── Sense
 * 一詞多義是同一個詞底下的多個詞義；同義、反義、容易混淆都連在詞義上，雙向、不遞移。
 * 兩端語言不同的 synonym 就是翻譯。
 *
 * 篇章：故事（Story）分成章（Chapter）與集（Episode），一個故事可以用在多個語言。
 * 集帶進該語言的字母／音標（Symbol）與題目（Question），學完後進 SRS 用不同題型複習。
 */
import { z } from 'zod'
import { isKnownLanguage } from './languages.ts'
import { isUserTag } from './tags.ts'
import { MAX_INTERVAL_DAYS, memoryFromSm2 } from './fsrs.ts'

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
 * 詞義之間的關係，全部是對稱的（存一筆、兩邊都成立），也都不遞移：
 *   synonym   同義；兩端語言不同時就是翻譯
 *   antonym   反義，只連同一個語言
 *   contrast  容易混淆、值得並排比較，只連同一個語言
 *   family    同詞族：派生出來的詞（liable ↔ liability、悲 ↔ 悲傷），連在對應的意思上，只連同一個語言；
 *             拼寫變體（color／colour）與屈折變化（run／ran）不算
 */
export const RELATION_TYPES = ['synonym', 'antonym', 'contrast', 'family'] as const
export type RelationType = (typeof RELATION_TYPES)[number]
/** 只能連同一個語言的關係 */
export const SAME_LANG_RELATIONS: readonly RelationType[] = ['antonym', 'contrast', 'family']

export const senseRelationSchema = z
  .object({
    from: id,
    type: z.enum(RELATION_TYPES),
    to: id,
  })
  .refine((r) => r.from !== r.to, { message: '關係不能指向自己', path: ['to'] })

/** 內容從哪裡來：自己加的、AI 產生的、匯入的。詞庫的「待補」依此分組。 */
export const SOURCES = ['manual', 'ai', 'import'] as const

export const lexemeSchema = z.object({
  id,
  lang,
  form: z.string().min(1),
  /** 詞根／詞源（選填），例：「a-（無）+ gnōstos（知）」、詞綴拆解或漢字詞源 */
  etymology: z.string().min(1).optional(),
  /** 語言特有欄位，例：中文量詞 { measureWord: "碗" }、印尼文詞根 { root: "makan" } */
  langData: z.record(z.string(), z.unknown()).optional(),
  tags,
  createdAt: timestamp,
  updatedAt: timestamp,
})

export const REGISTERS = ['formal', 'neutral', 'informal'] as const

/**
 * 詞性：記在詞義上（同一個詞的不同意思可以是不同詞性，例：exploit 動詞「利用」、名詞「壯舉」）。
 * 不寫進定義文字裡。classifier 是量詞，idiom 是成語、慣用語。
 */
export const PARTS_OF_SPEECH = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'pronoun',
  'preposition',
  'conjunction',
  'interjection',
  'numeral',
  'classifier',
  'particle',
  'idiom',
] as const
export type PartOfSpeech = (typeof PARTS_OF_SPEECH)[number]

/**
 * 詞義：詞的一個意思，像字典裡的一個義項，也是一張單字卡。
 * 同義、反義、翻譯都連在詞義上；語感、正式程度、用法差異寫在 note、register，詞性寫在 partOfSpeech。
 */
export const senseSchema = z
  .object({
    id,
    lexemeId: id,
    /** 這個詞在這個意思下的定義，用詞本身的語言寫 */
    definition: z.string().min(1).optional(),
    /**
     * 同一個定義用其他語言寫的版本，以語言代碼為鍵。單字卡要有用系統語言寫的定義才不會鎖住：
     * 系統語言和詞同語言時看 definition，否則看這裡（見 graph.ts 的 definitionIn）。
     */
    definitionTranslations: z.record(lang, z.string().min(1)).optional(),
    /** 用法說明，用詞本身的語言寫（原文）。系統語言和詞同語言時，畫面顯示這一份。 */
    note: z.string().min(1).optional(),
    /** 同一段用法說明用其他語言寫的版本，以語言代碼為鍵；畫面只顯示系統語言那一份（見 graph.ts 的 noteIn）。 */
    noteTranslations: z.record(lang, z.string().min(1)).optional(),
    /** 詞性（選填） */
    partOfSpeech: z.enum(PARTS_OF_SPEECH).optional(),
    /**
     * 這個意思的讀音（選填，例：破音字、重音不同或不同義項的讀法）。
     */
    pronunciation: z.string().min(1).optional(),
    register: z.enum(REGISTERS).optional(),
    /** 常見搭配詞（選填，純短片語清單，不另建字卡）。相容舊的 { text } 物件寫法。 */
    collocations: z
      .array(z.union([z.string().min(1), z.object({ text: z.string().min(1) }).transform((c) => c.text)]))
      .optional(),
    examples: z.array(example).default([]),
    /** 使用者的標籤（例：GRE、旅遊）：標在詞義（一張卡）上，同一個詞的不同意思可以有不同標籤（2026-12-19） */
    tags,
    source: z.enum(SOURCES).default('import'),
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

/**
 * 文法點（作者 2026-12-31）：一個語言的一個文法，可以讀說明、用題目練習，也有自己的熟練度。
 * 名稱與說明寫給外語學習者看，以系統語言為鍵；沒有目前系統語言的版本時顯示有的那一份。
 * 題目用 links（type: grammar）連過來；規則見 docs/specs/question-link-spec.md。
 */
export const grammarPointSchema = z.object({
  id,
  lang,
  name: localized,
  summary: localized.optional(),
  /** 系統語言 → 說明 */
  lessons: z
    .record(lang, z.array(lessonBlockSchema).min(1))
    .refine((r) => Object.keys(r).length > 0, { message: '至少要有一種語言的說明' }),
  /** 在這個語言裡的學習順序 */
  order: z.number().int().default(0),
  tags,
})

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
 * 故事：整套篇章的劇本，分成多個章（Chapter），每章有多個集（Episode）。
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
  senseIds: z.array(id).default([]),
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

/**
 * 題目裡給學習者看的說明文字（作答說明、提示、解析）：用系統語言寫，以語言代碼為鍵，和卡片的 definitionTranslations 一樣，
 * 換系統語言時顯示那個語言的版本；沒有目前系統語言的版本時，這題和缺定義的卡一樣是已鎖定（見 shared/questionText.ts）。
 * 舊格式是一段字串，語言看題目的 systemLang（沒填就是不限）；tools/migrate-question-text.ts 把它們搬成以語言為鍵。
 */
export const questionTextSchema = z.union([z.string().min(1), z.record(lang, z.string().min(1))])
export type QuestionText = z.infer<typeof questionTextSchema>
/** 解析可以是空字串（舊資料），當成沒有 */
const optionalQuestionText = z.preprocess((v) => (v === '' ? undefined : v), questionTextSchema.optional())

/** 題目可以連到的東西；規則見 docs/specs/question-link-spec.md */
export const QUESTION_LINK_TYPES = ['sense', 'passage', 'grammar'] as const
export const questionLinkSchema = z.object({ type: z.enum(QUESTION_LINK_TYPES), id })
export type QuestionLink = z.infer<typeof questionLinkSchema>

/**
 * 舊格式的 `senseIds` 轉成 `links`，兩個都有就合併；同一個連結只留一次。
 * 讀舊匯出檔、內容包、AI 回覆與舊 Vault 都經過這裡。格式不對的值原樣留給 schema 報錯。
 */
export function migrateQuestionLinks(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const { senseIds, ...rest } = raw as Record<string, unknown>
  if (senseIds !== undefined && !Array.isArray(senseIds)) return { ...rest, links: senseIds }
  if (rest.links !== undefined && !Array.isArray(rest.links)) return rest
  const seen = new Set<string>()
  const links = [...((rest.links as unknown[] | undefined) ?? []), ...(senseIds ?? []).map((id) => ({ type: 'sense', id }))].filter((link) => {
    const { type, id } = (link ?? {}) as { type?: unknown; id?: unknown }
    if (typeof type !== 'string' || typeof id !== 'string') return true
    const key = `${type}:${id}`
    return !seen.has(key) && !!seen.add(key)
  })
  return { ...rest, links }
}

export const questionSchema = z.preprocess(migrateQuestionLinks, z
  .object({
    id,
    type: z.enum(QUESTION_TYPES),
    lang,
    /** 舊格式：說明文字是字串時，它們用的系統語言（未填則不限）。說明文字以語言為鍵之後就不需要。 */
    systemLang: lang.optional(),
    /** 作答說明（只有改寫題用，例：「改成過去式」；其他題型用固定的說明），系統語言 */
    instruction: optionalQuestionText,
    /** 提示：這題在考什麼的補充（例：搭配、語境），作答時按「提示」才顯示；不能直接透露答案。系統語言 */
    hint: optionalQuestionText,
    prompt: z.string().min(1),
    options: z.array(z.string().min(1)).optional(),
    answer: z.string().optional(),
    /** 多選題的所有正確選項（一個或多個），每個都必須是選項之一 */
    answers: z.array(z.string().min(1)).optional(),
    /** 解析，系統語言 */
    explanation: optionalQuestionText,
    passageId: id.optional(),
    /** 屬於哪一集；屬於某一集的題目要在那一集練習過才會進複習 */
    episodeId: id.optional(),
    /** 這一題在考什麼（意思、文章、文法點）；讀寫用 shared/questionLinks.ts */
    links: z.array(questionLinkSchema).default([]),
    /** 重點單字：答案在考的字，寫原形（答案 went → go）。不必在卡庫裡；和 links 的關係見 shared/testedWords.ts */
    testedWords: z.preprocess(
      (v) => {
        const words = typeof v === 'string' ? [v] : v
        if (!Array.isArray(words)) return words
        const cleaned = [...new Set(words.map((w) => (typeof w === 'string' ? w.trim() : w)).filter((w) => w !== ''))]
        return cleaned.length ? cleaned : undefined
      },
      z.array(z.string().min(1)).optional(),
    ),
    difficulty: z.number().int().min(1).max(5).optional(),
    source: z.enum(SOURCES),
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
  }))

/**
 * 複習進度。字卡不另外存：每個詞義就是一張單字卡（itemType: sense）。
 * 詞義、字母、題目本身都屬於某個語言，所以進度不用另外記語言。
 */
export const REVIEW_ITEM_TYPES = ['sense', 'symbol', 'question', 'grammar'] as const
export type ReviewItemType = (typeof REVIEW_ITEM_TYPES)[number]

/**
 * 一張卡的 FSRS 進度（規則見 docs/specs/fsrs-spec.md）。stability／difficulty 第一次評分後才有。
 * 舊格式（SM-2：easeFactor、repetitions、mastered、locked）讀進來時自動換算，寫回時就是新格式。
 */
export const reviewStateSchema = z.preprocess(
  upgradeLegacyReviewState,
  z.object({
    itemType: z.enum(REVIEW_ITEM_TYPES),
    itemId: id,
    /** 穩定度（天）：複習後經過這麼多天，記得的機率剛好 90% */
    stability: z.number().positive().optional(),
    /** 難度 1–10 */
    difficulty: z.number().min(1).max(10).optional(),
    /** 這次排的間隔（天） */
    intervalDays: z.number().int().min(0),
    /** 評分過幾次 */
    reps: z.number().int().min(0),
    dueDate: z.iso.date(),
    lastReviewedAt: timestamp.optional(),
    /** 封存：不進複習，排程保留；取消封存時接著原本的進度 */
    archived: z.literal(true).optional(),
    /**
     * 說的熟練度 1–6（2026-12-19）：實戰練習的回饋調整，只是標記、不影響排程；沒有＝0。
     * 原本的熟練度（由 FSRS 推出）是讀的熟練度。
     */
    speaking: z.number().int().min(1).max(6).optional(),
  }),
)

/** SM-2 時代的進度 → FSRS 進度。不是舊格式就原樣交給 schema 驗證。 */
function upgradeLegacyReviewState(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || !('easeFactor' in raw)) return raw
  const { easeFactor, repetitions, mastered: _mastered, locked, ...rest } = raw as Record<string, unknown>
  const interval = typeof rest.intervalDays === 'number' ? rest.intervalDays : 0
  const reps = typeof repetitions === 'number' ? repetitions : 0
  const reviewed = typeof rest.lastReviewedAt === 'string'
  const memory = reviewed || reps > 0 ? memoryFromSm2(interval, typeof easeFactor === 'number' ? easeFactor : 2.5) : undefined
  let dueDate = rest.dueDate
  // 已熟練的舊卡間隔可能超過一年：下次複習最晚排在上次複習後的最長間隔
  if (memory && reviewed && typeof dueDate === 'string' && interval > MAX_INTERVAL_DAYS) {
    const last = new Date(`${(rest.lastReviewedAt as string).slice(0, 10)}T00:00:00Z`)
    last.setUTCDate(last.getUTCDate() + MAX_INTERVAL_DAYS)
    const capped = last.toISOString().slice(0, 10)
    if (capped < dueDate) dueDate = capped
  }
  return {
    ...rest,
    ...(memory ?? {}),
    intervalDays: Math.min(interval, MAX_INTERVAL_DAYS),
    reps,
    dueDate,
    ...(locked === true ? { archived: true } : {}),
  }
}

/** SM-2 時代的 0–5 評分 → 四級（忘了、困難、記得、簡單） */
const legacyRatingToGrade = (rating: number): number => (rating <= 1 ? 1 : rating <= 3 ? 2 : rating === 4 ? 3 : 4)

/** 每次實際複習的個人紀錄；與內容和目前排程分開。舊紀錄的 rating（0–5）讀進來時換成 grade。 */
export const reviewLogEntrySchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object' || 'grade' in raw || !('rating' in raw)) return raw
    const { rating, ...rest } = raw as Record<string, unknown>
    return typeof rating === 'number' ? { ...rest, grade: legacyRatingToGrade(rating) } : raw
  },
  z.object({
    date: z.iso.date(),
    itemType: z.enum(REVIEW_ITEM_TYPES),
    itemId: id,
    /** 1 忘了、2 困難、3 記得、4 簡單 */
    grade: z.number().int().min(1).max(4),
    firstReview: z.boolean(),
  }),
)
export type ReviewLogEntry = z.infer<typeof reviewLogEntrySchema>

/** 離線同步的協定版本（docs/specs/offline-sync-spec.md）：送出或回應的格式不相容時加一 */
export const SYNC_VERSION = 1

/** 手機一次送出的待同步紀錄；重送時內容與 id 都不變，電腦靠 id 擋掉重複 */
export const syncBatchSchema = z.object({
  id: z.uuid(),
  /** 離線新增的單字，每次新增一份交換格式檔（由 parseExchangeFile 驗證） */
  words: z.array(z.unknown()),
  /** 每個改過的項目：改之前（沒有進度是 null）與改之後 */
  states: z.array(z.object({ before: reviewStateSchema.nullable(), after: reviewStateSchema })),
  log: z.array(reviewLogEntrySchema),
})
export const syncRequestSchema = z.object({
  version: z.number().int(),
  /** 裝置上卡庫內容的指紋；和電腦相同時回應不附內容 */
  contentHash: z.string().optional(),
  batch: syncBatchSchema.optional(),
})
export type SyncBatch = z.infer<typeof syncBatchSchema>

/** 實戰與題組練習模式（不進複習排程）：閱讀測驗、對話練習、翻譯練習 */
export const PRACTICE_MODES = ['reading', 'dialogue', 'translation'] as const
export type PracticeMode = (typeof PRACTICE_MODES)[number]

export const practiceSessionSchema = z.object({
  id,
  mode: z.enum(PRACTICE_MODES),
  lang,
  systemLang: lang.optional(),
  title: z.string().min(1),
  passageId: id.optional(),
  senseIds: z.array(id).default([]),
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

/** 2：移除 Concept，改以詞義為核心。3：題目的 `senseIds` 換成 `links`。4：多了文法點（`grammar`）。匯入接受 2–4，匯出寫 4；版本 1 不再支援。 */
export const EXCHANGE_VERSION = 4
export const OLDEST_EXCHANGE_VERSION = 2
/** 進度檔的格式沒有跟著內容檔改 */
export const PROGRESS_VERSION = 2

/**
 * 舊版檔案把 pronunciation 寫在 lexeme 上；讀入時自動下放到該詞尚未標讀音的 senses，
 * 讓現有 Vault 與舊匯出檔不報錯、無痛相容。
 */
function migrateExchangeLexemePronunciation(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.lexemes)) return raw
  const inherited = new Map<string, string>()
  let changed = false
  const lexemes = obj.lexemes.map((item) => {
    if (!item || typeof item !== 'object') return item
    const rec = item as Record<string, unknown>
    if (!('pronunciation' in rec)) return item
    changed = true
    const { pronunciation, ...rest } = rec
    if (typeof rec.id === 'string' && typeof pronunciation === 'string' && pronunciation.trim()) {
      inherited.set(rec.id, pronunciation.trim())
    }
    return rest
  })
  if (!changed) return raw
  const senses = Array.isArray(obj.senses)
    ? obj.senses.map((item) => {
        if (!item || typeof item !== 'object') return item
        const rec = item as Record<string, unknown>
        if (rec.pronunciation !== undefined || typeof rec.lexemeId !== 'string') return item
        const pron = inherited.get(rec.lexemeId)
        return pron ? { ...rec, pronunciation: pron } : item
      })
    : obj.senses
  return { ...obj, lexemes, senses }
}

function migrateLexemeFilePronunciation(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const obj = raw as Record<string, unknown>
  if (!obj.lexeme || typeof obj.lexeme !== 'object') return raw
  const lex = obj.lexeme as Record<string, unknown>
  if (!('pronunciation' in lex)) return raw
  const { pronunciation, ...restLex } = lex
  const pron = typeof pronunciation === 'string' && pronunciation.trim() ? pronunciation.trim() : undefined
  const senses = Array.isArray(obj.senses) && pron
    ? obj.senses.map((item) => {
        if (!item || typeof item !== 'object') return item
        const rec = item as Record<string, unknown>
        return rec.pronunciation === undefined ? { ...rec, pronunciation: pron } : item
      })
    : obj.senses
  return { ...obj, lexeme: restLex, senses }
}

/**
 * 舊版把使用者的標籤寫在 lexeme 上；讀入時下放到該詞的每個詞義（2026-12-19 改成標在詞義上）。
 * 系統標籤（manual、ai-made、語言名稱）留在詞上。
 */
function pushDownTags(lexeme: Record<string, unknown>, senses: unknown[]): { lexeme: Record<string, unknown>; senses: unknown[] } | undefined {
  const tags = Array.isArray(lexeme.tags) ? (lexeme.tags as unknown[]).filter((t): t is string => typeof t === 'string') : []
  const moving = tags.filter(isUserTag)
  if (!moving.length) return undefined
  return {
    lexeme: { ...lexeme, tags: tags.filter((t) => !isUserTag(t)) },
    senses: senses.map((item) => {
      if (!item || typeof item !== 'object') return item
      const rec = item as Record<string, unknown>
      if (rec.lexemeId !== lexeme.id) return item
      const own = Array.isArray(rec.tags) ? (rec.tags as string[]) : []
      return { ...rec, tags: [...new Set([...own, ...moving])] }
    }),
  }
}

function migrateExchangeLexemeTags(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.lexemes) || !Array.isArray(obj.senses)) return raw
  let senses = obj.senses as unknown[]
  let changed = false
  const lexemes = obj.lexemes.map((item) => {
    if (!item || typeof item !== 'object') return item
    const moved = pushDownTags(item as Record<string, unknown>, senses)
    if (!moved) return item
    changed = true
    senses = moved.senses
    return moved.lexeme
  })
  return changed ? { ...obj, lexemes, senses } : raw
}

function migrateLexemeFileTags(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const obj = raw as Record<string, unknown>
  if (!obj.lexeme || typeof obj.lexeme !== 'object' || !Array.isArray(obj.senses)) return raw
  const moved = pushDownTags(obj.lexeme as Record<string, unknown>, obj.senses)
  return moved ? { ...obj, lexeme: moved.lexeme, senses: moved.senses } : raw
}

export const exchangeFileSchema = z.preprocess(
  (raw) => migrateExchangeLexemeTags(migrateExchangeLexemePronunciation(raw)),
  z.object({
    format: z.literal('noema'),
    version: z.literal([OLDEST_EXCHANGE_VERSION, 3, EXCHANGE_VERSION]).transform(() => EXCHANGE_VERSION),
    exportedAt: timestamp.optional(),
    lexemes: z.array(lexemeSchema).default([]),
    senses: z.array(senseSchema).default([]),
    relations: z.array(senseRelationSchema).default([]),
    symbols: z.array(symbolSchema).default([]),
    grammar: z.array(grammarPointSchema).default([]),
    stories: z.array(storySchema).default([]),
    passages: z.array(passageSchema).default([]),
    questions: z.array(questionSchema).default([]),
  }),
)

export const progressFileSchema = z.object({
  format: z.literal('noema-progress'),
  version: z.literal(PROGRESS_VERSION),
  exportedAt: timestamp.optional(),
  reviewStates: z.array(reviewStateSchema).default([]),
  practiceSessions: z.array(practiceSessionSchema).default([]),
})

export type SenseRelation = z.infer<typeof senseRelationSchema>
export type Lexeme = z.infer<typeof lexemeSchema>
export type Sense = z.infer<typeof senseSchema>
export type LangSymbol = z.infer<typeof symbolSchema>
export type GrammarPoint = z.infer<typeof grammarPointSchema>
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

/**
 * 內建擴充包的名單（content/packs/<id>.json）：只列字庫（content/library/）裡意思的 id，一張卡可以在很多包裡。
 * 自訂的擴充包不用這個格式，是一般的交換檔。設計見 docs/design/content-pack-library-design.md。
 */
export const packListSchema = z.strictObject({
  format: z.literal('noema-pack'),
  version: z.literal(1),
  id,
  /** 顯示名稱，以介面語言為鍵；沒有的語言用 en */
  label: z.record(lang, z.string().min(1)),
  lang,
  /** 加入時卡片帶上的標籤 */
  tag: z.string().min(1),
  senses: z.array(id),
})
export type PackList = z.infer<typeof packListSchema>

export const ENTITY_KINDS = ['lexemes', 'senses', 'relations', 'symbols', 'grammar', 'stories', 'passages', 'questions'] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

export function emptyContent(): ContentData {
  return { lexemes: [], senses: [], relations: [], symbols: [], grammar: [], stories: [], passages: [], questions: [] }
}

/**
 * Vault 裡每種檔案的內容（一個實體一個檔；字母與音標一個語言一個檔）。伺服器讀寫與「待修正」區的即時驗證共用。
 * 檔案配置見 docs/specs/vault-spec.md。
 */
/**
 * 連到佔位卡（只有拼法、還沒有內容的鎖定卡）的關係，存在連到它的詞檔裡；讀 Vault 時還原成卡。
 * 只出現在 Vault 詞檔，不出現在交換格式。規則見 shared/placeholders.ts、docs/specs/vault-spec.md。
 */
export const placeholderLinkSchema = z.object({
  /** 這個詞自己的意思 */
  sense: id,
  type: z.enum(RELATION_TYPES),
  lang,
  form: z.string().trim().min(1),
})
export type PlaceholderLink = z.infer<typeof placeholderLinkSchema>

export const lexemeFileSchema = z.preprocess(
  (raw) => migrateLexemeFileTags(migrateLexemeFilePronunciation(raw)),
  z.object({
    lexeme: lexemeSchema,
    senses: z.array(senseSchema).default([]),
    relations: z.array(senseRelationSchema).default([]),
    links: z.array(placeholderLinkSchema).default([]),
  }),
)

/**
 * Vault 檔案結構的版本（vault.json）：和交換格式的版本分開。
 * 3：佔位卡存成詞檔裡的 `links`（2026-12-17）。舊版程式不認得 `links`，存檔時會弄丟，所以要拒絕開啟新版 Vault。
 * 4：關係多了 `family`（同詞族，2026-12-19）。資料不用轉換；舊版程式讀不懂這種關係，所以同樣拒絕開啟。
 */
export const VAULT_VERSION = 4
export const symbolsFileSchema = z.object({ symbols: z.array(symbolSchema) })
export const storyFileSchema = z.object({ story: storySchema })
export const passageFileSchema = z.object({ passage: passageSchema })
export const questionFileSchema = z.object({ question: questionSchema })

export const VAULT_FILE_KINDS = ['lexeme', 'symbols', 'story', 'passage', 'question', 'review'] as const
export type VaultFileKind = (typeof VAULT_FILE_KINDS)[number]

/**
 * 「待修正」區的一筆：讀不進來的檔案（JSON 語法、schema、檔名與 ID 不一致、Git 衝突標記…）。
 * 這個檔不進內容，寫入時也絕不覆蓋或刪除它；`text` 是檔案原文（資料夾層級的問題沒有）。
 * 設計見 docs/design/vault-quarantine-design.md。
 */
export const quarantinedFileSchema = z.object({
  /** 相對 Vault 根目錄的路徑，例：lexemes/id/lex.id.rusa.json；資料夾以 / 結尾 */
  path: z.string(),
  kind: z.enum([...VAULT_FILE_KINDS, 'folder']),
  text: z.string().optional(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
})
export type QuarantinedFile = z.infer<typeof quarantinedFileSchema>

/**
 * agent 檢查卡片的回報：Vault 的 review/<lexemeId>.json，一個詞一個檔（和詞檔同名）。
 * agent 不改內容檔，只寫回報；使用者在「待修正」區逐筆套用或忽略，處理完的回報刪除。不進內容匯出檔。
 * 流程見 docs/workflows/agent-card-review-workflow.md，設計見 docs/design/vault-quarantine-design.md〈agent 檢查卡片〉。
 */
export const REVIEW_FINDING_FIELDS = [
  'definition',
  'definitionTranslation',
  'note',
  'example',
  'exampleTranslation',
  'relation',
  'other',
] as const
export const REVIEW_CONFIDENCE = ['low', 'medium', 'high'] as const

export const reviewFindingSchema = z
  .object({
    /** 哪個意思；整個詞的問題（例：拼字）可以省略 */
    senseId: id.optional(),
    field: z.enum(REVIEW_FINDING_FIELDS),
    /** definitionTranslation、exampleTranslation 的語言（必填）；note 的語言（選填，省略是原文的 note） */
    lang: lang.optional(),
    /** example、exampleTranslation 是第幾個例句（從 0 開始） */
    index: z.number().int().min(0).optional(),
    /** 原本的內容（給人看，套用時不比對） */
    current: z.string().optional(),
    /** 建議改成的內容；空字串代表刪掉這個欄位。relation 用 relation 欄位 */
    suggestion: z.string().optional(),
    relation: z
      .object({
        action: z.enum(['remove', 'retype', 'add']),
        to: id,
        type: z.enum(RELATION_TYPES),
        /** retype 時的新類型 */
        newType: z.enum(RELATION_TYPES).optional(),
      })
      .optional(),
    reason: z.string().min(1),
    confidence: z.enum(REVIEW_CONFIDENCE).default('medium'),
  })
  .superRefine((f, ctx) => {
    const need = (ok: boolean, message: string) => ok || ctx.addIssue({ code: 'custom', message })
    if (f.field !== 'other') need(f.senseId !== undefined, `${f.field} 要指定 senseId`)
    if (f.field === 'relation') need(f.relation !== undefined, 'relation 要有 relation 欄位')
    if (f.field === 'relation' && f.relation?.action === 'retype') need(f.relation.newType !== undefined, 'retype 要有 newType')
    if (f.field === 'definitionTranslation' || f.field === 'exampleTranslation') need(f.lang !== undefined, `${f.field} 要指定 lang`)
    if (f.field === 'example' || f.field === 'exampleTranslation') need(f.index !== undefined, `${f.field} 要指定 index`)
  })

export const reviewReportSchema = z.object({
  lexemeId: id,
  /** 檢查時間 */
  checkedAt: timestamp,
  /** 誰檢查的（例：claude-code） */
  by: z.string().min(1).optional(),
  findings: z.array(reviewFindingSchema).min(1),
})
export type ReviewFinding = z.infer<typeof reviewFindingSchema>
export type ReviewReport = z.infer<typeof reviewReportSchema>

/** 個人學習筆記（存於 Vault SQLite，不進內容匯出檔）。 */
export const noteSchema = z.object({
  id,
  title: z.string().trim().min(1).max(200),
  content: z.string().default(''),
  pinned: z.boolean().default(false),
  createdAt: timestamp,
  updatedAt: timestamp,
})
export const noteCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().default(''),
  pinned: z.boolean().default(false),
})
export const noteUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().optional(),
    pinned: z.boolean().optional(),
  })
  .refine((v) => v.title !== undefined || v.content !== undefined || v.pinned !== undefined, '至少要更新一個欄位')
export type Note = z.infer<typeof noteSchema>
export type NoteCreate = z.infer<typeof noteCreateSchema>
export type NoteUpdate = z.infer<typeof noteUpdateSchema>

/** 關係都是對稱的：把兩端排序，讓 a↔b 與 b↔a 是同一筆。存檔時也用這個方向。 */
export function normalizeRelation<T extends SenseRelation>(r: T): T {
  return r.from <= r.to ? r : { ...r, from: r.to, to: r.from }
}

/**
 * 每種實體在合併時用的鍵。關係沒有自己的 ID，以排序後的「from:type:to」識別。
 */
export function entityKey(kind: EntityKind, item: object): string {
  if (kind === 'relations') {
    const r = normalizeRelation(item as SenseRelation)
    return `${r.from}:${r.type}:${r.to}`
  }
  return (item as { id: string }).id
}
