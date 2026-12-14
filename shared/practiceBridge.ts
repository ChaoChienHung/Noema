/**
 * 實戰練習（對話／翻譯／閱讀理解）的 AI 審核 Prompt 產生器。
 * Mode A（Prompt Bridge）與 Mode B/C（LLM API）共用這一份 Prompt。
 */
import { languageName } from './languages.ts'
import type { PracticeMode } from './model.ts'

export interface PracticeReviewPromptParams {
  mode: PracticeMode
  learnLang: string
  systemLang: string
  title: string
  prompt?: string
  input: string
}

export function buildPracticeReviewPrompt(params: PracticeReviewPromptParams): string {
  const learnName = `${languageName(params.learnLang)} (${params.learnLang})`
  const systemName = `${languageName(params.systemLang)} (${params.systemLang})`
  const sameLang = params.learnLang === params.systemLang

  const modeTask =
    params.mode === 'dialogue'
      ? [
          '這是一次「情境對話練習」。請依序檢查並回覆：',
          '1. 自然度與語氣評價（是否符合情境與禮貌層級）。',
          '2. 文法或用詞修正（若有不自然或錯誤之處，給出修改後的自然句子與簡短原因）。',
          '3. 推薦可繼續練習的下一句自然接話或延伸表達（2–3 句）。',
          '4. 值得收錄進字卡的核心生詞／片語（最多 5 個）。',
        ]
      : params.mode === 'translation'
        ? [
            '這是一次「翻譯／造句練習」。請依序檢查並回覆：',
            '1. 語意精準度檢查（是否遺漏、誤譯或時態／詞性不準）。',
            '2. 更道地的表達版本（提供 1–2 個母語者常用說法並說明差異）。',
            '3. 主要文法或搭配詞亮點／盲點分析。',
            '4. 值得收錄進字卡的關鍵詞彙或句型（最多 5 個）。',
          ]
        : [
            '這是一次「閱讀理解補充審核」。請依序檢查並回覆：',
            '1. 理解準確度（是否抓住核心重點與細節，指出誤解或漏掉的脈絡）。',
            '2. 用關鍵概念補充一段簡潔總結。',
            '3. 值得收錄進字卡的生詞或重要表達（最多 5 個）。',
          ]

  const lines = [
    `你是一位耐心的語言家教，正在審核學習者的 ${learnName} 練習。`,
    sameLang
      ? `請全程使用 ${learnName}（單語模式）進行說明與批改。`
      : `請用 ${systemName} 解說與給予回饋；範例句與修改後句子請用 ${learnName}。`,
    '',
    `練習主題：${params.title.trim()}`,
  ]

  if (params.prompt?.trim()) {
    lines.push('', '【題目／原文／情境】', params.prompt.trim())
  }

  lines.push('', '【學習者的作答／對話內容】', params.input.trim(), '', ...modeTask)
  return lines.join('\n')
}
