import { defineMessages } from '../shared/i18n.ts'

/** Prompt Bridge 面板共用的文字（AI 新增單字、AI 填寫、用法補充、出題）：步驟、複製、解析的提示 */
export const BRIDGE = defineMessages({
  'zh-Hant': {
    working: '正在請 LLM 產生…',
    busy: '處理中…',
    parseFailed: '解析失敗，修正後再試一次（可以直接改下面的文字）',
    copied: '已複製 Prompt，貼到任何 LLM，再把回答貼到下面',
    noClipboard: '無法存取剪貼簿，請手動選取上面的文字複製',
    copyPrompt: '複製 Prompt',
    noApi: 'LLM API 未設定，用「複製 Prompt」貼到任何 LLM。',
    step1: '1. 把 Prompt 貼到任何 LLM',
    copyAgain: '再複製一次',
    step2: '2. 把 LLM 的回答整段貼回來',
    reply: 'LLM 的回答',
    parse: '解析並預覽',
    parseAndAdd: '解析並新增',
    parseAndSave: '解析並寫入',
    notes: '其他要求（選填）',
  },
  en: {
    working: 'Asking the LLM…',
    busy: 'Working…',
    parseFailed: "Couldn't parse it. Fix it and try again (you can edit the text below).",
    copied: 'Prompt copied. Paste it into any LLM, then paste the reply below.',
    noClipboard: "Can't access the clipboard. Select the text above and copy it yourself.",
    copyPrompt: 'Copy prompt',
    noApi: 'No LLM API is set up. Use “Copy prompt” with any LLM.',
    step1: '1. Paste the prompt into any LLM',
    copyAgain: 'Copy again',
    step2: "2. Paste the LLM's whole reply here",
    reply: "LLM's reply",
    parse: 'Parse and preview',
    parseAndAdd: 'Parse and add',
    parseAndSave: 'Parse and save',
    notes: 'Other requests (optional)',
  },
})
