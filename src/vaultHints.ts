/**
 * Vault 讀取失敗（或「待修正」區的一個檔）時，依錯誤內容推測可能原因並給修正方式。純函式，方便測試。
 */
import type { ValidationIssue } from '../shared/exchange.ts'
import { EXCHANGE_VERSION } from '../shared/model.ts'

export interface VaultHint {
  cause: string
  fix: string
}

export function vaultErrorHints(message: string, issues: readonly ValidationIssue[]): VaultHint[] {
  const text = [message, ...issues.map((i) => `${i.path} ${i.message}`)].join('\n')
  const hints: VaultHint[] = []
  if (/Git 衝突標記|<{7}|>{7}/.test(text)) {
    hints.push({
      cause: 'Git 合併時有衝突還沒解決，檔案裡留著 <<<<<<< / ======= / >>>>>>> 標記。',
      fix: '在 Vault 資料夾執行 git status 找出衝突的檔案，留下要的版本並刪掉標記行，或用 git checkout --theirs／--ours <檔案> 選一邊，再重新載入。',
    })
  }
  if (/無法解析 JSON|Unexpected token|Unexpected end|JSON/.test(text) && !hints.length) {
    hints.push({
      cause: '有檔案不是合法的 JSON，通常是手動編輯時少了逗號、引號或括號。',
      fix: '用編輯器打開上面列出的檔案，對照錯誤位置修正（可以用 JSON 格式檢查工具），或用 git diff／git checkout <檔案> 還原到上一個正確版本。',
    })
  }
  if (/不是支援的 Noema Vault 版本|vault\.json/.test(text)) {
    hints.push({
      cause: 'vault.json 的格式或版本不符，可能是用較新版本的 Noema 寫過，或檔案被改壞。',
      fix: `確認 Noema 是最新版本；若 vault.json 被改壞，內容應為 {"format":"noema-vault","version":${EXCHANGE_VERSION}}。`,
    })
  }
  if (!hints.length && issues.length) {
    hints.push({
      cause: '檔案是合法的 JSON，但欄位不符合 Noema 的資料格式（例如必填欄位缺少、ID 格式錯、選擇題答案不在選項裡）。',
      fix: '依下面列出的「檔案路徑 + 欄位」修正內容，或用 git diff 看最近改了什麼、必要時 git checkout <檔案> 還原。',
    })
  }
  return hints
}
