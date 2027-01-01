/**
 * 練習題：把字母與題目轉成可以作答的形式，並檢查答案。純函式，每集的練習與複習共用。
 *
 *   字母  → 看例詞選音標（例詞的讀音挖空）／看字母選讀音／看例詞選字母
 *   題目  → 選擇題、填空題、句子改寫
 *   概念  → 不在這裡，仍用字卡
 */
import { questionTextIn } from './questionText.ts'
import { definitionIn, type ContentGraph } from './graph.ts'
import type { LangSymbol, Question } from './model.ts'
import { BLANK_PATTERN, HIGHLIGHT_PATTERN } from './model.ts'
import { defineMessages, messagesFor, uiLangOf } from './i18n.ts'
import { senseIdsOf } from './questionLinks.ts'

export type Segment = string | { blank: number }

export type Exercise =
  | {
      kind: 'choice'
      itemType: 'symbol' | 'question'
      itemId: string
      lang: string
      instruction: string
      /** 題目的提示，按「提示」才顯示 */
      hint?: string
      /** 題幹；字母題可能是例詞 */
      prompt: string
      /** 題幹下方的提示，例：挖空的讀音 */
      cue?: string
      /** 可以播放的文字（例詞） */
      audio?: string
      options: string[]
      answer: string
      /** 選項是學習語言的文字（字母），用來設定 lang 屬性 */
      optionsInLang: boolean
      explanation?: string
    }
  | {
      kind: 'multi'
      itemType: 'question'
      itemId: string
      lang: string
      instruction: string
      /** 題目的提示，按「提示」才顯示 */
      hint?: string
      prompt: string
      options: string[]
      /** 所有正確選項；全部選中且沒有多選才算對 */
      answers: string[]
      optionsInLang: boolean
      explanation?: string
    }
  | {
      kind: 'blank'
      itemType: 'question'
      itemId: string
      lang: string
      instruction: string
      /** 題目的提示，按「提示」才顯示 */
      hint?: string
      cue?: string
      segments: Segment[]
      /** 每個空格可接受的寫法，第一個是標準答案 */
      blanks: string[][]
      explanation?: string
    }
  | {
      kind: 'write'
      itemType: 'question'
      itemId: string
      lang: string
      instruction: string
      /** 題目的提示，按「提示」才顯示 */
      hint?: string
      prompt: string
      accepted: string[]
      /** 句子重組：要排的詞塊（已洗牌）；有它就點詞塊作答，不打字 */
      chunks?: string[]
      explanation?: string
    }

/** 依字串決定的洗牌：同一題每次顯示的順序一樣，不會因為重新渲染而跳動。 */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  const next = () => {
    h ^= h << 13
    h ^= h >>> 17
    h ^= h << 5
    return (h >>> 0) / 4294967296
  }
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** 比對答案時忽略大小寫、多餘空白、彎引號與句尾標點。 */
export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!?。！？,，]+$/u, '')
    .toLowerCase()
}

export function isAccepted(response: string, accepted: readonly string[]): boolean {
  const r = normalizeAnswer(response)
  return r !== '' && accepted.some((a) => normalizeAnswer(a) === r)
}

export function splitAlternatives(text: string): string[] {
  return text
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 短詞或單字母放大；含空格標記及較長的中日韓句子用一般句子字級。 */
export function isSentencePrompt(prompt: string): boolean {
  const text = prompt.trim()
  return /\s|[_＿]{2,}/u.test(text) || text.length > 12 || (text.match(/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0) >= 5
}

/** 拉丁字母詞與片語保留分隔符與各詞首尾，至少隱藏一個字母。 */
export function blankSpellingHint(accepted: readonly string[]): string | undefined {
  if (!accepted.length) return undefined
  const hints = accepted.map((answer) => {
    if (!/^[a-z]+(?:[ -][a-z]+)*$/i.test(answer)) return undefined
    const parts = answer.split(/([ -])/)
    if (!parts.some((part) => /^[a-z]{3,}$/i.test(part))) return undefined
    return parts.map((word) => {
      if (!/^[a-z]{3,}$/i.test(word)) return word
      const suffixLength = /ing$/i.test(word) ? 4 : /ed$/i.test(word) ? 3 : 1
      const visibleSuffix = Math.min(suffixLength, word.length - 2)
      return `${word[0]}__${word.slice(-visibleSuffix)}`
    }).join('')
  })
  if (hints.some((hint) => !hint)) return undefined
  return [...new Set(hints)].join(' / ')
}

/** 把「She {{is}} a {{teacher|tutor}}.」拆成文字與空格。 */
export function parseBlanks(prompt: string): { segments: Segment[]; blanks: string[][] } {
  const segments: Segment[] = []
  const blanks: string[][] = []
  let last = 0
  for (const m of prompt.matchAll(BLANK_PATTERN)) {
    if (m.index > last) segments.push(prompt.slice(last, m.index))
    segments.push({ blank: blanks.length })
    blanks.push(splitAlternatives(m[1]))
    last = m.index + m[0].length
  }
  if (last < prompt.length) segments.push(prompt.slice(last))
  return { segments, blanks }
}

/** 把填空題的空格填回標準答案，用來顯示完整句子。 */
export function fillBlanks(segments: Segment[], blanks: string[][]): string {
  return segments.map((s) => (typeof s === 'string' ? s : blanks[s.blank][0])).join('')
}

/** 正確答案寫成一行（對答案、交卷後的回饋共用） */
export function solutionText(exercise: Exercise): string {
  if (exercise.kind === 'choice') return exercise.answer
  if (exercise.kind === 'multi') return exercise.answers.join('、')
  if (exercise.kind === 'blank') return fillBlanks(exercise.segments, exercise.blanks)
  return exercise.accepted[0] ?? ''
}

/** 題目的說明文字（作答說明、提示、解析）都有目前系統語言的版本才考（規則在 shared/questionText.ts） */
export { questionSupportsSystemLang } from './questionText.ts'

/** 填空題的提示：題目連到的詞義用系統語言寫的定義，雙語模式另補系統語言的翻譯。 */
function fillInBlankCue(q: Question, context?: { graph: ContentGraph; systemLang: string }): string | undefined {
  if (!context || !senseIdsOf(q).length) return undefined
  const entries = senseIdsOf(q)
    .map((sid) => {
      const word = context.graph.word(sid)
      if (!word) return ''
      const def = definitionIn(word, context.systemLang)
      const trans =
        context.systemLang !== q.lang
          ? context.graph
              .translations(sid, context.systemLang)
              .map((w) => w.lexeme.form)
              .join('、')
          : ''
      return [trans, def].filter(Boolean).join('：')
    })
    .filter(Boolean)
  return entries.length ? maskAnswers(entries.join('；'), cueAnswers(q, context.graph)) : undefined
}

/** 填空題不能在提示裡看到的字：每個空格可接受的寫法，加上連到的詞本身 */
function cueAnswers(q: Question, graph: ContentGraph): string[] {
  const blanks = [...q.prompt.matchAll(BLANK_PATTERN)].flatMap((m) => m[1].split('|'))
  const forms = senseIdsOf(q).map((sid) => graph.word(sid)?.lexeme.form ?? '')
  return [...blanks, ...forms].map((a) => a.trim()).filter((a) => a.length >= 2)
}

/**
 * 把答案從提示裡遮掉（例：定義寫了「如 local cuisine」，答案是 cuisine）。不分大小寫；
 * 拼音文字前面接著字母時不遮（避免遮到別的詞的中間），後面可以接字尾（cuisines → ＿＿s）。
 */
export function maskAnswers(text: string, answers: readonly string[]): string {
  const patterns = [...new Set(answers)]
    .sort((a, b) => b.length - a.length)
    .map((a) => {
      const escaped = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      // 拼音文字才看前一個字：中文、韓文的字本身就是 letter，不能這樣判斷
      return /^\p{Script=Latin}/u.test(a) ? `(?<!\\p{L})${escaped}` : escaped
    })
  if (!patterns.length) return text
  return text.replace(new RegExp(patterns.join('|'), 'giu'), '＿＿')
}

/**
 * 題型的作答說明。選擇、多選、填空一律用這裡的（格式統一）；只有改寫用題目自己的 instruction（說要怎麼改）。
 */
export const DEFAULT_INSTRUCTION = defineMessages({
  'zh-Hant': { mcq: '選出最適合的答案', multi_select: '選出所有正確的答案（可複選）', fill_in_blank: '填入空格', transform: '改寫句子', building: '把詞塊排成正確的句子' },
  en: { mcq: 'Choose the best answer', multi_select: 'Choose all correct answers', fill_in_blank: 'Fill in the blank', transform: 'Rewrite the sentence', building: 'Put the chunks in order' },
  id: { mcq: 'Pilih jawaban terbaik', multi_select: 'Pilih semua jawaban yang benar', fill_in_blank: 'Isi bagian kosong', transform: 'Tulis ulang kalimat', building: 'Susun potongan menjadi kalimat' },
  ko: { mcq: '가장 적절한 답을 고르세요', multi_select: '정답을 모두 고르세요', fill_in_blank: '빈칸을 채우세요', transform: '문장을 바꾸어 쓰세요', building: '단어 조각을 순서대로 배열하세요' },
})

/**
 * 句子重組（sentence building）：不另加題型，是標了這個標籤的改寫題。
 * prompt 是情境（例：對方說的話），answer 是用 / 切好詞塊的句子，可接受的其他排法用 | 分隔，例：`I / went to / the market | ...`。
 */
export const SENTENCE_BUILDING_TAG = 'sentence-building'

/** 詞塊接成句子：中文、日文不加空格，其他語言用空格 */
export function joinChunks(chunks: readonly string[]): string {
  const cjk = chunks.some((c) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c))
  return chunks.map((c) => c.trim()).join(cjk ? '' : ' ')
}

/** 句子重組的詞塊（照標準答案的順序） */
export const buildingChunks = (answer: string): string[] =>
  (splitAlternatives(answer)[0] ?? '')
    .split('/')
    .map((c) => c.trim())
    .filter(Boolean)

/** 字母卡的作答說明 */
const SYMBOL_INSTRUCTION = defineMessages({
  'zh-Hant': { missingSound: '選出缺的音', howToSay: '這個字母怎麼念？', whichSound: '這個詞裡有哪個音？', whichLetter: '這個詞裡有哪個字母？' },
  en: { missingSound: 'Choose the missing sound', howToSay: 'How is this letter pronounced?', whichSound: 'Which sound is in this word?', whichLetter: 'Which letter is in this word?' },
  id: { missingSound: 'Pilih bunyi yang hilang', howToSay: 'Bagaimana huruf ini diucapkan?', whichSound: 'Bunyi mana yang ada dalam kata ini?', whichLetter: 'Huruf mana yang ada dalam kata ini?' },
  ko: { missingSound: '빠진 소리를 고르세요', howToSay: '이 글자는 어떻게 발음하나요?', whichSound: '이 단어에 어떤 소리가 있나요?', whichLetter: '이 단어에 어떤 글자가 있나요?' },
})

/**
 * 題目的提示：有 hint 用 hint。選擇、多選、填空的舊題目把細節寫在 instruction 裡
 * （例：「填入名詞（不可知論者）」「選出最常搭配「skills」的動詞」），有「」或（）的當提示用；
 * 「填入適當的詞」這種一般說明直接省略。改寫的 instruction 是作答說明，不當提示。
 */
export function questionHint(q: Pick<Question, 'type' | 'instruction' | 'hint' | 'systemLang'>, systemLang?: string): string | undefined {
  const hint = questionTextIn(q, 'hint', systemLang)
  if (hint) return hint
  const instruction = questionTextIn(q, 'instruction', systemLang)
  if (q.type === 'transform' || q.type === 'fill_in_blank' || !instruction) return undefined
  return /[「」（）()]/.test(instruction) ? instruction : undefined
}

export function questionExercise(q: Question, context?: { graph: ContentGraph; systemLang: string }): Exercise {
  const systemLang = context?.systemLang
  const instruction =
    q.type === 'transform'
      ? (questionTextIn(q, 'instruction', systemLang) ?? messagesFor(DEFAULT_INSTRUCTION, uiLangOf(systemLang)).transform)
      : messagesFor(DEFAULT_INSTRUCTION, uiLangOf(systemLang))[q.type]
  const base = {
    itemType: 'question' as const,
    itemId: q.id,
    lang: q.lang,
    instruction,
    hint: questionHint(q, systemLang),
    explanation: questionTextIn(q, 'explanation', systemLang),
  }
  if (q.type === 'mcq') {
    return {
      ...base,
      kind: 'choice',
      prompt: q.prompt,
      options: seededShuffle(q.options ?? [], q.id),
      answer: q.answer ?? '',
      optionsInLang: true,
    }
  }
  if (q.type === 'multi_select') {
    return {
      ...base,
      kind: 'multi',
      prompt: q.prompt,
      options: seededShuffle(q.options ?? [], q.id),
      answers: q.answers ?? [],
      optionsInLang: true,
    }
  }
  if (q.type === 'fill_in_blank') {
    const parsed = parseBlanks(q.prompt)
    const answers = context?.graph ? cueAnswers(q, context.graph) : parsed.blanks.flat()
    const requiredClue = questionTextIn(q, 'instruction', systemLang)
    const cues = [requiredClue && maskAnswers(requiredClue, answers), fillInBlankCue(q, context)].filter((value): value is string => Boolean(value))
    const cue = [...new Set(cues)].join('；')
    const hint = base.hint ? maskAnswers(base.hint, answers) : undefined
    return { ...base, hint, kind: 'blank', ...(cue ? { cue } : {}), ...parsed }
  }
  if (q.tags.includes(SENTENCE_BUILDING_TAG)) {
    const chunks = buildingChunks(q.answer ?? '')
    return {
      ...base,
      instruction: messagesFor(DEFAULT_INSTRUCTION, uiLangOf(systemLang)).building,
      kind: 'write',
      prompt: q.prompt,
      chunks: seededShuffle(chunks, q.id),
      accepted: splitAlternatives(q.answer ?? '').map((alt) => joinChunks(alt.split('/'))),
    }
  }
  return { ...base, kind: 'write', prompt: q.prompt, accepted: splitAlternatives(q.answer ?? '') }
}

/** 字母本身去掉括號與斜線，用來在讀音裡找它，例：[æ] → æ */
function core(symbol: string): string {
  return symbol.replace(/^[[/]|[\]/]$/g, '')
}

/** 優先用給人看的拼音（羅馬拼音、漢語拼音），沒有才用 IPA。 */
function primaryReading(s: LangSymbol): string | undefined {
  const entries = Object.entries(s.readings)
  return (entries.find(([k]) => k !== 'ipa') ?? entries[0])?.[1]
}

const OPTION_COUNT = 4

/** 從同語言（優先同組）的其他字母挑干擾選項。 */
function distractors<T>(target: LangSymbol, pool: readonly LangSymbol[], value: (s: LangSymbol) => T | undefined): T[] {
  const answer = value(target)
  const candidates = pool.filter((s) => s.id !== target.id && s.lang === target.lang)
  const sameGroup = seededShuffle(candidates.filter((s) => s.group === target.group), target.id)
  const others = seededShuffle(candidates.filter((s) => s.group !== target.group), target.id)
  const out: T[] = []
  for (const s of [...sameGroup, ...others]) {
    const v = value(s)
    if (v === undefined || v === answer || out.includes(v)) continue
    out.push(v)
    if (out.length === OPTION_COUNT - 1) break
  }
  return out
}

/**
 * 字母題，依資料能做的挑一種：
 *   1. 例詞的讀音裡找得到這個字母 → 讀音挖空，選出缺的音標（英文 KK、注音）
 *   2. 有和字母本身不同的讀音 → 看字母選讀音（韓文字母 → 羅馬拼音）
 *   3. 都沒有 → 看例詞選字母
 * `variant` 讓複習時可以換另一種形式（有多種可用時）。
 */
/** 作答說明跟著介面語言：傳入系統語言（沒給時用中文） */
export function symbolExercise(symbol: LangSymbol, pool: readonly LangSymbol[], variant = 0, systemLang?: string): Exercise | undefined {
  const si = messagesFor(SYMBOL_INSTRUCTION, uiLangOf(systemLang))
  const base = { kind: 'choice' as const, itemType: 'symbol' as const, itemId: symbol.id, lang: symbol.lang, explanation: symbol.note }
  const c = core(symbol.symbol)
  const forms: (() => Exercise | undefined)[] = []

  const example = symbol.examples.find((ex) => ex.reading?.includes(c))
  if (example?.reading) {
    forms.push(() => {
      const wrong = distractors(symbol, pool, (s) => s.symbol)
      if (!wrong.length) return undefined
      return {
        ...base,
        instruction: si.missingSound,
        prompt: example.text,
        cue: example.reading!.replaceAll(c, '＿'),
        audio: example.text,
        options: seededShuffle([symbol.symbol, ...wrong], symbol.id),
        answer: symbol.symbol,
        optionsInLang: true,
      }
    })
  }
  const reading = primaryReading(symbol)
  if (reading && core(reading) !== c) {
    forms.push(() => {
      const wrong = distractors(symbol, pool, primaryReading)
      if (!wrong.length) return undefined
      return {
        ...base,
        instruction: si.howToSay,
        prompt: symbol.symbol,
        audio: symbol.examples[0]?.text,
        options: seededShuffle([reading, ...wrong], symbol.id),
        answer: reading,
        optionsInLang: false,
      }
    })
  }
  const anyExample = symbol.examples[0]
  if (anyExample) {
    forms.push(() => {
      const wrong = distractors(symbol, pool, (s) => (anyExample.text.includes(core(s.symbol)) ? undefined : s.symbol))
      if (!wrong.length) return undefined
      return {
        ...base,
        instruction: /^[[/]/.test(symbol.symbol) ? si.whichSound : si.whichLetter,
        prompt: anyExample.text,
        // 讀音裡就有答案（例：[si] 裡的 i）時不顯示，免得直接看到答案
        cue: anyExample.reading?.includes(c) ? undefined : anyExample.reading,
        audio: anyExample.text,
        options: seededShuffle([symbol.symbol, ...wrong], symbol.id),
        answer: symbol.symbol,
        optionsInLang: true,
      }
    })
  }
  for (let i = 0; i < forms.length; i++) {
    const ex = forms[(variant + i) % forms.length]()
    if (ex) return ex
  }
  return undefined
}

export type Response =
  | { kind: 'choice'; value: string }
  | { kind: 'multi'; values: string[] }
  | { kind: 'blank'; values: string[] }
  | { kind: 'write'; value: string }

/** 每一格各自對不對 */
export const checkBlanks = (blanks: readonly string[][], values: readonly string[]): boolean[] => blanks.map((accepted, i) => isAccepted(values[i] ?? '', accepted))

export function checkExercise(ex: Exercise, response: Response): boolean {
  if (ex.kind === 'choice' && response.kind === 'choice') return response.value === ex.answer
  if (ex.kind === 'multi' && response.kind === 'multi') {
    const picked = new Set(response.values)
    return picked.size === ex.answers.length && ex.answers.every((a) => picked.has(a))
  }
  if (ex.kind === 'blank' && response.kind === 'blank') {
    return checkBlanks(ex.blanks, response.values).every(Boolean)
  }
  if (ex.kind === 'write' && response.kind === 'write') return isAccepted(response.value, ex.accepted)
  return false
}

/**
 * 學習者的作答寫成一行文字（給 AI 解析與類似題看）：選擇題是選的選項，多選用 / 接起來，
 * 填空題把作答填回句子（沒填的格子是 ＿＿），改寫題是寫的句子。
 */
export function responseText(ex: Exercise, response: Response): string {
  if (response.kind === 'choice') return response.value
  if (response.kind === 'multi') return response.values.join(' / ')
  if (response.kind === 'blank' && ex.kind === 'blank') {
    return fillBlanks(ex.segments, ex.blanks.map((_, i) => [response.values[i]?.trim() || '＿＿']))
  }
  return response.kind === 'write' ? response.value : ''
}

/** 作答正確記「記得」，答錯記「忘了」，接到同一套 FSRS 排程。 */
export const CORRECT_GRADE = 3
export const WRONG_GRADE = 1

/** 把對話裡 [[ ]] 標起來的部分拆出來，讓畫面可以強調。 */
export function splitHighlights(text: string): { text: string; mark: boolean }[] {
  const out: { text: string; mark: boolean }[] = []
  let last = 0
  for (const m of text.matchAll(HIGHLIGHT_PATTERN)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), mark: false })
    out.push({ text: m[1], mark: true })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last), mark: false })
  return out
}

/** 去掉強調記號，給語音合成與比對用。 */
export function stripHighlights(text: string): string {
  return text.replace(HIGHLIGHT_PATTERN, '$1')
}
