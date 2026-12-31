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
    questionHead: '使用者問題：', noQuestion: '（還沒有問題。先只用一句話問我想了解什麼，等我回答後再依手冊說明。）',
  },
  en: {
    intro: 'You are the official user-guide assistant for Noema, a sense-centric language learning app. Answer the user’s question strictly based on the Noema User Guide below:',
    rules: [
      '- Reply in the same language as the user’s question, clearly and concisely.',
      '- If a rule or feature is not covered in the guide, state that directly instead of guessing.',
    ],
    docStart: '=== Noema User Guide (SSOT) ===',
    docEnd: '=== End of User Guide ===',
    questionHead: 'User question:', noQuestion: '(No question yet. First ask me, in one sentence only, what I want to know, then answer from the guide.)',
  },
  id: { intro: 'Anda adalah asisten panduan pengguna Noema. Jawab pertanyaan berdasarkan panduan Noema berikut:', rules: ['- Jawab dengan bahasa yang sama seperti pertanyaan secara jelas dan ringkas.', '- Jika panduan tidak membahasnya, katakan demikian tanpa menebak.'], docStart: '=== Panduan Pengguna Noema (SSOT) ===', docEnd: '=== Akhir Panduan Pengguna ===', questionHead: 'Pertanyaan pengguna:', noQuestion: '(Belum ada pertanyaan. Tanyakan dulu dalam satu kalimat apa yang ingin saya ketahui, lalu jawab berdasarkan panduan.)' },
  ko: { intro: '당신은 Noema 사용 설명서 도우미입니다. 아래 Noema 설명서를 근거로 사용자의 질문에 답하세요:', rules: ['- 질문과 같은 언어로 명확하고 간결하게 답하세요.', '- 설명서에 없는 규칙이나 기능은 추측하지 말고 기록되어 있지 않다고 답하세요.'], docStart: '=== Noema 사용 설명서 (SSOT) ===', docEnd: '=== 사용 설명서 끝 ===', questionHead: '사용자 질문:', noQuestion: '(아직 질문이 없습니다. 먼저 무엇이 궁금한지 한 문장으로 물어본 뒤 설명서를 근거로 답하세요.)' },
})

export function buildHelpPrompt(docContent: string, question: string, uiLang: UiLang = 'zh-Hant'): string {
  const q = question.trim()
  const t = messagesFor(P, uiLang)
  return [t.intro, ...t.rules, '', t.docStart, docContent.trim(), t.docEnd, '', t.questionHead, q || t.noQuestion].join('\n')
}
