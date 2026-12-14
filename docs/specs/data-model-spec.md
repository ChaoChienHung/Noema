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
- **概念是錨點**：概念本身沒有名稱，意思由連到它的詞決定。畫面上的名稱一律從詞來（`src/conceptLabel.ts`）：大字是學習語言的詞，小字是系統語言的詞；缺系統語言的詞時小字留空，不拿其他語言補，語言再多也只顯示這兩種。學習語言也沒有詞時，才依序用系統語言的詞、任何語言的詞、`gloss`。
- **翻譯只看直接連在同一個概念上的詞，不跨詞推導**：例如英文 you 同時連到「你」與「你們」兩個概念，從 kamu 經過 you 去找中文會找錯，所以不這樣做；沒有直接連著的翻譯就不顯示翻譯，讓使用者自己補（見下方「字卡與 SRS」）。
- **細微差異的處理**：只是語感、正式程度不同 → 同一個概念，寫在 Sense 的 `note`、`register`；意思範圍不同（把 A 換成 B 放進例句會錯）→ 拆成不同概念，用 `contrasts_with` 或共同的 `is_a` 上層連起來；某語言特有、沒有對應詞 → 自己一個概念，只有那個語言的詞。

## 學習路線（故事）

每個語言從零開始的學習流程，用**故事**串起來，不進概念圖譜：

```text
Story（故事，語言無關）
 └─ Chapter（章）
     └─ Episode（集）
         ├─ script：旁白與台詞（多語言）
         └─ lessons[lang]：這一集在該語言要學什麼（文法說明、表格、例句）
Symbol / Question ──episodeId──▶ Episode（只屬於一個語言）
```

- **同一個故事換學習語言就成立**：旁白與標題用系統語言顯示；台詞用學習語言顯示，系統語言的版本當翻譯。某個語言還沒有台詞時，顯示原文並提示。
- 每一集依語言學不同的東西：英文版第一章學 KK 音標、第二章學 be 動詞與時態；韓文版同一集學한글與이다。沒有該語言 `lessons` 的一集，在那個語言只能讀劇本。
- 故事要從零開始：第一章先學發音，台詞從短句開始；情節要連貫（伏筆、回收），不能只是隨意的情境。可以有多個故事，讓路線不無聊。
- 集的流程：讀劇本 → 看這一集的說明 → 練習（這一集的字母與題目）。集完成與否不另外存：集裡每個項目都有 ReviewState 就算練習過（`shared/roadmap.ts`）。前面有練習的集沒完成時，後面的集標成「鎖住」，但仍然可以讀、可以練。
- **Symbol**（字母與音標：韓文字母、注音符號、英文 KK 音標、印尼文的特殊拼法）沒有概念，語意只透過例詞選填，不連到圖譜。

## 共通規則

- **ID**：字串，符合 `ID_PATTERN`（英數字開頭，只含英數字、`.`、`_`、`-`，最多 128 字元）。ID 也是 Vault 的檔名。內容包建議用可讀的 slug（例：`concept.cooked_rice`、`lex.id.nasi`、`sense.id.nasi.meal`）；未提供時匯入會產生 UUID。
- **語言代碼**：BCP 47，必須在 `shared/languages.ts` 的語言註冊表中。目前為 `zh-Hant`、`en`、`id`、`ko`。
- **時間**：ISO 8601（`createdAt`、`updatedAt`、`lastReviewedAt`）；日期為 `YYYY-MM-DD`（`dueDate`）。
- **tags**：字串陣列，預設為空。

## 實體

| 實體 | 主要欄位 | 識別鍵 | 說明 |
| --- | --- | --- | --- |
| Concept | `id`、`gloss?`、`image?`、`tags`、時間戳 | `id` | 語言無關的錨點，意思由連到它的詞決定。`gloss` 是選填的編輯備註，任一語言皆可，不當作翻譯或定義。文法、詞綴、量詞等語言特有資訊**不放**這裡。 |
| ConceptRelation | `from`、`type`、`to` | `from:type:to`（對稱關係兩端排序） | 概念之間的關係，見下表。不能指向自己；`is_a`、`part_of` 不能形成循環。 |
| Lexeme | `id`、`lang`、`form`、`pronunciation?`、`langData?`、時間戳 | `id` | 某語言的一個詞或詞組。語言特有欄位放 `langData`（例：中文量詞 `{ "measureWord": "碗" }`、韓文漢字詞 `{ "hanja": "食事" }`）。`shared/languages.ts` 的 `LANG_DATA_LABELS` 列出的欄位會顯示在詞旁邊。至少要有一個詞義。 |
| Sense | `id`、`lexemeId`、`conceptId`、`definition?`、`definitionTranslations?`、`note?`、`register?`、`examples[]` | `id` | 詞義：詞與概念之間的一條邊，像字典裡的一個義項。`definition` 是這個詞在這個意思下的定義，用詞本身的語言寫（所以不用另外標語言）；`definitionTranslations` 是同一條定義用其他語言寫的版本，以語言代碼為鍵（例：`{ "zh-Hant": "燉肉或骨頭熬的湯" }`），選填，可以只有它、沒有 `definition`；語感、用法差異寫在 `note`；`register` 為 `formal` / `neutral` / `informal`。同一個詞不能連到同一個概念兩次。 |
| Story | `id`、`title`、`summary?`、`characters[]`、`chapters[]`、`tags` | `id` | 學習路線的故事。`title`、`summary` 與章、集的文字都是**多語言文字**（語言代碼 → 文字）。`characters` 是 `{ id, name }`；章是 `{ id, title, summary?, episodes[] }`；集是 `{ id, title, setting?, script[], lessons }`。`script` 的每一段是旁白 `{ type: "narration", text }` 或台詞 `{ type: "line", speaker, text }`，台詞裡要強調的文法用 `[[ ]]` 標起來。`lessons` 是「語言代碼 → `{ topic, summary?, blocks[] }`」，說明段落有 `text`、`tip`、`table`、`examples`。故事裡章與集的 ID 不能重複，台詞的 `speaker` 必須是角色之一。 |
| Symbol | `id`、`lang`、`symbol`、`group`、`readings`、`note?`、`examples[]`、`order`、`episodeId?`、`tags` | `id` | 發音單位。`group` 依語言自訂（基本子音、聲調…）；`readings` 是「標音方式 → 值」（例：`{ "rr": "g / k", "ipa": "/k/" }`，標籤見 `shared/languages.ts` 的 `READING_LABELS`）；`order` 是學習順序；例詞 `{ text, reading?, translations? }` 只是文字。同一個語言的 `symbol` 不能重複。`episodeId` 指向學習路線的集。 |
| Passage | `id`、`lang`、`title`、`body`（Markdown）、`conceptIds[]`、`tags` | `id` | 閱讀測驗文章。 |
| Question | `id`、`type`、`lang`、`systemLang?`、`instruction?`、`prompt`、`options?`、`answer?`、`explanation?`、`passageId?`、`episodeId?`、`conceptIds[]`、`difficulty?`（1–5）、`source`、`tags` | `id` | 見下方題型規則。`systemLang` 為選填的支援系統語言（未填表示不限）；與目前系統語言不一致時不出題。`instruction` 是作答說明（例：「改成過去式」）；`episodeId` 指向學習路線的集。 |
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
- `multi_select`：至少兩個不重複的 `options`，`answers`（陣列）至少一個且每個都必須是選項之一；可有多個正確答案（例：選出所有同義詞）。作答時全部選中且沒有多選才算對。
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
- Symbol 與 Question 的 `episodeId` 必須指到存在的集，而且那一集要有該項目語言的 `lessons`。集 ID 在所有故事之間也不能重複。

## 字卡與 SRS

- 複習與練習分成三個模式（頂層分頁維持「複習」不增不減，內部切換）：
  - **SM-2 單題複習（`ReviewView`，零 AI）**：混合單字卡、選擇題、填空題、句子改寫與字母，支援題型篩選器（全部／單字卡／選擇題／填空題／句子改寫／字母），**一題一題**依 SM-2 記憶排程複習；只記錄「複習中（`dueDate`）」與「已熟練（`mastered: true`）」，不另建排程任務。掛在 `passageId` 底下的閱讀題不進入此單題流。
  - **閱讀測驗（`ReadingView`，零 AI）**：以 `Passage` ＋ 所屬題組為單位一次作答與離線判分，結果存成 `PracticeSession`（`mode: 'reading'`、`score`），不進 SM-2 排程。
  - **實戰練習（`PracticeView`，LLM 輔助審核）**：涵蓋對話（`dialogue`）與翻譯（`translation`）練習，支援 Mode A（Prompt Bridge）與 Mode B/C（`/api/ai/practice-review`），將主題、作答與 LLM 評語存為 `PracticeSession`，不進 SM-2 排程。
  - **練習題規則**：屬於某一集的字母與題目要先在集練過才會進 SM-2 複習；填空題若有連回 `conceptIds`，會自動從圖譜補上該概念在目前系統語言下的定義（雙語模式另補翻譯詞）作為提示。若題目指定了 `systemLang`，只有目前系統語言一致時才會納入複習與練習。答對記「記得 4」、答錯記「忘了 1」。
  - **單字卡**：概念在學習語言裡有詞，就是一張卡，不另外存。進度依「概念 × 語言」記錄，所以同一個概念換一個學習語言是另一張卡。正面是學習語言的詞，附上第一個例句當語境（一詞多義時只看詞分不出意思）；背面是概念的局部視圖。
  - **鎖住（待補）**：單字卡一定要有**用系統語言寫的定義**：學習語言的詞義裡，至少一個要有系統語言的定義（和詞同語言時是 `definition`，否則是 `definitionTranslations[系統語言]`，見 `definitionIn`），否則這張卡鎖住，不進複習，字卡頁標出缺什麼並可以當場補上（`ContentGraph.missing`）。系統語言是使用者的母語，定義一律用它顯示；單語模式下就是學習語言本身的定義。換系統語言後，還沒有那個語言定義的卡會鎖住。鎖住是從資料算出來的，不另外存。概念還沒有學習語言的詞時還不是字卡，只出現在概念頁的「待補」。
  - **翻譯是選填**：只在雙語模式出現，是連在同一個概念上的系統語言的詞。缺了不鎖，只標成待填（`ContentGraph.needsTranslation`），可以「補翻譯」。單語模式沒有翻譯。
  - 同義詞、反義詞從圖推導，選填，有才顯示，跟語言設定無關。
  - 字母卡與題目卡不鎖：它們的背面是讀音、例詞與作答說明，本來就跟著內容包。
- SM-2（`shared/srs.ts`），只用這一種排程：評分 0–5，3 以上算記得；單字卡的四個按鈕為「忘了 1、困難 3、記得 4、簡單 5」。
  - 記得：間隔依 1 天 → 6 天 → `round(間隔 × ease)` 成長，`repetitions + 1`。
  - 忘記：`repetitions` 歸零，間隔 1 天。
  - ease 每次依評分調整，初始 2.5，最低 1.3。
  - 沒有 ReviewState 的項目視為今天到期。
- **已熟練**：複習後下次間隔超過 365 天（`GRADUATION_DAYS`）時，不自動拿掉，而是問使用者要不要標成已熟練。標了就不再進複習；選「繼續複習」就照 SM-2 繼續，只是隔很久。「字卡」頁也能手動勾選；取消已熟練時選**接續原本進度**（保留排程）或**重新計算**（從頭開始、今天到期）。
- SM-2 之外的閱讀題組與對話／翻譯紀錄另外存成 `PracticeSession`（`progress/practice-sessions.json`），不進 SM-2 排程。

## 使用者設定

存在瀏覽器 localStorage（`src/settings.ts`），不進 Vault、不進匯出檔：

- `systemLang`（系統語言）：使用者的母語，翻譯、定義與介面用的語言。目前介面文字只有中文，系統語言決定翻譯與定義用哪個語言顯示。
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

進度檔另外一種格式：`{ "format": "noema-progress", "version": 1, "reviewStates": [], "practiceSessions": [] }`（舊版匯入檔省略 `practiceSessions` 時預設為空陣列）。

規則：

- 內容檔不得含 ReviewState、設定或 API Key。
- 各陣列都可省略。Concept、Lexeme 省略的時間戳，Concept、Lexeme、Sense、Symbol、Story、Passage、Question 省略的 `id`，Question 省略的 `source`，會在匯入時補上。
- 匯入流程（`shared/exchange.ts`），任何一步失敗都不寫入：
  1. 驗證整份檔案；錯誤以「`senses[3].conceptId` + 訊息」回報。
  2. 檢查同一份檔案內識別鍵沒有重複。
  3. 以識別鍵與既有資料合併：新的加入；內容相同（忽略時間戳）的略過；不同的列為衝突。衝突依使用者選擇（`existing` / `incoming`）處理，預設保留既有。
  4. 對合併結果做參照完整性檢查。
  5. 寫入 Vault。

- 附帶的內容包：`content/*.json` 是主題內容包；`content/stories/<storyId>.json` 是故事；`content/languages/<lang>/course.json` 是該語言的字母與題目（指向故事的集）。「內容」分頁列出主題內容包與各語言的學習路線，加入學習路線時連同所有故事一起匯入；使用者按下才匯入，不自動寫進 Vault。
- 匯出可依標籤與語言篩選（Symbol 依自己的 `lang` 與 `tags`）：被選中的題目與文章參照到的概念一併帶上；只帶出連到這些概念的詞義與詞；被選中的字母與題目所屬的故事也帶上，讓匯出檔自足。
- `version` 改變時，匯入器要能讀舊版本，或明確拒絕並說明原因。
