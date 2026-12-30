# agent 檢查卡片流程

> 狀態：下面的檔案路徑是舊的 JSON Vault。Vault 改成 `noema.db` 之後，`lexemes/`、`review/` 不再讀取，目前也沒有讓 agent 寫入建議的入口。現在檢查或整理卡片請依 [card-content-quality.md](../agents/card-content-quality.md)；這份的〈檢查什麼〉仍適用。

給外部 agent（例：Claude Code）檢查 Vault 裡的單字卡內容是否正確。agent **只寫回報、不改內容檔**；使用者在 App 的「待修正 → 檢查發現」逐筆套用或忽略。設計由來見 [vault-quarantine-design.md](../design/vault-quarantine-design.md)〈agent 檢查卡片〉，回報格式的唯一定義是 `shared/model.ts` 的 `reviewReportSchema`。

## 開始前

1. 確認要檢查的是哪個 Vault（使用者的 Vault 在 Noema repo 之外；預設 `./vault/` 只是範例）。Vault 是 git repo 時先 `git status --short`，有未提交的變更就先問使用者。
2. 決定這次看哪些詞，一次不要超過 30 個詞，免得回報太多看不完：
   - 沒檢查過的詞：`lexemes/<lang>/` 裡、`review/` 沒有同名檔、git 記錄裡也沒有 `review/<id>.json` 的。
   - 上次檢查後改過的詞：`git log --since=<上次檢查日> --name-only -- lexemes/` 列出的檔。
   - 使用者指定的詞或標籤（`lexeme.tags`）。
3. `review/<lexemeId>.json` 已經存在（使用者還沒處理完）的詞跳過，不覆蓋。

## 檢查什麼

逐詞讀 `lexemes/<lang>/<lexemeId>.json`，連到其他詞的關係要一起讀另一端的詞檔。

- **定義**：`definition`（詞本身的語言）與 `definitionTranslations`（其他語言）是否符合這個詞的**這個意思**；系統語言的定義是否只是翻譯詞而不是定義（不算錯，但可以建議）。
- **例句**：拼字、文法；是否真的用到這個意思；`translations` 是否對應原句。
- **用法說明**（`note` 是原文、`noteTranslations` 是其他語言）：有沒有錯、是不是寫錯語言的欄位。
- **關係**：先看有沒有掛到同一個詞的別的意思（最常見，標準見 [sense-modeling-guide.md](../guide/sense-modeling-guide.md)〈一張合格的卡〉）；再看同義其實只是相關、該是反義卻標成容易混淆（或相反）、翻譯不準、同一個意思被拆成兩張卡（用 `other` 回報，合併要人決定）。同義、反義、容易混淆只能同語言；跨語言的同義就是翻譯。
- 沒問題的詞**不寫回報**。不確定的寫 `confidence: "low"`，不要硬改。

## 回報格式

一個詞一個檔：`review/<lexemeId>.json`（和詞檔同名）。不符合 schema 的回報會進「待修正 → 讀不進來的檔」。

```json
{
  "lexemeId": "lex.id.rusa",
  "checkedAt": "2026-12-16T09:00:00.000Z",
  "by": "claude-code",
  "findings": [
    {
      "senseId": "sense.id.rusa",
      "field": "definition",
      "current": "hewan",
      "suggestion": "hewan pemamah biak berkaki empat, jantannya bertanduk bercabang",
      "reason": "定義太籠統，看不出是鹿。",
      "confidence": "high"
    },
    {
      "senseId": "sense.id.rusa",
      "field": "relation",
      "relation": { "action": "retype", "to": "sense.id.kijang", "type": "synonym", "newType": "contrast" },
      "reason": "鹿和麂是不同動物，比較像容易混淆。"
    }
  ]
}
```

| `field` | 必填的其他欄位 | 「套用」做什麼 |
|---|---|---|
| `definition` | `senseId`、`suggestion` | 換成 `suggestion`；空字串＝刪掉這個欄位 |
| `note` | `senseId`、`suggestion`；`lang` 選填 | 換掉那個語言的用法說明（`lang` 省略或等於詞的語言是 `note`，其他是 `noteTranslations[lang]`）；空字串＝刪掉。使用者看到的是系統語言那一份，通常要寫 `lang` |
| `definitionTranslation` | `senseId`、`lang`、`suggestion` | 換掉那個語言的定義；空字串＝刪掉 |
| `example` | `senseId`、`index`、`suggestion` | 換掉第 `index` 個例句（從 0 開始）的原文；空字串＝刪掉整個例句 |
| `exampleTranslation` | `senseId`、`index`、`lang`、`suggestion` | 換掉那個例句那個語言的翻譯；空字串＝刪掉 |
| `relation` | `senseId`、`relation`（`add`／`remove`／`retype`，`retype` 要有 `newType`） | 加上、拿掉或改類型（關係是對稱的，兩邊一起變） |
| `other` | 只要 `reason` | 不能套用，只能忽略；用在需要人判斷的事（合併兩個詞、補新的意思、拼字可能錯） |

- `current` 只是給人看的原文，套用時不比對；`reason` 用使用者的系統語言寫，一兩句說清楚為什麼。
- 套用時卡片已經改過（例句不在了、關係已經不在）就不套用，回報原因並保留那一筆。

## 結束

1. `npm run dev` 時打開 App 的「待修正」頁，確認回報都讀得進來（沒有出現在「讀不進來的檔」）。或在 Noema repo 用 `npx vitest run tests/quarantine.test.ts` 確認 schema 沒被改動。
2. Vault 是 git repo 時，提交 `review/` 的新檔（訊息例：`review: 檢查 12 個詞，4 個有建議`），不提交其他檔。
3. 回報使用者：看了哪些詞、幾個有建議、哪些是低把握。
