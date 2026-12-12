# 資料模型規格（Data Model Spec）

精確定義以 `shared/model.ts` 的 zod schema 為準；本文件說明各實體的用途與規則。修改欄位或交換格式前要先詢問（見 `AGENTS.md`）。

## 共通規則

- **ID**：字串，符合 `ID_PATTERN`（英數字開頭，只含英數字、`.`、`_`、`-`，最多 128 字元）。ID 也是 Vault 的檔名。內容包建議用可讀的 slug（例：`concept.rice`、`lex.id.nasi`）；未提供時匯入會產生 UUID。
- **語言代碼**：BCP 47，必須在 `shared/languages.ts` 的語言註冊表中。初始為 `zh-Hant`、`en`、`id`。
- **時間**：ISO 8601（`createdAt`、`updatedAt`、`lastReviewedAt`）；日期為 `YYYY-MM-DD`（`dueDate`）。
- **tags**：字串陣列，預設為空。

## 實體

| 實體 | 主要欄位 | 識別鍵 | 說明 |
| --- | --- | --- | --- |
| Concept | `id`、`gloss`、`image?`、`tags`、`createdAt`、`updatedAt` | `id` | 語言無關的學習單位。文法、詞綴、量詞等語言特有資訊**不放**這裡。 |
| Lexeme | `id`、`conceptId`、`lang`、`form`、`pronunciation?`、`examples[]`、`langData?`、時間戳 | `id` | 某語言表達某概念的詞。語言特有欄位放 `langData`（例：中文量詞 `{ "measureWord": "碗" }`）。 |
| ConceptSplit | `conceptId`、`lang`、`note`、`lexemeIds[]`（至少 2 個） | `conceptId:lang` | 概念在某語言拆成多個詞時的區分說明；`lexemeIds` 的順序就是顯示順序。 |
| Relation | `id`、`type`（`synonym` / `antonym`）、`fromLexemeId`、`toLexemeId` | `id` | 雙向關係，存一筆即可；兩個詞必須同語言，不能指向自己。 |
| Card | `id`、`conceptId`、`frontLang`、`backLang` | `id` | SRS 複習單位；正反面語言不能相同。 |
| Passage | `id`、`lang`、`title`、`body`（Markdown）、`conceptIds[]`、`tags` | `id` | 閱讀測驗文章。 |
| Question | `id`、`type`、`lang`、`prompt`、`options?`、`answer?`、`explanation?`、`passageId?`、`conceptIds[]`、`difficulty?`（1–5）、`source`、`tags` | `id` | 見下方題型規則。 |
| ReviewState | `itemType`（`card` / `question`）、`itemId`、`easeFactor`、`intervalDays`、`repetitions`、`dueDate`、`lastReviewedAt?` | `itemType:itemId` | 個人 SRS 進度，和內容分開存放。 |

題型規則：

- `mcq`：至少兩個 `options`，`answer` 必須是其中之一。
- `fill_in_blank`：`prompt` 至少有一個 `{{答案}}` 空格。
- `source`：`manual`、`ai` 或 `import`；匯入時未提供則補 `import`。

例：概念拆分 `concept.rice`

| 語言 | Lexeme |
| --- | --- |
| `zh-Hant` | 米、飯、稻 |
| `id` | beras、nasi、padi |
| `en` | rice |

`en` 只有一個詞，所以只有 `zh-Hant` 與 `id` 有 ConceptSplit。完整範例見 `content/sample-food.json`。

## 參照完整性

在合併後的整體資料上檢查（`checkReferences`）：

- Lexeme、ConceptSplit、Card 的 `conceptId` 必須存在。
- ConceptSplit 的每個 `lexemeIds` 必須存在，且屬於同一個概念與語言。
- Relation 的兩個詞必須存在且同語言。
- Passage 與 Question 的 `conceptIds` 必須存在；Question 的 `passageId` 必須存在。

## SRS

SM-2（`shared/srs.ts`）。評分 0–5，3 以上算記得；介面的四個按鈕為「忘了 1、困難 3、記得 4、簡單 5」。

- 記得：間隔依 1 天 → 6 天 → `round(間隔 × ease)` 成長，`repetitions + 1`。
- 忘記：`repetitions` 歸零，間隔 1 天。
- ease 每次依評分調整，初始 2.5，最低 1.3。
- 沒有 ReviewState 的項目視為今天到期。

## Exchange Format

匯入/匯出、AI 產生與 Prompt Bridge 貼回共用的 JSON 格式。

```json
{
  "format": "noema",
  "version": 1,
  "exportedAt": "2026-12-11T00:00:00.000Z",
  "concepts": [], "lexemes": [], "splits": [], "relations": [],
  "cards": [], "passages": [], "questions": []
}
```

進度檔另外一種格式：`{ "format": "noema-progress", "version": 1, "reviewStates": [] }`。

規則：

- 內容檔不得含 ReviewState、設定或 API Key。
- 各陣列都可省略。Concept、Lexeme 省略的 `createdAt` / `updatedAt`、各實體省略的 `id`、Question 省略的 `source` 會在匯入時補上。
- 匯入流程（`shared/exchange.ts`），任何一步失敗都不寫入：
  1. 驗證整份檔案；錯誤以「`lexemes[3].conceptId` + 訊息」回報。
  2. 檢查同一份檔案內識別鍵沒有重複。
  3. 以識別鍵與既有資料合併：新的加入；內容相同（忽略時間戳）的略過；不同的列為衝突。衝突依使用者選擇（`existing` / `incoming`）處理，預設保留既有。
  4. 對合併結果做參照完整性檢查。
  5. 寫入 Vault。

- 匯出可依標籤與語言篩選；被選中的題目與文章參照到的概念會一併帶上，讓匯出檔自足。
- `version` 改變時，匯入器要能讀舊版本，或明確拒絕並說明原因。
