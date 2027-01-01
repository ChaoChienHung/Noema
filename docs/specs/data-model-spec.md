# 資料模型規格（Data Model Spec）

精確定義以 `shared/model.ts` 的 zod schema 為準；本文件說明各實體的用途與規則。修改欄位或交換格式前要先詢問（見 `AGENTS.md`）。怎麼切意思、什麼時候連哪種關係見 [sense-modeling-guide.md](../guide/sense-modeling-guide.md)；為什麼拿掉 Concept 見 [sense-centric-model-design.md](../design/sense-centric-model-design.md)。

## 知識圖譜

```text
Lexeme（某語言的詞）──▶ Sense（詞義：一個定義，一張單字卡）
Sense ──SenseRelation（synonym、antonym、contrast、family）── Sense
```

- **詞義是圖的節點**：一個詞有一到多個詞義（一詞多義），每個詞義是一張單字卡。關係連在詞義之間，不連在詞上，所以 rice（煮熟的飯）的同義詞不會混進 rice（稻子）。
- **關係都是雙向、存一次**：存的時候兩端排序（`normalizeRelation`），兩邊的詞都看得到。**不遞移**：A≈B、B≈C 不代表 A≈C，要的話自己連，或從「推薦」一鍵連上。
- **翻譯就是跨語言的 synonym**：沒有另外的翻譯欄位。畫面依兩端語言把關係分成五組（`RelationKind`，`shared/graph.ts`；畫面順序是翻譯、同義、反義、同詞族、容易混淆）：
  - 同義（`synonym`，同語言）
  - 翻譯（`synonym`，跨語言）
  - 反義（`antonym`，只能同語言）
  - 容易混淆（`contrast`，只能同語言）
  - 同詞族（`family`，只能同語言；2026-12-19）
- **一個詞檔只放一個詞**：「揭穿、駁斥（迷思／假說）」這種把好幾個意思寫在一起的，要拆成「揭穿」「駁斥」兩個詞，各自連成翻譯。`shared/splitForms.ts` 在交換格式每次寫入前自動拆：在最外層的 `、`、`；`、`;`、`／` 切開；要拆的詞或沒有定義的詞（純翻譯）去掉括號說明（「適應（新環境、氣候）」→「適應」），不另外留註記：限定語寫在學習語言那個詞義的定義或 `note`。第一個部分沿用原本的詞與詞義 ID（進度跟著走），其他部分併進同寫法的詞或建新詞，連到原詞義的關係改連到每一個部分。
- **系統語言的詞也是卡**：使用者新增的系統語言詞和其他詞一樣是卡。新增別的詞時順帶出現的翻譯詞（例：rusa 的翻譯「鹿」）是**未註冊的詞**：圖與推薦照常用，但不放卡庫；新增同拼法的詞（註冊）時，連到它的關係自動接過去（[vault-spec.md](vault-spec.md)〈未註冊的詞〉）。
- **翻譯只看直接連著的詞義，不跨詞推導**：例如英文 you 有「你」與「你們」兩個意思，從 kamu 經過 you 去找中文會找錯，所以不這樣做。沒有直接連著的翻譯就不顯示，讓使用者自己補（見下方「字卡與複習排程」）。
- **推薦單字**：從已有的關係往外走一步（`ContentGraph.recommend`），只當建議、點了才連上：
  - 同義：同義的同義。
  - 反義：反義的同義、同義的反義。
  - 翻譯：同義的翻譯、翻譯的同義。
  - 容易混淆不推薦：它是兩個詞之間的事（多半是拼法像），不會跟著同義詞傳下去。
  - 同詞族不推薦：它看詞形，同義詞的派生詞不一定是這個詞的派生詞。
  - 待確認的詞（[vault-spec.md](vault-spec.md)〈未註冊的詞〉）不推薦，也不當中間詞：還不知道是哪個意思。
  - 按證據排序（2026-12-17）：候選經過幾個不同的中間詞走得到就是幾分。中間詞有兩個以上時只列至少兩分的，只有一個中間詞時一分也列；同分照寫法排，每組最多 5 個（`RECOMMEND_LIMIT`）。
- 畫面只顯示局部圖：以某個詞義為中心、往外一層，不建整體圖。
- **細微差異的處理**：只是語感、正式程度不同 → 寫在 Sense 的 `note`、`register`，照樣連 synonym；意思範圍不同（把 A 換成 B 放進例句會錯）→ 不連 synonym，改連 `contrast`。

## 文法點

一個文法點（GrammarPoint）屬於一個語言，有名稱、說明和學習順序，不進詞義圖譜，放在「篇章」。

- **說明寫給外語學習者看，用系統語言**（作者 2026-12-31）：`lessons` 以系統語言為鍵；沒有目前系統語言的版本時顯示英文的，再沒有就顯示有的那一份，並註明（`shared/grammar.ts`）。
- 練習題是一般題目，用 `links` 連到文法點；文法點有自己的複習進度，規則見 [sense-review-spec.md](sense-review-spec.md)〈文法點〉。
- 故事的集目前仍有自己的 `lessons`；故事重寫時改成引用文法點，不再各存一份。
- **一課只教一個觀念，寫給完全沒學過的人看**（作者 2027-01-01）：依序是「什麼時候用」（情境）、「怎麼說」、「容易混淆」、「小提醒」。先給情境和句子，再說規則；文法術語第一次出現時用白話解釋。不規則變化只列幾個常見的例外，不列全部。每一課至少 6 題，題目只考這一課，並盡量附上情境。
- 目前只有英文（17 個文法點，說明只有中文版），在 `content/languages/en/course.json`。

## 篇章（故事）

每個語言從零開始的學習流程，用**故事**串起來，不進詞義圖譜：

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
- **Symbol**（字母與音標：韓文字母、注音符號、英文 KK 音標、印尼文的特殊拼法）不是詞義，語意只透過例詞選填，不連到圖譜。

## 共通規則

- **ID**：字串，符合 `ID_PATTERN`（英數字開頭，只含英數字、`.`、`_`、`-`，最多 128 字元）。ID 也是 Vault 的檔名。內容包建議用可讀的 slug（例：`lex.id.nasi`、`sense.id.nasi.meal`）；未提供時匯入會產生 UUID。
- **語言代碼**：BCP 47，必須在 `shared/languages.ts` 的語言註冊表中。目前為 `zh-Hant`、`en`、`id`、`ko`。
- **時間**：ISO 8601（`createdAt`、`updatedAt`、`lastReviewedAt`）；日期為 `YYYY-MM-DD`（`dueDate`）。
- **tags**：字串陣列，預設為空。使用者自己建立的群組（例：GRE、國文），一個項目可以有好幾個；舊資料殘留的 `manual`、`ai-made` 以及系統記錄用的模式與語言名稱（`shared/tags.ts` 的 `AUTO_TAGS`）畫面與篩選不顯示，新建立的卡不再寫入 `manual`／`ai-made`（來源統一記在 `source`）。詞的使用者標籤標在**詞義**（一張卡）上，舊檔寫在詞上的使用者標籤，讀入時下放到該詞的每個詞義（`exchangeFileSchema`、`lexemeFileSchema` 的 preprocess）。詞檔裡沒有標籤的詞義不寫 `tags`。

## 實體

| 實體 | 主要欄位 | 識別鍵 | 說明 |
| --- | --- | --- | --- |
| Lexeme | `id`、`lang`、`form`、`etymology?`、`langData?`、`tags`、時間戳 | `id` | 某語言的一個詞或詞組。`etymology` 是詞根／詞源（選填）。語言特有欄位放 `langData`（例：中文量詞 `{ "measureWord": "碗" }`、韓文漢字詞 `{ "hanja": "食事" }`）。`shared/languages.ts` 的 `LANG_DATA_LABELS` 列出的欄位會顯示在詞旁邊。至少要有一個詞義。舊檔若在詞條上留有 `pronunciation`，讀入時自動下放到該詞未標讀音的詞義。 |
| Sense | `id`、`lexemeId`、`definition?`、`definitionTranslations?`、`note?`、`noteTranslations?`、`partOfSpeech?`、`pronunciation?`、`register?`、`collocations?`、`examples[]`、`source` | `id` | 詞義：字典裡的一個義項，也是一張單字卡。`definition` 是這個詞在這個意思下的定義，用詞本身的語言寫（所以不用另外標語言）；`definitionTranslations` 是同一條定義用其他語言寫的版本，以語言代碼為鍵（例：`{ "zh-Hant": "燉肉或骨頭熬的湯" }`），選填，可以只有它、沒有 `definition`；語感、用法差異寫在用法說明：`note` 是原文（詞本身的語言），`noteTranslations` 是其他語言的版本（和 `definitionTranslations` 同形），畫面只顯示系統語言那一份（`noteIn`）；`partOfSpeech` 是這個意思的詞性（`PARTS_OF_SPEECH`：`noun`、`verb`、`adjective`、`adverb`… `classifier` 量詞、`idiom` 成語），記在詞義上，因為同一個詞的不同意思可以是不同詞性，不寫進定義文字（作者決定，2026-12-17）；`pronunciation` 是這個意思的讀音（作者決定收斂至詞義，2026-12-17，讓破音字與多讀法詞自然對應到義項，列表於各意思同音時由 `sharedPronunciation` 精簡顯示）；`collocations` 是選填的常見搭配詞陣列（純短片語 `string[]`，不另建字卡也不帶翻譯，會帶入 AI 填寫、AI 新增與 AI 出題 Prompt）；詞性、讀音、`register` 都是選填；`register`（語體）為 `formal` / `neutral` / `informal`；`source` 是這個詞義怎麼來的（`manual` 自己加、`ai` AI 產生、`import` 內容包或匯入），卡庫的「已鎖定」可以依它篩出 AI 推薦的。 |
| SenseRelation | `from`、`type`、`to` | `from:type:to`（兩端排序） | 詞義之間的關係，見下表。不能指向自己。 |
| Story | `id`、`title`、`summary?`、`characters[]`、`chapters[]`、`tags` | `id` | 篇章的故事。`title`、`summary` 與章、集的文字都是**多語言文字**（語言代碼 → 文字）。`characters` 是 `{ id, name }`；章是 `{ id, title, summary?, episodes[] }`；集是 `{ id, title, setting?, script[], lessons }`。`script` 的每一段是旁白 `{ type: "narration", text }` 或台詞 `{ type: "line", speaker, text }`，台詞裡要強調的文法用 `[[ ]]` 標起來。`lessons` 是「語言代碼 → `{ topic, summary?, blocks[] }`」，說明段落有 `text`、`tip`、`table`、`examples`。故事裡章與集的 ID 不能重複，台詞的 `speaker` 必須是角色之一。 |
| Symbol | `id`、`lang`、`symbol`、`group`、`readings`、`note?`、`examples[]`、`order`、`episodeId?`、`tags` | `id` | 發音單位。`group` 依語言自訂（基本子音、聲調…）；`readings` 是「標音方式 → 值」（例：`{ "rr": "g / k", "ipa": "/k/" }`，標籤見 `shared/languages.ts` 的 `READING_LABELS`）；`order` 是學習順序；例詞 `{ text, reading?, translations? }` 只是文字。同一個語言的 `symbol` 不能重複。`episodeId` 指向篇章的集。 |
| Passage | `id`、`lang`、`title`、`body`（Markdown）、`senseIds[]`、`tags` | `id` | 閱讀測驗文章。 |
| GrammarPoint | `id`、`lang`、`name`、`summary?`、`lessons`、`order`、`tags` | `id` | 文法點。`name`、`summary` 是多語言文字；`lessons` 是系統語言 → 說明段落（文字、表格、例句、提醒，格式和集的說明相同），至少一種語言。 | |
| Question | `id`、`type`、`lang`、`systemLang?`、`instruction?`、`hint?`、`prompt`、`options?`、`answer?`、`explanation?`、`passageId?`、`episodeId?`、`links[]`（在考什麼，見 [question-link-spec.md](question-link-spec.md)）、`testedWords[]?`、`difficulty?`（1–5）、`source`、`tags` | `id` | 見下方題型規則。`instruction`（作答說明，例：「改成過去式」）、`hint`、`explanation` 是**系統語言的說明文字**，以語言代碼為鍵（`{ "zh-Hant": "…" }`），和詞義的 `definitionTranslations` 一樣；`episodeId` 指向篇章的集。`testedWords` 是重點單字，見〈題目更新單字〉。 | |
| ReviewState | `itemType`（`sense` / `symbol` / `question`）、`itemId`、`stability?`、`difficulty?`（FSRS 記憶狀態，第一次評分後才有）、`intervalDays`、`reps`、`dueDate`、`lastReviewedAt?`、`archived?` | `itemType:itemId` | 個人複習進度（FSRS），和內容分開存放。`archived` 為手動封存：不進複習，排程保留。舊格式（SM-2 的 `easeFactor`、`repetitions`、`mastered`、`locked`）讀進來時自動換算。 |

詞義關係（全部對稱，存一次、兩邊都看得到）：

| `type` | 語言 | 意思 |
| --- | --- | --- |
| `synonym` | 同語言是同義；跨語言是翻譯 | 同一個意思（big ↔ large；big ↔ 大） |
| `antonym` | 只能同語言 | 反義（big ↔ small） |
| `contrast` | 只能同語言 | 容易混淆、需要對照（大 ↔ 多） |
| `family` | 只能同語言 | 同詞族：派生或同詞根的詞，連在對應的意思上（liable「依法須負責」↔ liability；悲 ↔ 悲傷）。拼寫變體（color／colour）與詞形變化（run／ran）不算。和其他關係一樣不遞移：只顯示直接連著的詞，不推算整個詞族 |

例句：`{ text, translations? }`，`translations` 以語言代碼為鍵（例：`{ "zh-Hant": "我吃炒飯。", "en": "I'm eating fried rice." }`），依使用者的系統語言顯示。

題型規則：

- **每樣內容都屬於某個系統語言，但畫面上不顯示**（作者決定，2026-12-19）：系統語言決定哪些系統語言的使用者看得到它，所以新加的卡、題目、閱讀練習都要帶著系統語言；只是它不顯示在卡片或題目上。卡片靠系統語言的定義；題目靠下面以語言為鍵的說明文字——閱讀出題、克漏字、句子重組沒有作答說明時補上目前系統語言的作答說明（`withSystemInstruction`），選擇、多選、填空畫面上仍顯示統一的說明；文章沒有自己的系統語言欄位，有這個系統語言看得到的題目才顯示（`passageVisibleIn`）。
- **說明文字跟著系統語言**（作者決定，2026-12-16；`shared/questionText.ts`）：畫面只顯示目前系統語言的版本。題目有寫說明文字、但沒有目前系統語言的版本時，和缺定義的卡一樣是**已鎖定**：不出題，題庫標「已鎖定」並提示缺少哪種語言的說明。沒有任何說明文字的題目不受系統語言影響。AI 出題與手動表單寫的是字串，解析時存成目前系統語言的版本（`localizeQuestion`）。舊格式是字串，語言看 `systemLang`（沒填就是不限）；`tools/migrate-question-text.ts` 把它們搬成以語言為鍵並拿掉 `systemLang`（先在複本上跑）。
- **填空題的提示不洩漏答案**：填空題上方的提示由連到的卡的系統語言翻譯與定義組成；裡面出現空格可接受的寫法或詞本身時遮成「＿＿」（`maskAnswers`）。

- **作答說明統一**：選擇、多選、填空的作答說明由題型決定（`shared/exercise.ts` 的 `DEFAULT_INSTRUCTION`），不看題目的 `instruction`；只有改寫題用自己的 `instruction`。這題在考什麼的補充（詞性、搭配、語境）寫在 `hint`，作答時按「提示」才顯示（對完答案不再顯示），不能直接說出答案。舊題目把這些寫在 `instruction` 的，有「」或（）的當提示顯示（`questionHint`），其他（例：「填入適當的詞」）省略。
- `mcq`：至少兩個 `options`（不必是四個），`answer` 必須是其中之一。
- `multi_select`：至少兩個不重複的 `options`，`answers`（陣列）至少一個且每個都必須是選項之一；可有多個正確答案（例：選出所有同義詞）。作答時全部選中且沒有多選才算對。
- `fill_in_blank`：`prompt` 至少有一個 `{{答案}}` 空格；可接受多種寫法時用 `|` 分隔，第一個是標準答案（例：`{{is not|isn't}}`）。
- `transform`（句子改寫）：`prompt` 是原句，`instruction` 說要怎麼改，`answer` 必填，用 `|` 分隔可接受的寫法。
- 對答案時忽略大小寫、多餘空白、彎引號與句尾標點（`shared/exercise.ts`）。
- `source`：`manual`、`ai` 或 `import`；匯入時未提供則補 `import`。

範例：英文 rice 的三個詞義各自連到別的語言

| 詞義 | 中文 | 印尼文 | 韓文 |
| --- | --- | --- | --- |
| rice ①（米粒） | 米 | beras | 쌀 |
| rice ②（煮熟的飯） | 飯 | nasi | 밥 |
| rice ③（稻子） | 稻 | padi | 벼 |

另外「飯」、「nasi」、「밥」還有「一餐」的詞義（吃飯 / makan nasi / 밥 먹다），和 meal、식사（食事）互為同義或翻譯。完整範例見 `content/sample-food.json`。

## 參照完整性

在合併後的整體資料上檢查（`checkReferences`）：

- SenseRelation 的兩端必須存在；`antonym`、`contrast`、`family` 的兩端必須是同一個語言（`SAME_LANG_RELATIONS`）。
- Sense 的 `lexemeId` 必須存在。
- 每個 Lexeme 至少要有一個 Sense。
- Passage 的 `senseIds` 與 Question 的 `links` 指到的意思、文章、文法點必須存在，文法點還要和題目同一個語言；Question 的 `passageId` 必須存在。
- Symbol 與 Question 的 `episodeId` 必須指到存在的集，而且那一集要有該項目語言的 `lessons`。集 ID 在所有故事之間也不能重複。

## 合併同一個詞的兩個意思

作者 2026-12-19 定案；`shared/mergeSenses.ts`、`POST /api/senses/merge`（畫面見 [ui-design-spec.md](ui-design-spec.md)〈卡庫〉）。在要拿掉的意思上選要留下的意思（只能是同一個詞的其他意思）：

- **留下的意思**保留自己的 ID、複習進度與單值欄位（`definition`、`note`、`pronunciation`、`partOfSpeech`、`register`）；留下那邊是空的欄位才用拿掉那邊的值。`definitionTranslations`、`noteTranslations` 以語言為單位補：留下那邊沒有的語言才補上。
- **合併並去重**：`collocations`、`tags`（字串相同算重複）、`examples`（`text` 相同算同一句，只補上留下那邊沒有的翻譯語言）；留下那邊的排在前面。
- **關係**改指向留下的意思，兩端排序後去重，變成自己連自己的拿掉。
- **參照**：題目的 `links` 與文章、練習紀錄的 `senseIds` 改指向留下的意思（同一筆裡不重複）。拿掉的意思的 ReviewState 刪掉；這個詞的檢查回報裡指向拿掉的意思的建議刪掉（欄位與例句位置已對不上），回報刪光就刪檔。
- 先 `dryRun` 回傳影響（補了哪些欄位、帶過去幾條關係／搭配詞／例句／標籤、改指幾題題目與文章、刪掉幾筆進度與檢查建議），確認後才寫入；寫入前一樣做參照檢查，失敗就不寫入。跨詞合併（意思原封不動搬到另一個詞）見 `shared/mergeLexemes.ts`。

## 字卡與複習排程

- 複習與練習分成三個模式，各是側欄的一個分頁（複習、閱讀、實戰）：
  - **單題複習（`ReviewView`，零 AI）**：混合單字卡、選擇題、填空題、句子改寫與字母，支援題型篩選器（全部／單字卡／選擇題／填空題／句子改寫／字母），**一題一題**依 FSRS 記憶排程複習，不另建排程任務。掛在 `passageId` 底下的閱讀題不進入此單題流。
  - **閱讀（`ReadingView`）**：先選模式卡（閱讀測驗、克漏字、句子重組），再選題庫練習（零 AI）、即時練習（Prompt Bridge 出一組直接作答，交卷看報告再勾選要存哪些題；即時練習與新增練習題的 AI 生成都能挑「想用到的詞」寫進 Prompt，選項是複習中的卡在前、還沒到下次複習日的往後排，再依熟練度（閱讀）由低到高，沒有進度與封存的在最後，`src/wordTargets.ts`）或新增練習題（文章一組卡：新文章或既有文章；題目一組卡：每題自己選題型，可以一直加；也可以用 AI 填表單）。一組題目一起作答與離線判分，結果存成 `PracticeSession`（`mode: 'reading'`、`score`）；題組本身不進複習排程、不另記熟練度，而是第一次交卷時把每題的對錯回饋到題目連到的詞義（規則見下面〈題目更新單字〉；`questionChanges` → `/api/practice/apply`）。三種模式都不加新題型（`shared/readingBridge.ts`）：
    - **閱讀測驗**：`Passage` ＋ 掛在它底下的題目（選擇、多選、填空、簡答＝`transform`）。
    - **克漏字**：標了 `cloze` 的 `Passage`（內文把空格顯示成＿＿）＋一題 `fill_in_blank`（題幹是含 `{{答案}}` 的全文）。這題的 `options` 是詞庫：每格的標準答案加上選填的誘餌詞（`clozePool`），作答時顯示在文章上方，點詞就填進空格。
    - **句子重組**：標了 `sentence-building` 的 `transform` 題，不掛文章；`prompt` 是情境，`answer` 是用 `/` 切好詞塊的句子，其他排法用 `|`（`buildingChunks`）。作答是點詞塊排順序，複習頁也一樣。`cloze`、`sentence-building` 是系統標籤，不顯示成標籤。
  - **實戰練習（`PracticeView`）**：對話（`dialogue`，多輪）與翻譯（`translation`）練習，用外部 LLM 練完後貼回回饋，更新讀、說的熟練度並存成 `PracticeSession`（[ai-provider-spec.md](ai-provider-spec.md)〈實戰練習〉）。
  - **練習題規則**：字母是另一種單字卡，用同一套狀態（`symbolCardState`，沒有缺資料）：只有複習中的字母進複習，沒有進度的字母是封存，在「內容」的字母與題目卡加入複習（在篇章的集裡練過也會有進度）。屬於某一集的題目要先在集練過才會進複習；題目沒有進度也會出（還沒學），手動封存的不出；填空題若有連到意思，會自動從圖譜補上該詞義在目前系統語言下的定義（雙語模式另補翻譯詞）作為提示。若題目指定了 `systemLang`，只有目前系統語言一致時才會納入複習與練習。答對記「記得 3」、答錯記「忘了 1」。
  - **題目更新單字**（作者 2026-12-27，2026-12-29 改）：連到意思的題目沒有自己的排程與熟練度，作答只更新 `links` 連到的詞義；沒連到意思的題目照自己的進度。抽題、封存與舊進度的轉換見 [sense-review-spec.md](sense-review-spec.md)。單題複習、篇章、卡片上的相關題目與閱讀共用 `shared/practiceFeedback.ts` 的 `questionChanges`：
    - **評分**：自己寫出來的（填空、改寫、簡答）答對＝記得；從選項、詞庫或詞塊挑的（選擇、多選、克漏字、句子重組）答對＝困難，因為可能是猜對；答錯＝忘了。
    - **一題一個詞義**：出題時只連答案在考的那個詞。舊題目連到好幾個時一起更新。克漏字例外：一題有很多格，每個詞只看答案是它的格子（`blankSenseResults`，用詞形比對），對不到格子的詞整題全對才算答對，否則不算。
    - **重點單字 `testedWords`**（作者 2026-12-27）：答案在考的字，寫原形（答案 `went` 寫 `go`），不必在卡庫裡，也不會自動建卡。AI 只標字、不標意思；解析題目時由 `shared/testedWords.ts` 比對語言與拼法，卡庫裡**剛好一個意思**才加進 `links`，好幾個意思或不在卡庫就只用在統計、不更新熟練度。題目已指定詞義時可省略，統計會從詞義取得字。欄位選填，舊題目與舊匯出檔照常可用；考過的字之後才第一次加入卡庫時，`/api/import` 用同一條規則把既有題目連過去；原本就在卡庫的字不會重連，使用者拿掉的連結不會被加回來。
    - **下次複習日決定能不能更新**（`shared/srs.ts` 的 `reviewIfDue`，字卡、題目與實戰的「讀」都一樣）：到期才照評分更新；還沒到期時答對不更新，答錯照樣評分，而且下次複習日只會提前。還沒到期就答對的題目只寫一筆複習紀錄（作者 2026-12-27：統計要算進去，熟練度不變）；字卡與字母沒改到排程的評分不寫紀錄。說的熟練度沒有排程，不受影響。
    - 封存或沒有進度的詞義照樣更新熟練度，但維持封存。
    - `POST /api/review` 評分題目時，題目與單字在同一次寫入更新；複習紀錄只記題目那一筆。連結題自己的 ReviewState 只更新 `lastReviewedAt`。
  - **一個意思一天只考一次**：意思到期時，從單字卡和連到它的題目抽最久沒做的一個，和字母、沒連到意思的題目交錯出（`buildQueue`，規則見 [sense-review-spec.md](sense-review-spec.md)）。
  - **卡庫的三個狀態**（`shared/cardState.ts` 的 `senseCardState`，從進度與內容推導、不另外存；作者 2026-12-17 決定：「就緒」改叫封存並和「鎖回去」合併，「已熟練」改成熟練度的一階）：每個詞義都是卡庫裡的一張卡，翻譯詞、AI 產生的詞、內容包的詞也是。
    - **已鎖定**：缺系統語言定義，不能用。補齊後回到原本的狀態；有進度的（複習中的卡缺資料時進度凍結）補齊後接著原本的排程（逾期照算）。補資料時勾「補上後開始複習」就直接加入複習。
    - **封存**：還沒有進度（資料齊、還沒加入複習），或進度有 `archived`（手動封存，排程保留）。可以用（卡庫看得到、能連關係），但不排程。「加入複習」：沒有進度的建立今天到期的進度，手動封存的拿掉旗標、接著原本的排程。卡庫可以一次加入或封存很多張（`POST /api/progress/start`、`POST /api/progress/archive`）。
    - **複習中**：其他，照 FSRS 排程；只有複習中的卡進複習佇列（`buildQueue`）。
    - **熟練度與已熟練**：熟練度 0–6 從 FSRS 的穩定度換算（`masteryOf`，規則見 [fsrs-spec.md](fsrs-spec.md)），只是標記；6 是**已熟練**，照樣每 180 天複習一次，不會畢業。卡庫與內容頁可以篩選已熟練。這是**讀的熟練度**。
    - **說的熟練度**（`ReviewState.speaking`，1–6，沒有＝0；2026-12-19）：由實戰練習的回饋調整，也可以在卡片的狀態列手動改（`POST /api/progress/speaking`，讀的進度與排程不動，沒進度的卡新增一筆封存的進度）；只是標記、不影響排程；複習評分與手動調整讀的熟練度都會保留它。實戰選詞依說的熟練度由低到高排。卡庫有讀、說兩個熟練度篩選（放在篩選的第二列），兩個都要符合。之後可能再加聽、寫。
    - **預設**：「新增單字」主要的詞預設加入複習（表單勾選框「加入後開始複習」）；有定義、沒進度的（AI 新增沒勾「今天開始複習」、內容包）是封存；翻譯詞、關係另一端新建的詞沒有定義，是已鎖定。
  - **單字卡**：每個詞義就是一張卡，不另外存。進度依詞義記錄（`sense:<senseId>`）。正面是學習語言的詞（一詞多義時帶 ①②），附上這個詞義的第一個例句當語境；背面是這個詞義的定義組（定義、例句、關係與局部圖）。
  - **缺資料**：單字卡一定要有**用系統語言寫的定義**（和詞同語言時是 `definition`，否則是 `definitionTranslations[系統語言]`，見 `definitionIn`），否則這張卡是已鎖定（缺資料），不進複習，卡庫標出缺什麼並可以當場補上（`ContentGraph.missing`）。系統語言是使用者的母語，定義一律用它顯示；單語模式下就是學習語言本身的定義。換系統語言後，還沒有那個語言定義的卡會鎖住；其中已加入複習的張數由複習頁提示（`ReviewQueue.lockedWords`），全部鎖住時附上去卡庫補定義的入口。鎖住是從資料算出來的，不另外存。AI 產生的同義、反義詞若還不在 Vault，就新增一個沒有定義的詞義（`source: ai`），所以一開始就是已鎖定的卡；卡庫的「已鎖定」都是缺資料（AI 產生的詞、翻譯詞常常是這種）。
  - **翻譯是選填**：只在雙語模式出現，是用 `synonym` 直接連著的系統語言詞義。缺了不鎖，只標成待填（`ContentGraph.needsTranslation`），可以「補翻譯」。單語模式沒有翻譯。
  - 同義、反義、同詞族、容易混淆都是選填，有才顯示；只連同語言的卡（跨語言一律是翻譯）。
  - **單語或雙語看每張卡**：卡片語言（詞的 `lang`）和系統語言相同時，這張卡不顯示翻譯與例句翻譯，用法說明是 `note`；不同時翻譯只顯示連到系統語言詞的，例句翻譯、用法說明只顯示系統語言那一份。其他語言的版本放著不顯示。
  - **新增與編輯單字卡**：先選卡片語言；系統語言定義必填，卡片語言不同時多一個選填的原文定義；例句一定是原文、選填。完整欄位表與由來見 [card-language-design.md](../design/card-language-design.md)〈新增卡片〉。
  - 字母卡與題目卡不鎖：它們的背面是讀音、例詞與作答說明，本來就跟著內容包。
- FSRS-5（`shared/fsrs.ts` 公式、`shared/srs.ts` 排程），只用這一種排程；公式、參數與和 Mentorion 共用的測試資料見 [fsrs-spec.md](fsrs-spec.md)（作者決定，2026-12-17，取代 SM-2）。
  - 評分四級：忘了 1、困難 2、記得 3、簡單 4；單字卡四個按鈕，練習題答對 3、答錯 1。
  - 每張卡記穩定度與難度；下次間隔排在「還記得的機率降到 90%」的那天，最長 180 天。一直按記得大約是 3 → 11 → 35 → 101 → 180 天。
  - `reps` 是評分過幾次（忘了也算一次）。沒有 ReviewState 的項目視為今天到期。
  - **下次複習的基準日**（使用者設定 `reviewAnchor`，隨 `/api/review` 送出）：下次到期日 = 基準日 + 新間隔。`scheduled`（預設，原訂排程日）用原本的到期日——逾期很久才複習，下次不會被往後推，算出來不晚於今天時改成明天；`actual`（實際複習日）用今天。第一次複習與提前複習一律用今天。封存或鎖住期間不平移排程，回到複習後照常逾期；FSRS 用實際經過的天數算記憶。
- **同詞錯開**：一詞多義時，同一個詞一天只出一張單字卡。今天已經複習過其中一個意思，其他意思延到明天；好幾個意思同時到期時，先出最早到期的那個。不改排程，只是當天不列進複習（`buildQueue`），複習頁顯示延後的張數。這條只管單字卡，連到那個意思的題目照出。
- **已熟練**：熟練度升到 6 時複習頁提示一下（`ReviewView`），卡片照樣留在複習裡。不想再複習就封存（卡庫的單字卡、內容頁的字母與題目卡都可以），取消封存接著原本的進度。
- **舊的 SM-2 進度**：讀進來時自動換算（`reviewStateSchema` 的前處理）：目前間隔當穩定度、難易係數換成難度，`locked` 變 `archived`，`mastered` 拿掉（變成熟練度），間隔超過 180 天的到期日改成上次複習後 180 天；下次寫進度檔時就是新格式。舊的評分紀錄 `rating`（0–5）讀進來時換成 `grade`（1–4）。換算規則見 [fsrs-spec.md](fsrs-spec.md)。
- 閱讀題組與對話／翻譯紀錄另外存成 `PracticeSession`（`progress/practice-sessions.json`），不進複習排程。

## 使用者設定

存在瀏覽器 localStorage（`src/settings.ts`），不進 Vault、不進匯出檔：

- `systemLang`（系統語言）：使用者的母語，翻譯、定義與介面用的語言。目前介面文字只有中文，系統語言決定翻譯與定義用哪個語言顯示。
- 沒有全域的「學習語言」：可以同時學好幾個語言（見 [card-library-design.md](../design/card-library-design.md)〈同時學多個語言〉）。單語或雙語看每張卡的語言（見〈字卡與複習排程〉）。
- `langs`：語言篩選（多選），複習、閱讀的題庫練習、卡庫、內容共用。沒存是「全部有內容的語言」（之後新加的語言也算在內），空陣列是一個都沒選；只有一個語言有內容時不顯示篩選。
- `reviewTypes`：複習的題型篩選（多選），沒存是全部題型。
- `lastLang`：只能選一個語言的工作（新增單字、補充用法與例句、出題、新增閱讀文章、實戰練習、篇章）預設的語言：語言篩選只選一個語言時用它，否則用上次選的。舊設定的 `learnLang`、`cardLang` 讀進來時當成上次選的語言。
- `reviewAnchor`：下次複習的基準日，`scheduled`（原訂排程日，預設）或 `actual`（實際複習日）。
- `libraryView`：卡庫清單的樣子，`grid`（卡片格，預設）或 `list`（列表）。
- 規則在 `src/settings.ts` 與 `src/langs.ts`，測試在 `tests/langs.test.ts`。

## Exchange Format

匯入/匯出、AI 產生與 Prompt Bridge 貼回共用的 JSON 格式。

```json
{
  "format": "noema",
  "version": 4,
  "exportedAt": "2026-12-15T00:00:00.000Z",
  "lexemes": [], "senses": [], "relations": [], "symbols": [], "grammar": [],
  "stories": [], "passages": [], "questions": []
}
```

進度檔另外一種格式：`{ "format": "noema-progress", "version": 1, "reviewStates": [], "practiceSessions": [] }`（舊版匯入檔省略 `practiceSessions` 時預設為空陣列）。

逐次複習紀錄由 `reviewLogEntrySchema` 定義：本機日期、項目種類與 ID、評分 `grade`（1–4；舊紀錄的 `rating` 0–5 讀進來時換算）和是否首次複習；保存在 Vault 的 `progress/review-log.jsonl`，不含於目前進度匯出格式。

規則：

- 內容檔不得含 ReviewState、設定或 API Key。
- 各陣列都可省略。Lexeme 省略的時間戳，Lexeme、Sense、Symbol、GrammarPoint、Story、Passage、Question 省略的 `id`，Sense 與 Question 省略的 `source`，會在匯入時補上。關係會排序成固定方向，所以 a↔b 與 b↔a 是同一條。
- 匯入流程（`shared/exchange.ts`），任何一步失敗都不寫入：
  1. 驗證整份檔案；錯誤以「`senses[3].lexemeId` + 訊息」回報。
  2. 檢查同一份檔案內識別鍵沒有重複。
  3. 以識別鍵與既有資料合併：新的加入；內容相同（忽略時間戳）的略過；不同的列為衝突。衝突依使用者選擇（`existing` / `incoming`）處理，預設保留既有。
  4. 對合併結果做參照完整性檢查。
  5. 寫入 Vault。

- 附帶的內容包：`content/library/` 與 `content/packs/` 是內建擴充包（下一條）；`content/stories/<storyId>.json` 是故事；`content/languages/<lang>/course.json` 是該語言的字母、文法點與題目（字母和部分題目指向故事的集）。「篇章」頁可以只加入文法點和它的題目。「內容」分頁列出主題內容包與各語言的篇章，加入篇章時連同所有故事一起匯入；使用者按下才匯入，不自動寫進 Vault。
- **內建擴充包：字庫加名單**（作者決定，2026-12-24；`shared/packLibrary.ts`，由來見 [content-pack-library-design.md](../design/content-pack-library-design.md)）：
  - `content/library/<lang>/<首字母>.json` 存卡片，`relations.json`、`questions.json` 存關係與題目，都是拆檔的交換格式；同語言同拼法只有一個詞。`content/packs/<id>.json` 是名單（`packListSchema`）：名稱、語言、標籤、詞義 ID。一張卡可以在很多包裡。
  - 標籤不寫在字庫的卡上，加入時才帶上這張卡所屬全部包的標籤；題目要用到的詞義都在名單裡才算這一包的。
  - 對應使用者的卡（只比對同語言同拼法，不另外存）：ID 相同；或字庫與使用者的這個詞都只有一個意思；或有好幾個意思時定義完全相同的那個。對應到就算已加入，關係與題目改連使用者的卡，使用者的內容、標籤、進度不變。都對不上就不算，可以加成新的意思。
  - 使用者的卡沒有系統語言的定義時不算已加入，加入時只補空的欄位（標籤與來源不動）。
  - 關係的另一端不在這一包、使用者也沒有時，只帶拼法；之後從任何內建包加入那個詞，依字庫接到正確的意思，並拿掉同一條「待確認」。
  - 從內建包加入的卡刪除後，包裡回到字庫原版，個人改過的內容不另存；刪除的 `dryRun` 影響多一個 `packChanged`（和原版不同的卡數），確認框據此提醒。
  - 自訂的擴充包不用這套，是一般的交換檔，照上面的匯入流程：同拼法併進原有的詞，定義不同就多一個意思。
- **內容包連到包外的詞**（作者決定，2026-12-24）：關係的另一端不在包裡時，只帶那個詞的拼法（未註冊的詞，格式不變）。它不是卡：挑選頁不列、不計數，跟著連到它的卡一起匯入；同一個未註冊的詞來源或大小寫不同不算衝突，也不蓋掉已補的內容。
- 匯出可依標籤與語言篩選（詞依它的詞義的 `tags`（或詞自己的）與 `lang`，Symbol 依自己的 `lang` 與 `tags`）：選中的詞帶上它所有的詞義；被選中的題目與文章參照到的詞義連同它的詞一併帶上；關係只帶兩端都在匯出檔裡的（所以依語言匯出時不含翻譯）；被選中的題目連到的文法點、被選中的字母與題目所屬的故事也帶上，讓匯出檔自足。
- `version` 改變時，匯入器要能讀舊版本，或明確拒絕並說明原因（目前明確拒絕，見下方〈舊版本〉）。

### 舊版本

匯入接受 `version` 2–4，匯出一律寫 4（2 的題目用 `senseIds`，讀取時轉成 `links`；4 多了 `grammar`）；進度檔仍是 2。version 1（以 Concept 為核心）的內容檔、進度檔與 Vault 已不再自動轉換：匯入時回「version 1 的舊格式已不支援」，Vault 拒絕啟動、不動任何檔案。轉換規則留在 [design/sense-centric-model-design.md](../design/sense-centric-model-design.md) 當作歷史紀錄。
