/**
 * 錯誤與驗證訊息的英文版：伺服器、zod schema 與解析器的訊息只寫一份中文（單一來源），
 * 介面是英文時由前端在顯示前照這張表翻成英文（src/api.ts 的 ApiError、IssueList）。
 * 規則依序套用、可以組合（例：「第 3 題 · answer」的路徑）；表裡沒有的訊息原樣顯示。
 * 新增中文訊息時在這裡補一條英文；tests/issueText.test.ts 檢查 shared/、server/ 的訊息都有對應。
 */
import type { UiLang } from './i18n.ts'

type Rule = readonly [RegExp, string]

/** 完整訊息（整句比對，放前面） */
const RULES: readonly Rule[] = [
  // 路徑
  [/第 (\d+) 題/g, 'Question $1'],
  [/第 (\d+) 張/g, 'Card $1'],
  [/第 (\d+) 個(?= ·|$)/g, 'Item $1'],
  [/\(回答\)/g, '(reply)'],
  [/\(檔案\)/g, '(file)'],
  // 解析 LLM 回答
  [/^是空的$/, 'is empty'],
  [/^不是合法的 JSON：/, 'Not valid JSON: '],
  [/^找不到卡片陣列（cards）$/, 'No cards array (cards) found'],
  [/^找不到詞義陣列（senses）$/, 'No meanings array (senses) found'],
  [/^找不到題目陣列（questions）$/, 'No questions array (questions) found'],
  [/^沒有任何題目$/, 'No questions'],
  [/^這裡只接受題目；其他內容請到「匯入」$/, 'Only questions are accepted here; import other content under Exchange'],
  [/^不是物件$/, 'is not an object'],
  [/^不是這次要補的詞義：(.+)$/, 'Not one of the requested meanings: $1'],
  [/^缺少 senseId$/, 'Missing senseId'],
  [/^回答裡沒有任何用法說明或例句$/, 'The reply has no usage notes or examples'],
  // 資料格式（shared/model.ts、shared/exchange.ts）
  [/^ID 只能包含英數字、點、底線、連字號，且以英數字開頭（最多 128 字元）$/, 'IDs may contain only letters, digits, dots, underscores and hyphens, and must start with a letter or digit (up to 128 characters)'],
  [/^不在語言註冊表中的語言代碼$/, 'Language code not in the language registry'],
  [/^關係不能指向自己$/, 'A relation cannot point to itself'],
  [/^至少要有一種語言的文字$/, 'Needs text in at least one language'],
  [/^ID 重複：(.+)$/, 'Duplicate ID: $1'],
  [/^找不到角色 (.+)$/, 'Character not found: $1'],
  [/^選擇題至少要有兩個選項$/, 'Multiple choice needs at least two options'],
  [/^選擇題的答案必須是選項之一$/, 'The multiple-choice answer must be one of the options'],
  [/^多選題至少要有兩個選項$/, 'Select-all needs at least two options'],
  [/^多選題的選項不能重複$/, 'Select-all options must be unique'],
  [/^多選題至少要有一個正確答案$/, 'Select-all needs at least one correct answer'],
  [/^多選題的每個答案都必須是選項之一$/, 'Every select-all answer must be one of the options'],
  [/^改寫題必須有答案$/, 'A rewrite question needs an answer'],
  [/^填空題的題目至少要有一個 \{\{答案\}\} 空格$/, 'A fill-in-the-blank question needs at least one {{answer}} blank'],
  [/^(\S+) 要指定 senseId$/, '$1 needs a senseId'],
  [/^relation 要有 relation 欄位$/, 'relation needs a relation field'],
  [/^retype 要有 newType$/, 'retype needs newType'],
  [/^(\S+) 要指定 lang$/, '$1 needs lang'],
  [/^(\S+) 要指定 index$/, '$1 needs index'],
  [/^version (\S+) 的舊格式已不支援，只接受 version (\S+)$/, 'The old format of version $1 is no longer supported; only version $2 is accepted'],
  [/^與 (\S+) 的識別鍵重複：(.+)$/, 'Same key as $1: $2'],
  [/^找不到詞義 (\S+)$/, 'Meaning not found: $1'],
  [/^找不到詞 (\S+?)(，無法寫入)?$/, 'Word not found: $1'],
  [/^詞 (\S+)（(.+)）沒有任何詞義，至少需要一個$/, 'Word $1 ($2) has no meanings; it needs at least one'],
  [/^(\S+) 只能連同一個語言的詞義（(.+)）$/, '$1 can only link meanings in the same language ($2)'],
  [/^與 (\S+) 重複：(\S+) 的 (.+) 已經存在$/, 'Duplicate of $1: $3 already exists in $2'],
  [/^集 ID (\S+) 和其他故事重複$/, 'Episode ID $1 is used by another story'],
  [/^找不到集 (\S+)$/, 'Episode not found: $1'],
  [/^集 (\S+) 沒有 (\S+) 的課，不能放 \S+ 的練習$/, 'Episode $1 has no $2 lesson, so it cannot hold $2 exercises'],
  [/^找不到文章 (\S+)$/, 'Passage not found: $1'],
  // Vault 檔案（shared/vaultFiles.ts、server/vault.ts）
  [/^JSON 語法錯誤：/, 'JSON syntax error: '],
  [/^第 (\d+) 行：JSON 語法錯誤（(.+)）$/, 'Line $1: JSON syntax error ($2)'],
  [/^不是 Noema 認得的檔案位置$/, 'Not a file location Noema recognizes'],
  [/^語言資料夾 (\S+) 不在語言註冊表中$/, 'Language folder $1 is not in the language registry'],
  [/^檔名只能用英數字與 \. _ -$/, 'File names may use only letters, digits and . _ -'],
  [/^Git 衝突標記（<<<<<<< \/ ======= \/ >>>>>>>）：合併時有衝突還沒解決$/, 'Git conflict markers (<<<<<<< / ======= / >>>>>>>): an unresolved merge conflict'],
  [/^檔名與 (\S+?)（(.+)）不一致$/, 'File name does not match $1 ($2)'],
  [/^檔名與 (\S+) 不一致$/, 'File name does not match $1'],
  [/^(\S+?)（(.+)）與資料夾不一致$/, '$1 ($2) does not match the folder'],
  [/^詞義的 lexemeId 必須是這個詞$/, "Meanings' lexemeId must be this word"],
  [/^關係的 from 必須是這個詞的詞義$/, "Relations' from must be one of this word's meanings"],
  [/^檔案裡有 Git 衝突標記：(.+)$/, 'Git conflict markers in file: $1'],
  [/^無法解析 JSON：(.+)$/, "Couldn't parse JSON: $1"],
  [/^不合法的 ID：(.+)$/, 'Invalid ID: $1'],
  [/^複習紀錄第 (\d+) 行格式錯誤$/, 'Review log line $1 is malformed'],
  [/^(\S+) 不是支援的 Noema Vault 版本$/, '$1 is not a supported Noema Vault version'],
  [/^不在語言註冊表中的語言資料夾：裡面的詞都沒有載入$/, 'Language folder not in the registry: none of its words were loaded'],
  [/^不在語言註冊表中的語言資料夾：裡面的字母與音標都沒有載入$/, 'Language folder not in the registry: none of its letters and sounds were loaded'],
  [/^要寫入的檔案在「待修正」區，修好之前不能覆蓋$/, 'The file to write is in “To fix”; it cannot be overwritten until fixed'],
  [/^這個檔在待修正區$/, 'This file is in “To fix”'],
  [/^找不到詞義 (\S+)，無法寫入關係$/, 'Meaning not found: $1; cannot write the relation'],
  [/^待修正區沒有這個檔：(.+)$/, 'No such file in “To fix”: $1'],
  [/^進度檔格式錯誤$/, 'The progress file is malformed'],
  [/^練習紀錄檔格式錯誤$/, 'The practice log file is malformed'],
  // AI 端點（server/ai.ts）
  [/^連不到 AI 端點，請確認 NOEMA_AI_BASE_URL$/, "Can't reach the AI endpoint; check NOEMA_AI_BASE_URL"],
  [/（額度用完或請求太頻繁，可以改用「產生 Prompt」）/, ' (quota used up or too many requests; use “Copy prompt” instead)'],
  [/^AI 端點回傳 HTTP (\d+)/, 'The AI endpoint returned HTTP $1'],
  [/^AI 端點沒有回傳文字$/, 'The AI endpoint returned no text'],
  // 套用檢查建議（shared/applyFinding.ts）
  [/^這筆建議要自己修改$/, 'This suggestion needs a manual edit'],
  [/^找不到意思 (\S+)，可能已經刪掉$/, 'Meaning $1 not found; it may have been deleted'],
  [/^找不到意思 (\S+) 的詞$/, 'Word of meaning $1 not found'],
  [/^第 (\d+) 個例句不存在，可能已經改過$/, 'Example $1 does not exist; it may have changed'],
  [/^這條關係已經有了$/, 'This relation already exists'],
  [/^找不到另一端的意思 (\S+)$/, 'Meaning at the other end not found: $1'],
  [/^這條關係已經不在了$/, 'This relation no longer exists'],
]

/** 翻譯一段錯誤訊息或路徑；中文介面原樣回傳 */
export function localizeText(text: string, lang: UiLang | string): string {
  if (lang.toLowerCase().startsWith('zh')) return text
  // 中文冒號在英文裡換成 ': '（訊息之間或結尾的原文細節）
  return RULES.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text).replace(/：/g, ': ')
}

export function localizeIssues<T extends { path: string; message: string }>(issues: readonly T[], lang: UiLang | string): T[] {
  return issues.map((i) => ({ ...i, path: localizeText(i.path, lang), message: localizeText(i.message, lang) }))
}
