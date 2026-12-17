/**
 * 使用手冊（docs/guide/user-guide.md）AI 協助的共用 Prompt 組裝。
 * 三軌共用：Mode A（Prompt Bridge 在瀏覽器直接組裝並複製）、Mode B（Cloud API）與 Mode C（Local LLM，透過 /api/help/ask）。
 */
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'

export const USER_GUIDE_REL_PATH = 'docs/guide/user-guide.md'

const P = defineMessages({
  'zh-Hant': {
    intro: '你是 Noema 多語言學習工具的使用手冊助手。請嚴格依據下方〈Noema 使用手冊〉的規則與功能說明回答使用者的問題：',
    rules: [
      '- 使用與使用者問題相同的語言回覆，條理清楚、精簡實用。',
      '- 若手冊中未提及相關規則或功能，請直接說明手冊未記載，不要自行臆測。',
    ],
    docStart: '=== Noema 使用手冊（SSOT） ===',
    docEnd: '=== 使用手冊結束 ===',
    questionHead: '使用者問題：',
  },
  en: {
    intro: 'You are the official user-guide assistant for Noema, a sense-centric language learning app. Answer the user’s question strictly based on the Noema User Guide below:',
    rules: [
      '- Reply in the same language as the user’s question, clearly and concisely.',
      '- If a rule or feature is not covered in the guide, state that directly instead of guessing.',
    ],
    docStart: '=== Noema User Guide (SSOT) ===',
    docEnd: '=== End of User Guide ===',
    questionHead: 'User question:',
  },
})

export function buildHelpPrompt(docContent: string, question: string, uiLang: UiLang = 'zh-Hant'): string {
  const q = question.trim()
  const t = messagesFor(P, uiLang)
  return [t.intro, ...t.rules, '', t.docStart, docContent.trim(), t.docEnd, '', t.questionHead, q].join('\n')
}
