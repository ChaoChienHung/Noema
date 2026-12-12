# 資料模型規格（Data Model Spec）

精確定義以 `shared/model.ts` 的 zod schema 為準；本文件說明各實體的用途與規則。修改欄位或交換格式前要先詢問（見 `AGENTS.md`）。概念該怎麼切分見 [concept-modeling-guide.md](../guide/concept-modeling-guide.md)。

## 知識圖譜

```text
Lexeme（某語言的詞）──Sense（詞義）──▶ Concept（語言無關的意義）
Concept ──ConceptRelation（is_a、part_of、opposite_of…）──▶ Concept
```

- 詞與概念是**多對多**：一個詞可以連到多個概念（一詞多義），一個概念可以有多個詞（同義詞）。
- 同義詞、反義詞、一詞多義、概念拆分都**從圖推導**，不另外存（實作在 `shared/graph.ts`）：
  - 同義詞：同一語言裡連到同一個概念的詞。
  - 反義詞：連到 `opposite_of` 概念的詞。一條概念關係讓所有語言都成立。
  - 一詞多義：同一個詞連到的其他概念。
  - 概念拆分：上層概念的下層概念（`is_a` 指向它）在各語言各用哪些詞。

- 畫面只顯示局部圖：以某個概念為中心、往外一層，不建整體圖。

## 學習路線（故事）

每個語言從零開始的學習流程，用**故事**串起來，不進概念圖譜：

```text
Story（故事，語言無關）
 └─ Chapter（章）
     └─ Unit（單元 = 故事的一幕）
         ├─ script：旁白與台詞（多語言）
         └─ lessons[lang]：這一幕在該語言要學什麼（文法說明、表格、例句）
Symbol / Question ──unitId──▶ Unit（只屬於一個語言）
```

- **同一個故事換學習語言就成立**：旁白與標題用系統語言顯示；台詞用學習語言顯示，系統語言的版本當翻譯。某個語言還沒有台詞時，顯示原文並提示。
- 每一幕依語言學不同的東西：英文版第一章學 KK 音標、第二章學 be 動詞與時態；韓文版同一幕學한글與이다。沒有該語言 `lessons` 的一幕，在那個語言只能讀劇本。
- 故事要從零開始：第一章先學發音，台詞從短句開始；情節要連貫（伏筆、回收），不能只是隨意的情境。可以有多個故事，讓路線不無聊。
- 單元的流程：讀劇本 → 看這一幕的說明 → 練習（這一幕的字母與題目）。單元完成與否不另外存：單元裡每個項目都有 ReviewState 就算練習過（`shared/roadmap.ts`）。前面有練習的單元沒完成時，後面的單元標成「鎖住」，但仍然可以讀、可以練。
- **Symbol**（字母與音標：韓文字母、注音符號、英文 KK 音標、印尼文的特殊拼法）沒有概念，語意只透過例詞選填，不連到圖譜。

## 共通規則

- **ID**：字串，符合 `ID_PATTERN`（英數字開頭，只含英數字、`.`、`_`、`-`，最多 128 字元）。ID 也是 Vault 的檔名。內容包建議用可讀的 slug（例：`concept.cooked_rice`、`lex.id.nasi`、`sense.id.nasi.meal`）；未提供時匯入會產生 UUID。
- **語言代碼**：BCP 47，必須在 `shared/languages.ts` 的語言註冊表中。目前為 `zh-Hant`、`en`、`id`、`ko`。
- **時間**：ISO 8601（`createdAt`、`updatedAt`、`lastReviewedAt`）；日期為 `YYYY-MM-DD`（`dueDate`）。
- **tags**：字串陣列，預設為空。

## 實體

| 實體 | 主要欄位 | 識別鍵 | 說明 |
| --- | --- | --- | --- |
| Concept | `id`、`gloss`、`image?`、`tags`、時間戳 | `id` | 語言無關的意義。`gloss` 是給人看的簡短說明，任一語言皆可。文法、詞綴、量詞等語言特有資訊**不放**這裡。 |
| ConceptRelation | `from`、`type`、`to` | `from:type:to`（對稱關係兩端排序） | 概念之間的關係，見下表。不能指向自己；`is_a`、`part_of` 不能形成循環。 |
| Lexeme | `id`、`lang`、`form`、`pronunciation?`、`langData?`、時間戳 | `id` | 某語言的一個詞或詞組。語言特有欄位放 `langData`（例：中文量詞 `{ "measureWord": "碗" }`、韓文漢字詞 `{ "hanja": "食事" }`）。`shared/languages.ts` 的 `LANG_DATA_LABELS` 列出的欄位會顯示在詞旁邊。至少要有一個詞義。 |
| Sense | `id`、`lexemeId`、`conceptId`、`note?`、`register?`、`examples[]` | `id` | 詞義：詞與概念之間的一條邊。語感、用法差異寫在 `note`；`register` 為 `formal` / `neutral` / `informal`。同一個詞不能連到同一個概念兩次。 |
| Story | `id`、`title`、`summary?`、`characters[]`、`chapters[]`、`tags` | `id` | 學習路線的故事。`title`、`summary` 與章、單元的文字都是**多語言文字**（語言代碼 → 文字）。`characters` 是 `{ id, name }`；章是 `{ id, title, summary?, units[] }`；單元是 `{ id, title, setting?, script[], lessons }`。`script` 的每一段是旁白 `{ type: "narration", text }` 或台詞 `{ type: "line", speaker, text }`，台詞裡要強調的文法用 `[[ ]]` 標起來。`lessons` 是「語言代碼 → `{ topic, summary?, blocks[] }`」，說明段落有 `text`、`tip`、`table`、`examples`。故事裡章與單元的 ID 不能重複，台詞的 `speaker` 必須是角色之一。 |
| Symbol | `id`、`lang`、`symbol`、`group`、`readings`、`note?`、`examples[]`、`order`、`unitId?`、`tags` | `id` | 發音單位。`group` 依語言自訂（基本子音、聲調…）；`readings` 是「標音方式 → 值」（例：`{ "rr": "g / k", "ipa": "/k/" }`，標籤見 `shared/languages.ts` 的 `READING_LABELS`）；`order` 是學習順序；例詞 `{ text, reading?, translations? }` 只是文字。同一個語言的 `symbol` 不能重複。`unitId` 指向學習路線的單元。 |
| Passage | `id`、`lang`、`title`、`body`（Markdown）、`conceptIds[]`、`tags` | `id` | 閱讀測驗文章。 |
| Question | `id`、`type`、`lang`、`instruction?`、`prompt`、`options?`、`answer?`、`explanation?`、`passageId?`、`unitId?`、`conceptIds[]`、`difficulty?`（1–5）、`source`、`tags` | `id` | 見下方題型規則。`instruction` 是作答說明（例：「改成過去式」）；`unitId` 指向學習路線的單元。 |
| ReviewState | `itemType`（`concept` / `symbol` / `question`）、`itemId`、`lang?`、`easeFactor`、`intervalDays`、`repetitions`、`dueDate`、`lastReviewedAt?`、`mastered?` | `itemType:itemId[:lang]` | 個人 SRS 進度，和內容分開存放。`concept` 必須有 `lang`。`mastered` 為已熟練：不再進複習。 |

概念關係：

| `type` | 方向 | 意思 |
| --- | --- | --- |
| `is_a` | 有方向 | from 是 to 的一種（煮熟的飯 is_a 稻米） |
| `part_of` | 有方向 | from 是 to 的一部分 |
| `opposite_of` | 對稱 | 反義（大 ↔ 小） |
| `contrasts_with` | 對稱 | 容易混淆、需要對照的概念 |
| `relates_to` | 對稱 | 其他相關 |

例句：`{ text, translations? }`，`translations` 以語言代碼為鍵（例：`{ "zh-Hant": "我吃炒飯。", "en": "I'm eating fried rice." }`），依使用者的系統語言顯示。

題型規則：

- `mcq`：至少兩個 `options`，`answer` 必須是其中之一。
- `fill_in_blank`：`prompt` 至少有一個 `{{答案}}` 空格；可接受多種寫法時用 `|` 分隔，第一個是標準答案（例：`{{is not|isn't}}`）。
- `transform`（句子改寫）：`prompt` 是原句，`instruction` 說要怎麼改，`answer` 必填，用 `|` 分隔可接受的寫法。
- 對答案時忽略大小寫、多餘空白、彎引號與句尾標點（`shared/exercise.ts`）。
- `source`：`manual`、`ai` 或 `import`；匯入時未提供則補 `import`。

範例：`concept.rice` 細分

| 下層概念 | 中文 | 印尼文 | 韓文 | 英文 |
| --- | --- | --- | --- | --- |
| `concept.rice_grain` | 米 | beras | 쌀 | rice |
| `concept.cooked_rice` | 飯 | nasi | 밥 | rice |
| `concept.rice_plant` | 稻 | padi | 벼 | rice |

另外「飯」、「nasi」、「밥」也連到 `concept.meal`（吃飯 / makan nasi / 밥 먹다 泛指吃一餐）；韓文較正式的 식사（食事）也連到這個概念。完整範例見 `content/sample-food.json`。

## 參照完整性

在合併後的整體資料上檢查（`checkReferences`）：

- ConceptRelation 的兩端必須存在；`is_a`、`part_of` 不能形成循環。
- Sense 的 `lexemeId`、`conceptId` 必須存在；同一組詞與概念只能有一個詞義。
- 每個 Lexeme 至少要有一個 Sense。
- Passage 與 Question 的 `conceptIds` 必須存在；Question 的 `passageId` 必須存在。
- Symbol 與 Question 的 `unitId` 必須指到存在的單元，而且那一幕要有該項目語言的 `lessons`。單元 ID 在所有故事之間也不能重複。

## 字卡與 SRS

- 複習分兩副牌：
  - **練習題**：學習路線上練過的字母與題目，依內容換題型：字母用「選出缺的音」（例詞讀音挖空）、「這個字母怎麼念」、「這個詞裡有哪個音」輪流出；題目用選擇、填空、句子改寫。答對記「記得 4」、答錯記「忘了 1」。屬於某個單元的項目要先在單元練過才會進複習；不屬於單元的照舊直接進複習。字母與題目本身屬於某個語言，進度不記 `lang`。
  - **單字卡**：概念在學習語言裡有詞，就是一張卡，不另外存。進度依「概念 × 語言」記錄，所以同一個概念換一個學習語言是另一張卡。正面是學習語言的詞，附上第一個例句當語境（一詞多義時只看詞分不出意思）；背面是概念的局部視圖。
- SM-2（`shared/srs.ts`），只用這一種排程：評分 0–5，3 以上算記得；單字卡的四個按鈕為「忘了 1、困難 3、記得 4、簡單 5」。
  - 記得：間隔依 1 天 → 6 天 → `round(間隔 × ease)` 成長，`repetitions + 1`。
  - 忘記：`repetitions` 歸零，間隔 1 天。
  - ease 每次依評分調整，初始 2.5，最低 1.3。
  - 沒有 ReviewState 的項目視為今天到期。
- **已熟練**：複習後下次間隔超過 365 天（`GRADUATION_DAYS`）時，不自動拿掉，而是問使用者要不要標成已熟練。標了就不再進複習；選「繼續複習」就照 SM-2 繼續，只是隔很久。「字卡」頁也能手動勾選；取消已熟練時選**接續原本進度**（保留排程）或**重新計算**（從頭開始、今天到期）。
- 只有複習（Revision）這一種模式，沒有不影響排程的額外練習。

## 使用者設定

存在瀏覽器 localStorage（`src/settings.ts`），不進 Vault、不進匯出檔：

- `systemLang`（系統語言）：翻譯與介面用的語言。目前介面文字只有中文，系統語言只影響翻譯顯示。
- `learnLang`（學習語言）：正在學的語言，決定學習路線、字卡與概念頁以哪個語言為主。
- 兩者相同時是**單語模式**：不顯示任何翻譯，改用同語言的同義詞、反義詞、其他意思與語感說明來理解。

## Exchange Format

匯入/匯出、AI 產生與 Prompt Bridge 貼回共用的 JSON 格式。

```json
{
  "format": "noema",
  "version": 1,
  "exportedAt": "2026-12-12T00:00:00.000Z",
  "concepts": [], "relations": [], "lexemes": [], "senses": [], "symbols": [],
  "stories": [], "passages": [], "questions": []
}
```

進度檔另外一種格式：`{ "format": "noema-progress", "version": 1, "reviewStates": [] }`。

規則：

- 內容檔不得含 ReviewState、設定或 API Key。
- 各陣列都可省略。Concept、Lexeme 省略的時間戳，Concept、Lexeme、Sense、Symbol、Story、Passage、Question 省略的 `id`，Question 省略的 `source`，會在匯入時補上。
- 匯入流程（`shared/exchange.ts`），任何一步失敗都不寫入：
  1. 驗證整份檔案；錯誤以「`senses[3].conceptId` + 訊息」回報。
  2. 檢查同一份檔案內識別鍵沒有重複。
  3. 以識別鍵與既有資料合併：新的加入；內容相同（忽略時間戳）的略過；不同的列為衝突。衝突依使用者選擇（`existing` / `incoming`）處理，預設保留既有。
  4. 對合併結果做參照完整性檢查。
  5. 寫入 Vault。

- 附帶的內容包：`content/*.json` 是主題內容包；`content/stories/<storyId>.json` 是故事；`content/languages/<lang>/course.json` 是該語言的字母與題目（指向故事的單元）。「內容」分頁列出主題內容包與各語言的學習路線，加入學習路線時連同所有故事一起匯入；使用者按下才匯入，不自動寫進 Vault。
- 匯出可依標籤與語言篩選（Symbol 依自己的 `lang` 與 `tags`）：被選中的題目與文章參照到的概念一併帶上；只帶出連到這些概念的詞義與詞；被選中的字母與題目所屬的故事也帶上，讓匯出檔自足。
- `version` 改變時，匯入器要能讀舊版本，或明確拒絕並說明原因。
