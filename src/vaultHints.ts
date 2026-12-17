/**
 * Vault 讀取失敗（或「待修正」區的一個檔）時，依錯誤內容推測可能原因並給修正方式。純函式，方便測試。
 */
import type { ValidationIssue } from '../shared/exchange.ts'
import { EXCHANGE_VERSION } from '../shared/model.ts'
import { defineMessages, messagesFor, type UiLang } from '../shared/i18n.ts'

export interface VaultHint {
  cause: string
  fix: string
}

const H = defineMessages({
  'zh-Hant': {
    conflict: {
      cause: 'Git 合併時有衝突還沒解決，檔案裡留著 <<<<<<< / ======= / >>>>>>> 標記。',
      fix: '在 Vault 資料夾執行 git status 找出衝突的檔案，留下要的版本並刪掉標記行，或用 git checkout --theirs／--ours <檔案> 選一邊，再重新載入。',
    },
    json: {
      cause: '有檔案不是合法的 JSON，通常是手動編輯時少了逗號、引號或括號。',
      fix: '用編輯器打開上面列出的檔案，對照錯誤位置修正（可以用 JSON 格式檢查工具），或用 git diff／git checkout <檔案> 還原到上一個正確版本。',
    },
    version: (v: number) => ({
      cause: 'vault.json 的格式或版本不符，可能是用較新版本的 Noema 寫過，或檔案被改壞。',
      fix: `確認 Noema 是最新版本；若 vault.json 被改壞，內容應為 {"format":"noema-vault","version":${v}}。`,
    }),
    fields: {
      cause: '檔案是合法的 JSON，但欄位不符合 Noema 的資料格式（例如必填欄位缺少、ID 格式錯、選擇題答案不在選項裡）。',
      fix: '依下面列出的「檔案路徑 + 欄位」修正內容，或用 git diff 看最近改了什麼、必要時 git checkout <檔案> 還原。',
    },
  },
  en: {
    conflict: {
      cause: 'A Git merge left unresolved conflicts: the file still has <<<<<<< / ======= / >>>>>>> markers.',
      fix: 'Run git status in the Vault folder to find the conflicted files, keep the version you want and delete the marker lines (or pick a side with git checkout --theirs/--ours <file>), then reload.',
    },
    json: {
      cause: 'A file is not valid JSON, usually a missing comma, quote or bracket from a manual edit.',
      fix: 'Open the file listed above in an editor and fix it at the reported position (a JSON checker helps), or restore the last good version with git diff / git checkout <file>.',
    },
    version: (v: number) => ({
      cause: "vault.json has the wrong format or version: it may have been written by a newer Noema, or the file is damaged.",
      fix: `Make sure Noema is up to date. If vault.json is damaged, its content should be {"format":"noema-vault","version":${v}}.`,
    }),
    fields: {
      cause: "The file is valid JSON, but its fields don't match Noema's data format (e.g. a required field is missing, an ID is malformed, or a multiple-choice answer isn't one of the options).",
      fix: 'Fix the content at the file path and field listed below, or use git diff to see recent changes and git checkout <file> to restore if needed.',
    },
  },
})

/** 錯誤訊息比對兩種介面語言的寫法（伺服器的訊息跟著介面語言） */
export function vaultErrorHints(message: string, issues: readonly ValidationIssue[], lang: UiLang = 'zh-Hant'): VaultHint[] {
  const h = messagesFor(H, lang)
  const text = [message, ...issues.map((i) => `${i.path} ${i.message}`)].join('\n')
  const hints: VaultHint[] = []
  if (/Git 衝突標記|Git conflict markers|<{7}|>{7}/.test(text)) hints.push(h.conflict)
  if (/無法解析 JSON|Couldn't parse JSON|Unexpected token|Unexpected end|JSON/.test(text) && !hints.length) hints.push(h.json)
  if (/不是支援的 Noema Vault 版本|not a supported Noema Vault version|vault\.json/.test(text)) hints.push(h.version(EXCHANGE_VERSION))
  if (!hints.length && issues.length) hints.push(h.fields)
  return hints
}
