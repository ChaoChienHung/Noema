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
