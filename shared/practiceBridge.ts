/**
 * 實戰練習（對話／翻譯／閱讀理解）的 AI 審核 Prompt 產生器。
 * Mode A（Prompt Bridge）與 Mode B/C（LLM API）共用這一份 Prompt。
 */
import { languageName } from './languages.ts'
import type { PracticeMode } from './model.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'

export interface PracticeReviewPromptParams {
  mode: PracticeMode
  learnLang: string
  systemLang: string
  title: string
  prompt?: string
  input: string
}

/** Prompt 的文字：跟著介面語言（shared/i18n.ts） */
const P = defineMessages({
  'zh-Hant': {
    dialogue: [
      '這是一次「情境對話練習」。請依序檢查並回覆：',
      '1. 自然度與語氣評價（是否符合情境與禮貌層級）。',
      '2. 文法或用詞修正（若有不自然或錯誤之處，給出修改後的自然句子與簡短原因）。',
      '3. 推薦可繼續練習的下一句自然接話或延伸表達（2–3 句）。',
      '4. 值得收錄進字卡的核心生詞／片語（最多 5 個）。',
    ],
    translation: [
      '這是一次「翻譯／造句練習」。請依序檢查並回覆：',
      '1. 語意精準度檢查（是否遺漏、誤譯或時態／詞性不準）。',
      '2. 更道地的表達版本（提供 1–2 個母語者常用說法並說明差異）。',
      '3. 主要文法或搭配詞亮點／盲點分析。',
      '4. 值得收錄進字卡的關鍵詞彙或句型（最多 5 個）。',
    ],
    reading: [
      '這是一次「閱讀理解補充審核」。請依序檢查並回覆：',
      '1. 理解準確度（是否抓住核心重點與細節，指出誤解或漏掉的脈絡）。',
      '2. 用關鍵概念補充一段簡潔總結。',
      '3. 值得收錄進字卡的生詞或重要表達（最多 5 個）。',
    ],
    intro: (learn: string) => `你是一位耐心的語言家教，正在審核學習者的 ${learn} 練習。`,
    mono: (learn: string) => `請全程使用 ${learn}（單語模式）進行說明與批改。`,
    bi: (learn: string, system: string) => `請用 ${system} 解說與給予回饋；範例句與修改後句子請用 ${learn}。`,
    topic: (title: string) => `練習主題：${title}`,
    source: '【題目／原文／情境】',
    answer: '【學習者的作答／對話內容】',
  },
  en: {
    dialogue: [
      'This is a role-play conversation exercise. Check and reply in this order:',
      '1. Naturalness and tone (does it fit the situation and level of politeness?).',
      '2. Grammar or word-choice fixes (for anything unnatural or wrong, give a natural corrected sentence and a short reason).',
      '3. Suggest 2–3 natural next lines or extensions to keep practicing.',
      '4. Core words or phrases worth adding as flashcards (up to 5).',
    ],
    translation: [
      'This is a translation / sentence-writing exercise. Check and reply in this order:',
      '1. Accuracy of meaning (omissions, mistranslations, wrong tense or part of speech).',
      '2. More idiomatic versions (1–2 ways native speakers would say it, and how they differ).',
      '3. Main strengths and blind spots in grammar or collocations.',
      '4. Key words or patterns worth adding as flashcards (up to 5).',
    ],
    reading: [
      'This is a reading-comprehension review. Check and reply in this order:',
      '1. Accuracy of understanding (main points and details; point out misreadings or missed context).',
      '2. A concise summary built on the key ideas.',
      '3. New words or important expressions worth adding as flashcards (up to 5).',
    ],
    intro: (learn: string) => `You are a patient language tutor reviewing a learner's ${learn} practice.`,
    mono: (learn: string) => `Use ${learn} throughout (monolingual mode) for explanations and corrections.`,
    bi: (learn: string, system: string) => `Explain and give feedback in ${system}; write example and corrected sentences in ${learn}.`,
    topic: (title: string) => `Topic: ${title}`,
    source: '[Task / source text / situation]',
    answer: "[Learner's answer / conversation]",
  },
})

export function buildPracticeReviewPrompt(params: PracticeReviewPromptParams, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(P, uiLang)
  const learnName = `${languageName(params.learnLang)} (${params.learnLang})`
  const systemName = `${languageName(params.systemLang)} (${params.systemLang})`
  const sameLang = params.learnLang === params.systemLang
  const modeTask = params.mode === 'dialogue' ? t.dialogue : params.mode === 'translation' ? t.translation : t.reading

  const lines = [t.intro(learnName), sameLang ? t.mono(learnName) : t.bi(learnName, systemName), '', t.topic(params.title.trim())]
  if (params.prompt?.trim()) lines.push('', t.source, params.prompt.trim())
  lines.push('', t.answer, params.input.trim(), '', ...modeTask)
  return lines.join('\n')
}

/** 想練的詞：卡庫裡的帶 senseId 與一句釋義；使用者自己輸入的只有詞 */
export interface PracticeTarget {
  form: string
  gloss?: string
  senseId?: string
}

export interface DialoguePromptParams {
  learnLang: string
  systemLang: string
  topic?: string
  scenario?: string
  targets: PracticeTarget[]
}

export interface TranslationPromptParams {
  /** 原文的語言 */
  from: string
  /** 翻成的語言 */
  to: string
  systemLang: string
  topic?: string
  /** 使用者給的原文；沒有就由 LLM 出題 */
  source?: string
  targets: PracticeTarget[]
}

const FEEDBACK_EXAMPLE = JSON.stringify(
  {
    summary: '…',
    level: { cefr: 'B1', why: '…' },
    corrections: [{ original: '…', better: '…', why: '…' }],
    words: [{ form: '…', lang: 'en', senseId: 'sense.…', skill: 'speaking', verdict: 'shaky', note: '…', better: '…' }],
  },
  null,
  2,
)

/** 對話與翻譯 Prompt 的文字：跟著介面語言 */
const S = defineMessages({
  'zh-Hant': {
    dialogueIntro: (learn: string) => `你是我的 ${learn} 對話夥伴兼家教。我們用 ${learn} 進行多輪對話練習。`,
    translationIntro: (from: string, to: string) => `你是我的翻譯練習家教。這次練習把 ${from} 翻成 ${to}。`,
    setup: '## 設定',
    topic: (t: string) => `- 主題：${t}`,
    freeTopic: '- 主題：自由對話。由你開一個自然的話題，途中可以自然地換話題。',
    scenario: (s: string) => `- 情境：${s}`,
    targets: '- 我想練的詞（讓我有機會自然用到；必要時你先用、再引導我用，不要一次塞太多）：',
    targetsTranslation: '- 我想練的詞（出題時讓我需要用到這些詞）：',
    noTargets: '- 我想練的詞：沒有指定，照對話自然進行。',
    source: '- 原文（依序一次給我一句）：',
    generate: (from: string, topic: string) => `- 題目：由你出題，主題「${topic}」。一次給我一句長度適中的 ${from} 句子。`,
    anyTopic: '不限',
    rules: '## 規則',
    dialogueRules: (explain: string) => [
      '1. 一次只說一輪（1–3 句），然後停下來等我回覆；不要替我說話，也不要一次演完整段對話。',
      '2. 配合我的程度，說法自然。我用錯時先照常回應，再在你這輪最後用括號簡短提示一次。',
      `3. 說明、提示與回饋用${explain}。`,
    ],
    translationRules: (explain: string) => [
      '1. 一次給一句，等我翻譯。我翻完後：指出意思或用詞的問題、給一個更自然的版本與簡短原因，再給下一句。',
      `2. 說明與回饋用${explain}。`,
    ],
    end: '我說「結束」（或 end）時，停止練習，只輸出下面格式的 JSON（放在 ```json 區塊裡），不要其他文字：',
    fields: (learnSkill: string) => [
      '欄位：',
      '- words：這次值得記錄的詞。上面「我想練的詞」每個都要列（沒用到就依我的表現判斷，完全沒機會用就不列）；其他我用得好、用錯或不懂的詞也列。',
      '  - form：詞的原形（照該語言的寫法）；lang：語言代碼；senseId：是上面列出的詞就照抄，否則不寫。',
      `  - skill：${learnSkill}`,
      '  - verdict：mastered（正確自然）、shaky（意思對但不自然或很猶豫）、misused（用錯）、unknown（我不懂或不會用）。',
      '  - note：一句說明；better：更好的說法（選填）。',
      '- corrections：我寫的句子裡最重要的修正（最多 5 個）：original、better、why。',
      '- summary：整體評語 2–3 句。',
      '- level：依這次的表現粗估我在這個語言的 CEFR 程度：cefr 填 A1、A2、B1、B2、C1、C2（介於兩級之間可加 + 或 -）；why 一句理由（看用詞、文法、流暢度；樣本少就說明只是粗估）。',
    ],
    dialogueSkill: 'speaking＝我自己說出來的（或該說卻說不出來的）；reading＝你說、我需要看懂的。',
    translationSkill: (from: string, to: string) => `我是看 ${from} 寫 ${to}：${to} 的詞是 speaking（我要寫出來），${from} 的詞是 reading（我要看懂）。`,
    explain: (lang: string) => ` ${lang} `,
    start: '準備好了就直接開始第一輪。',
    startTranslation: '準備好了就直接給我第一句。',
  },
  en: {
    dialogueIntro: (learn: string) => `You are my ${learn} conversation partner and tutor. We'll practise a multi-turn conversation in ${learn}.`,
    translationIntro: (from: string, to: string) => `You are my translation tutor. This session I translate from ${from} into ${to}.`,
    setup: '## Setup',
    topic: (t: string) => `- Topic: ${t}`,
    freeTopic: '- Topic: free conversation. Open with a natural topic; it can drift naturally.',
    scenario: (s: string) => `- Situation: ${s}`,
    targets: "- Words I want to practise (give me natural chances to use them; use one first and nudge me if needed, don't cram them in):",
    targetsTranslation: '- Words I want to practise (write sentences that need them):',
    noTargets: '- Words I want to practise: none in particular; let the conversation flow.',
    source: '- Source text (give it to me one sentence at a time):',
    generate: (from: string, topic: string) => `- Sentences: you write them, topic "${topic}". Give me one ${from} sentence of moderate length at a time.`,
    anyTopic: 'anything',
    rules: '## Rules',
    dialogueRules: (explain: string) => [
      "1. Say one turn at a time (1–3 sentences), then stop and wait for my reply. Don't speak for me or play out the whole conversation.",
      '2. Match my level and sound natural. When I make a mistake, reply normally first, then add one short hint in brackets at the end of your turn.',
      `3. Write explanations, hints and feedback in${explain}.`,
    ],
    translationRules: (explain: string) => [
      '1. Give one sentence, then wait for my translation. After it: point out problems with meaning or wording, give a more natural version with a short reason, then the next sentence.',
      `2. Write explanations and feedback in${explain}.`,
    ],
    end: 'When I say "end", stop and output only JSON in this format (inside a ```json block), with no other text:',
    fields: (learnSkill: string) => [
      'Fields:',
      "- words: words worth recording. List every word from \"Words I want to practise\" (judge how I did; leave one out only if it never came up), plus other words I used well, misused or didn't know.",
      '  - form: the base form (in that language’s spelling); lang: language code; senseId: copy it for a listed word, otherwise leave it out.',
      `  - skill: ${learnSkill}`,
      "  - verdict: mastered (correct and natural), shaky (meaning right but unnatural or hesitant), misused (used wrongly), unknown (I didn't understand it or couldn't use it).",
      '  - note: one sentence; better: a better way to say it (optional).',
      '- corrections: the most important fixes to my sentences (up to 5): original, better, why.',
      '- summary: 2–3 sentences of overall feedback.',
      '- level: a rough estimate of my CEFR level in this language from this session: cefr is A1, A2, B1, B2, C1 or C2 (add + or - when between levels); why is one sentence (vocabulary, grammar, fluency; say it is rough if there was little to go on).',
    ],
    dialogueSkill: "speaking = what I said myself (or should have said but couldn't); reading = what you said and I had to understand.",
    translationSkill: (from: string, to: string) => `I read ${from} and write ${to}: ${to} words are speaking (I have to produce them), ${from} words are reading (I have to understand them).`,
    explain: (lang: string) => ` ${lang}`,
    start: 'Start the first turn when ready.',
    startTranslation: 'Give me the first sentence when ready.',
  },
})

const targetLine = (t: PracticeTarget) => `  - ${t.form}${t.gloss ? `（${t.gloss}）` : ''}${t.senseId ? ` [${t.senseId}]` : ''}`
const nameOf = (code: string) => `${languageName(code)} (${code})`

/** 對話練習（多輪）：一開始就把主題、情境、想練的詞與結束時的回饋格式講清楚 */
export function buildDialoguePrompt(p: DialoguePromptParams, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(S, uiLang)
  const learn = nameOf(p.learnLang)
  const explain = t.explain(nameOf(p.systemLang))
  return [
    t.dialogueIntro(learn),
    '',
    t.setup,
    p.topic?.trim() ? t.topic(p.topic.trim()) : t.freeTopic,
    ...(p.scenario?.trim() ? [t.scenario(p.scenario.trim())] : []),
    ...(p.targets.length ? [t.targets, ...p.targets.map(targetLine)] : [t.noTargets]),
    '',
    t.rules,
    ...t.dialogueRules(explain),
    '',
    t.end,
    '```json',
    FEEDBACK_EXAMPLE,
    '```',
    ...t.fields(t.dialogueSkill),
    '',
    t.start,
  ].join('\n')
}

/** 翻譯練習：語言方向由使用者選，原文可以自己給或由 LLM 出題 */
export function buildTranslationPrompt(p: TranslationPromptParams, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(S, uiLang)
  const from = nameOf(p.from)
  const to = nameOf(p.to)
  const explain = t.explain(nameOf(p.systemLang))
  return [
    t.translationIntro(from, to),
    '',
    t.setup,
    ...(p.source?.trim() ? [t.source, p.source.trim()] : [t.generate(from, p.topic?.trim() || t.anyTopic)]),
    ...(p.targets.length ? [t.targetsTranslation, ...p.targets.map(targetLine)] : []),
    '',
    t.rules,
    ...t.translationRules(explain),
    '',
    t.end,
    '```json',
    FEEDBACK_EXAMPLE,
    '```',
    ...t.fields(t.translationSkill(from, to)),
    '',
    t.startTranslation,
  ].join('\n')
}
