# REVIEW

## Awaiting review

- [ ] 2026-12-16 同詞錯開、整詞摘要、例句翻譯欄、收起學習路線
    - 複習佇列同詞錯開（`src/reviewQueue.ts`，`tests/reviewQueue.test.ts`）：同一個詞一天只出一張單字卡，複習頁顯示「同詞延到明天 N」。
    - 詞庫標題：一詞多義時顯示整詞卡片摘要（`wordCardSummary`）。新增單字的「例句翻譯」雙語時一直顯示（先填例句才能輸入）。
    - 學習路線分頁先收起（作者決定，專心做單字卡）：`ROADMAP_ENABLED = false`，預設分頁改成複習；RoadmapView 與內容頁的語言包仍在。
    - 驗證：複本加 arak 第二個意思，複習頁顯示延後 1 張、詞庫摘要「2 張卡：1 張學習中（今天到期）、1 張還沒學」；桌面與手機 375px 的分頁列。
- [ ] 2026-12-16 刪除詞
    - 詞庫標題列的垃圾桶 → `POST /api/lexemes/delete`（`dryRun` 先列影響）→ 確認後刪：詞、詞義、兩端的關係、複習進度；題目、文章、練習紀錄只拿掉 `senseIds` 參照（那只是「跟哪些詞有關」，拿掉不影響題目），不擋刪除。和刪除關係一樣不走匯入（匯入只會合併），寫入前做參照檢查。
    - 驗證：`tests/deleteLexeme.test.ts`（dryRun 不寫、另一個詞檔裡的關係也刪、題目保留、404）；瀏覽器用複本刪 angkutan，確認詞檔、關係、進度都沒了；手機寬度確認框不溢出。
    - 已知：刪學習語言的詞後，它的翻譯詞（例：交通運輸）會變成沒有連結的孤兒詞，要另外刪。另外已經手動刪掉作者 Vault 的「氣度大」（孤兒翻譯詞，沒有任何參照）。
- [ ] 2026-12-15 移除 version 1 支援（作者決定）
    - 刪掉 `shared/migrate.ts`、`tests/migrate.test.ts`、Vault 的 `upgradeFromV1`、匯入回應的 `migration` 欄位與前端訊息。version 1 的內容檔、進度檔回「version 1 的舊格式已不支援」，v1 Vault 拒絕啟動、不動檔案（有測試）。
    - 原本用 `version: 1` 當 fixture 的測試（roadmap、questionBridge、exercise、practice）改成 v2；exercise 的 fixture 原本靠遷移把 concept 轉成關係，改寫成 v2 的 `relations` 與 `senseIds`。
    - 使用者 Vault 裡的 `migration-backup-v1.json`、`split-backup.json` 沒有動。
- [ ] 2026-12-15 補充用法與例句（AI）
    - 印尼文 57 個意思只有 11 個有用法與例句（英文幾乎全有），所以加了批次補充：詞庫的 `EnrichPanel`，`shared/enrichBridge.ts`、`POST /api/ai/enrich`，LLM API 與 Prompt Bridge 共用 Prompt。只補缺的，不覆蓋已有的用法說明，預覽確認後才寫入。
    - 驗證：`tests/enrichBridge.test.ts`；瀏覽器用複本貼回假回答寫入 arak、asup，確認 JSON 裡定義保留、例句帶翻譯。沒有用真的 LLM API 測。
- [ ] 2026-12-15 翻譯一個詞一個；新增單字與詞庫的 UI 優化；字卡併進詞庫
  - **Delivered:**
    - **拆詞**（`shared/splitForms.ts`）：最外層 `、；;／` 切開，要拆或沒定義的詞去掉括號說明（不留註記）；第一部分沿用原 ID，其他併進同寫法的詞或建新詞，關係、題目、文章、進度、練習紀錄跟著改。`parseExchangeFile` 每次套用；`Vault.init` 每次檢查，有拆時先寫 `split-backup.json`。不升 `version`。
    - **新增單字**：只問系統語言的定義（學習語言定義改到詞庫編輯時再補）；翻譯可寫「A、B」，已有且只有一個意思的詞直接連；新增「用法說明」（`note`）與例句翻譯；`FieldLabel` 取代括號疊括號的欄位名稱；收合時是一列「＋ 新增單字」。
    - **詞庫**：定義組可編輯（`SenseEditor`）；關係改成「名稱｜標籤列」且只列有內容的種類，下方一排虛線「＋ 同義／翻譯／反義／容易混淆」；翻譯標籤不再附釋義，沒定義的標「待補」取代「（還沒有定義）」；局部圖一兩個鄰居時左右排開、放在淺底塊；語言切換不再折行。
    - **待補**：雙語模式下系統語言的翻譯詞不算待補（不再出現 141 個中文待補）；詞庫清單把語言切換與「只看待補」分成兩列。
    - **字卡併進詞庫**（作者決定）：分頁剩學習路線、複習、詞庫、內容。詞庫最上面是新增單字，清單有狀態篩選下拉選單（全部／今天到期／學習中／已熟練／還沒學／待補／AI 推薦待補）與狀態小圓點，每個意思有複習狀態與「已熟練」（`CardStatusControl`，`src/cardStatus.ts`）。字母與題目卡移到內容頁（`CardsView` 只剩這兩種）。
    - **其他**：側欄到期徽章移到列右邊（不再蓋住圖示）；卡片列的提示截成一行、還沒學不顯示「—」、種類標籤只在「全部」顯示。
  - **Evidence:** `npm test`（新增 `tests/splitForms.test.ts` 5 個、Vault 拆詞 1 個）、`npm run lint`、`npm run build` 通過。對作者 Vault 的**複本**試跑：arak → 列隊行進／成群飄移、debunk → 揭穿／駁斥、asup → 攝取，zh-Hant 192 → 312 個詞，沒有殘留分隔符。瀏覽器用複本（:5195）：合併後的詞庫用狀態篩選切到學習中、勾已熟練並確認進度檔有 `mastered: true`；內容頁的字母與題目卡；深色桌面看詞庫、編輯 angkutan 的用法說明並確認只改到 `note`、新增 rusa（翻譯「鹿、梅花鹿」→ 兩個詞、例句翻譯有存）、字卡列；375px 看詞庫詳情，無水平捲動；淺色桌面看詞庫；主控台無錯誤。
  - **Review focus:** 作者自己的 dev server 熱重載時已對 `../Noema-Vault` 跑了拆詞（見 `HANDOFF.md`），作者 Vault 的拆詞註記已依作者指示全部清掉，請用 `git diff` 檢查；「用法說明」這個名稱；`／` 當分隔符會不會誤拆真正的詞。

- [ ] 2026-12-15 移除 Concept，改以詞義為核心（交換格式與 Vault `version` 2）
  - **Delivered:**
    - **模型**（`shared/model.ts`）：拿掉 Concept 與概念關係。Sense 是一張單字卡，加 `source`（`manual`／`ai`／`import`）；Lexeme 加 `tags`；新的 SenseRelation（`synonym`／`antonym`／`contrast`），全部雙向、兩端排序後存一次、不遞移。翻譯就是跨語言的 `synonym`；`antonym`、`contrast` 只能同語言（`checkReferences` 擋）。Passage、Question、PracticeSession 的 `conceptIds` → `senseIds`；ReviewState 的 `concept` + `lang` → `sense`。
    - **圖譜**（`shared/graph.ts` 重寫）：依兩端語言分成同義／翻譯／反義／容易混淆；`recommend` 往外走一步產生推薦單字；`missing`、`needsTranslation` 改成以詞義為單位。
    - **遷移**（`shared/migrate.ts`）：v1 內容檔、進度檔、Vault 都自動轉。同概念的詞義兩兩連 `synonym`；`opposite_of`／`contrasts_with` 只在同語言轉成 `antonym`／`contrast`；`is_a`、`part_of`、`relates_to` 捨棄並計數；概念 tags 併進詞；概念進度複製給該語言的每個詞義。Vault 啟動時升級，先寫 `migration-backup-v1.json`，驗證失敗不動 Vault。
    - **Vault**：`concepts/` 消失；詞檔變成 `{ lexeme, senses, relations? }`，關係存在 `from` 那端。新增 `POST /api/relations/delete`。
    - **畫面**：「概念」分頁改成「詞庫」（`WordsView` + `WordDetail`）：每個意思一個定義組，有關係標籤（可移除）、虛線的推薦單字、`＋ 加…`、SVG 局部圖（`LocalGraph`）。字卡一張一個詞義，正面可點到詞庫，「待補」分成自己加的與 AI 推薦的。新增單字可替既有的詞加新意思，關係改成同義／反義／容易混淆。複習卡背面是精簡的定義組。
    - **內容與文件**：`content/` 全部升 version 2（`sample-food.json` 經遷移後移除 `is_a` ×3、`relates_to` ×1）。spec、AGENTS 不可退化條件、README 術語、TODO 都改寫；`concept-modeling-guide.md` 改成 `sense-modeling-guide.md`。
  - **Evidence:** `npm test` 117 個通過（新增遷移 5、交換格式改寫、Vault 的 v1 升級與失敗不動檔、關係刪除與跨語言反義被拒）；`npm run lint`、`npm run build` 通過。瀏覽器用暫時的 **version 1** Vault（從舊版 `sample-food.json` 建、含一筆 `concept.big` 英文進度）：啟動時自動升級並印出捨棄數量，進度變成 big、large 兩張學習中的卡；詞庫看 big、rice 三個意思與局部圖；新增 tiny（翻譯 小、同義 small）並檢查寫出的檔案；接受推薦的反義 big 再移除；複習翻面；375px 無水平捲動。**沒有**對作者的 `../Noema-Vault` 跑升級；淺色主題沒看；手機寬度下局部圖的字偏小。
  - **Review focus:** 推薦規則（反義＝反義的同義＋同義的反義）是否太寬；遷移把同概念的詞義兩兩連成 synonym，概念大時邊數是平方成長（目前範例最多 7 個詞義）；詞庫「所有語言」清單在大 Vault 的效能；`contrast` 的中文標籤「容易混淆」。

- [ ] 2026-12-14 一批：多選題、Vault 記憶體快取、手機同網段連線、Vault 損壞提示、Prompt Bridge 複製並開啟
  - **Delivered:**
    - **多選題 `multi_select`**（一題可有多個正確答案，例：選出所有同義詞）：`shared/model.ts` 新增題型與選填 `answers`（至少 1 個、都必須是選項、選項不可重複）；舊題目與交換格式完全相容（只新增，不改既有欄位）。`shared/exercise.ts` 新增 `kind: 'multi'` 練習與判分（集合相等：全選中且沒多選才對）；`shared/questionBridge.ts` 出題 Prompt 加入多選題規則與範例（只在選了這個題型時出現）。畫面：`ExerciseCard`（複習，可用數字鍵切換勾選）、`ReadingView`（閱讀測驗）、`QuestionsView`（手動出題用核取方塊標多個正解、題庫列表標出所有正解）、複習篩選加「多選題」。作答後：選對綠框、漏選虛線框、選錯紅框。
    - **Vault 記憶體快取**（架構建議，依 TODO Discussion 的設計）：`server/vault.ts` 的 `Vault(root, { cache: true })` 讀過一次就留在記憶體；`fs.watch`（recursive）監看整個 Vault，任何變動（自己寫入、git pull、手動編輯）都讓快取失效，下一個請求重讀，維持「重新整理就看得到」。寫入前後都主動失效；讀檔期間若有變動，讀到的結果不放進快取（generation 計數）；回傳 `structuredClone` 複本避免呼叫端改到快取。監看啟動失敗就自動退回不快取。`server/main.ts` 預設開啟，`NOEMA_CACHE=0` 可關。檔案結構不變。
    - **手機同網段連線（MVP）**：`npm run dev:lan`（Vite `--host`；API 仍只綁 127.0.0.1，由 Vite 轉發 `/api`，所以不用 CORS）。README 加說明與安全提醒（沒有登入，只在自己的熱點或信任的網路用）。Tailscale 寫進 `TODO.md` Discussion 待研究。
    - **Vault 損壞時的提示**（TODO P2）：`server/vault.ts` 讀到 Git 衝突標記時直接說「有 Git 衝突標記」；`src/vaultHints.ts` 依錯誤推測原因（衝突標記／JSON 語法／欄位不符／vault.json 版本）並給修正方式，錯誤畫面顯示在問題清單上方。
    - **Prompt Bridge「複製並開啟」**（TODO P2）：`src/components/OpenLlmButtons.tsx`，出題 Prompt 與實戰練習審核 Prompt 旁都有「複製並開啟 Gemini／ChatGPT／Claude」；複製失敗就不開分頁並顯示原因。
    - **窄螢幕修正**：複習題型篩選在 375px 會擠成一字一行（多了「多選題」後更明顯），改成橫向捲動。
  - **Evidence:** `npx vitest run` 98 個通過（新增：多選題練習與判分、Prompt 規則與解析錯誤欄位、快取 4 個〔預設關、寫入後讀得到且回傳複本、外部改動由監看偵測、`invalidate()`〕、損壞提示 2 個）；`npm run lint`、`npm run build` 通過。瀏覽器用暫時 Vault（`NOEMA_VAULT`=scratchpad、:5184／:5185）：匯入一題多選題，直接在磁碟寫入進度檔後重新整理即出現在複習（驗證快取會偵測外部改動）；只選一個正解按「檢查」→ 判錯、正解綠框、漏選虛線框、顯示解析；375px 看過。`dev:lan` 以區網 IP 驗證頁面與 `/api` 可用、API 直連區網被拒。**沒有**用真的手機、沒有量大型 Vault 的快取效益。
  - **Review focus:** 多選題判分是否要「部分給分」（目前全對才算對，接 SM-2 的記得／忘了）；快取預設開啟是否 OK（若 Vault 放在網路磁碟或 `fs.watch` 不可靠的系統，用 `NOEMA_CACHE=0`）；`TODO.md` 的「P1 題目練習畫面」經檢查已由複習／閱讀測驗／題目畫面完成，已從 TODO 移除。

- [ ] Repo 文件骨架
  - **Delivered:** 根文件（`AGENTS.md`、`README.md`、`TODO.md`、`HANDOFF.md`、`REVIEW.md`）、`docs/`（README、specs、rules、workflows、design、tech、agents）、`skills/README.md`。架構參考 Ludwigia。
  - **Evidence:** `AGENTS.md` < 12 KiB、`HANDOFF.md` < 6 KiB；文件間的相對連結都指向存在的檔案。
  - **Review focus:** `AGENTS.md` 的不可退化條件是否符合你的想法。

- [ ] 本機伺服器 + Vault + 匯入/匯出 + 字卡 SRS（第一版可執行的 App）
  - **Delivered:**
    - 架構：TypeScript 全端（React + Hono + zod），資料存在 Vault 資料夾的 JSON 檔，一個概念一個檔案；`NOEMA_VAULT` 可指向獨立 Git repo。
    - `shared/`：資料模型 schema、交換格式驗證/合併/參照檢查/篩選、SM-2、語言註冊表。
    - `server/`：Vault 讀寫（只寫有變的檔案、原子寫入、ID 即檔名的安全檢查）與 API。
    - `src/`：複習、概念瀏覽（含概念拆分與同義/反義詞）、匯入/匯出（含衝突選擇）三個畫面。
    - `content/sample-food.json`：米/飯/稻 ↔ beras/nasi/padi 等範例內容包。
  - **Evidence:**
    - `npm test` 25 個測試通過（交換格式、SM-2、Vault round-trip、重複匯入不改檔、錯誤不寫入、手改壞檔回報檔名與欄位、內容包可匯入）。
    - `npm run lint`、`npm run build` 通過。
    - 用暫時的 Vault 在瀏覽器實際操作：載入範例、貼上有衝突的 JSON 並選「使用匯入」、複習一張字卡（進度檔正確寫入）、概念頁在 375px 寬度正常；主控台沒有錯誤。
  - **Review focus:**
    - 架構從純前端改成本機伺服器 + Vault，理由見 `docs/design/design-journal.md`。
    - Vault 檔案配置（`docs/specs/vault-spec.md`），特別是「詞、拆分、字卡放在概念檔裡」與進度檔是單一檔案。
    - 資料模型欄位（`shared/model.ts`、`docs/specs/data-model-spec.md`）。
    - 畫面只是最小可用版本，樣式與互動還沒細修。

- [ ] 知識圖譜模型 + 系統語言／學習語言
  - **Delivered:**
    - 資料模型改成「詞 —詞義→ 概念」多對多，概念之間有型別的關係（`is_a`、`part_of`、`opposite_of`、`contrasts_with`、`relates_to`）；拿掉 ConceptSplit、詞對詞的 Relation 與 Card（`shared/model.ts`）。
    - `shared/graph.ts`：從圖推導同義、反義、一詞多義、細分與相鄰概念（只算局部一層）。
    - Vault 改成 `concepts/<id>.json`（概念 + 往外的關係）與 `lexemes/<lang>/<id>.json`（詞 + 詞義）。
    - 系統語言／學習語言設定；相同時為單語模式，不顯示翻譯。字卡依「概念 × 學習語言」自動產生與記錄進度；例句翻譯改成依語言標記。
    - 概念頁：詞義說明、正式程度、例句、也表示（多義）、反義、細分表、相關概念，全部可點擊跳轉。
    - 範例內容包改寫：稻米細分成米/飯/稻，飯與 nasi 也連到「一餐」，英文 rice 三個詞義。
    - 新增 `docs/guide/concept-modeling-guide.md`（什麼時候開新概念）。
  - **Evidence:**
    - `npm test` 34 個測試通過（新增圖譜推導、is_a 循環、對稱關係去重、詞換語言時的檔案搬移、概念進度依語言分開）。
    - `npm run lint`、`npm run build` 通過。
    - 用暫時的 Vault 在瀏覽器實際操作：印尼文與英文的複習卡、稻米細分表、熟飯的「也表示」與相關概念跳轉、英文 rice 三個意思、單語模式（系統語言 = 學習語言 = 英文）不顯示翻譯、手機寬度；主控台沒有錯誤。
  - **Review focus:**
    - 概念關係的五種型別是否夠用。
    - 字卡改成自動產生：只要概念在學習語言裡有詞就會出現在複習裡，沒有「不想學這張」的開關。
    - 「只有至少一種語言用不同的詞區分時才開新概念」這條規則。

- [ ] 加入韓文
  - **Delivered:** 語言註冊表加上 `ko`；範例內容包加入 쌀 / 밥 / 벼、식사（食事）、물、크다 / 작다 與一題選擇題；`langData.hanja` 會顯示在詞旁邊（`LANG_DATA_LABELS`）。
  - **Evidence:** `npm test`、`npm run lint`、`npm run build` 通過；瀏覽器以「系統語言中文、學習語言韓文」載入範例，概念頁與複習卡正常顯示，主控台沒有錯誤。
  - **Review focus:** 韓文範例句與發音（Revised Romanization）的正確性；用言只存辭書形是否足夠起步。

- [ ] 語言包（字母與音標）
  - **Delivered:** 新增 Symbol 實體（`shared/model.ts`），共用匯入、Vault（`languages/<lang>/symbols.json`）與 SRS；四個內建語言包：韓文字母 40、注音 37 + 5 個聲調、英文 KK 音標 41、印尼文發音 18（`content/languages/`）；複習頁分「字母／單字」兩副牌，字母依學習順序出卡；例詞可用瀏覽器語音朗讀。
  - **Evidence:** `npm test` 42 個測試通過（新增字母重複檢查、語言包 round-trip 與排序、資料夾語言不一致、複習字母）；四個語言包由 `tests/content.test.ts` 驗證可直接匯入；瀏覽器實際複習韓文字母（翻面、評分、進度更新）。
  - **Review focus:** 各語言包的標音與例詞正確性（特別是 KK 與注音的說明）；字母進度不分學習語言是否合適。

- [ ] 介面改版（Clean）
  - **Delivered:** 改成 Clean 風格（版面參考 Ludwigia；Noema 自己的灰綠／墨綠配色與深青 accent、膠囊控制項、上方導覽列、置中頁首、淺色／深色／跟隨系統）；自訂下拉選單取代原生 `<select>`；內容包獨立成分頁並標示已加入；複習卡大字、快捷鍵（空白鍵、1–4）、評分按鈕顯示下次間隔、進度條；手機版底部分頁列；規格寫在 `docs/specs/ui-design-spec.md`。
  - **Evidence:** `npm test` 42 個測試、`npm run lint`、`npm run build` 通過；瀏覽器以桌面與 375px、淺色與深色檢查複習、設定面板、下拉選單（滑鼠與鍵盤）、內容包、匯入／匯出，主控台沒有錯誤。
  - **Review focus:** 配色與整體視覺（版面結構已在「學習路線」那一項改掉）。

- [ ] 學習路線（故事）、版面重做、字卡管理與已熟練
  - **Delivered:** 交換格式加上 `stories`（故事 → 章 → 單元，多語言劇本與各語言的課）、Symbol 與 Question 的 `unitId`、Question 的 `transform` 題型與 `instruction`、ReviewState 的 `mastered`（版本維持 1）；Vault 加上 `stories/<storyId>.json`；第一個故事「Mia 的交換學期」四章 12 幕，英文版完整（KK 音標 4 幕、文法 6 幕、54 題），中韓印先放字母與骨架課程；學習路線變成首頁（左目錄、右邊小說式閱讀、單元練習）；複習分「練習題／單字卡」，練習題依內容換題型；複習後間隔超過 365 天會問要不要標成已熟練；新的「字卡」頁可篩選、勾選已熟練（取消時選接續或重新計算）、新增單字；版面改成左側欄，內容包與匯入／匯出合併成「內容」。
  - **Evidence:** `npm test` 65 個測試（故事驗證與參照、路線狀態、出題與對答案、已熟練、Vault round-trip）、`npm run lint`、`npm run build` 通過；瀏覽器用暫時 Vault 實際操作：加入英文路線、讀第一幕、練習（選擇、填空、答錯重出）、字卡勾選與取消（接續進度）、手動把一張卡的間隔調長後複習觸發「標成已熟練」提示、新增單字、切到韓文看同一個故事，桌面與 375px 都看過；主控台沒有錯誤。淺色主題這次沒有重新看。
  - **Review focus:**
    - 故事情節與英文台詞是否適合從零開始（第一章的台詞對初學者可能偏長）。
    - 練習題第一次作答就寫進 SRS（對 = 記得、錯 = 忘了）是否合適。
    - 對話裡的單字一鍵加成字卡還沒做；字卡頁還不能編輯或刪除既有的卡。

- [ ] 新增題目：手動輸入與 AI 出題（LLM API / Prompt Bridge）
  - **Delivered:** 「內容」頁加上「新增題目」：手動輸入（選擇題標正解、填空題反白挖空成 `{{答案}}`、改寫題），或「AI 新增題目」——選詞、題型、題數後「用 LLM API 產生」（`.env.local` 沒設定 `NOEMA_AI_BASE_URL`、`NOEMA_AI_MODEL` 時鎖住）或「產生 Prompt」貼到任何 LLM 再把回答貼回解析。三種來源都先進待匯入清單預覽，一次匯入多題，寫入仍走 `/api/import`。新增 `shared/questionBridge.ts`（Prompt 與解析）、`server/ai.ts`（OpenAI 相容 client）、`/api/ai/status`、`/api/ai/questions`（只解析不寫入）。交換格式與 Vault 結構沒有改。
  - **Evidence:** `npm test` 84 個測試（新增：Prompt 內容、剝圍欄、多題解析與補欄位、錯誤指到「第 N 題 · 欄位」、未知概念、重複 ID、拒絕題目以外的內容；LLM API 未設定時 409、假端點的 request 格式與 Bearer、回答錯誤 422、429 → 502、不寫入 Vault）、`npm run lint`、`npm run build` 通過。瀏覽器用暫時 Vault（中文學習語言）：選詞 → 產生 Prompt、貼回含說明文字的 ```json 回答（第 1 題 answer 錯 → 顯示「第 1 題 · answer」）、修正後解析 2 題、手動反白挖空 1 題、一次匯入 3 題並確認 Vault 檔案；LLM API 未設定時按鈕鎖住；375px 無水平捲動。**沒有**用真的 LLM API 在瀏覽器測（只有假端點的單元測試）；沒有看淺色主題。
  - **Review focus:** Prompt 的出題規則是否合你的需求（參考 Ludwigia 的 vocabulary-drill）；環境變數名稱 `NOEMA_AI_*`；題目 ID 格式 `q.<lang>.<ai|manual>.<8 碼>`；新增題目放在「內容」頁是否合適。
