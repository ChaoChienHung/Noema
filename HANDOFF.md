# Handoff

## Snapshot

- 2026-12-21：英文筆記新增 2,515 詞，114 詞待確認關係後匯入 vault/English-Note-114.json。

- 2026-12-21：題庫可以**編輯、刪除、預覽**題目，列表改為桌面固定三欄 Grid＋收合固定兩行 `...` 等高（展開完整顯示）、移除膠囊形 hover 底色。手動新增與編輯視窗已抽成共用表單 `QuestionForm`（`shared/questionEdit.ts`，統一用 `WordSensePicker` 多選詞彙與預覽）；編輯走 `/api/import` 覆蓋同 ID，刪除是 `POST /api/questions/delete`（`shared/deleteQuestion.ts`，題目與進度一起刪，先 dryRun 確認）；預覽（`QuestionPreview`，用 `ExerciseCard`，不記錄）放在題庫展開區、共用表單與待匯入清單。lint、build、`npm test`（46 檔 / 326 測試）通過；**瀏覽器實機與 375px 尚未驗證**（本機 Chrome 未開 remote debugging）。真實 Vault 的 `q.id.ai.7f09d0ce`（menggerakkan）已補必要線索。
- 2026-12-20：AI 出題的原始素材改放目標詞彙上方並加大；「要考的詞」統一為「目標詞彙」，題目／卡片的數量欄改稱數量上限。暫存 Vault 驗證桌面與手機版素材欄，以及僅填素材時的 Prompt；手機上的多答案說明另調整為可換行。
- 2026-12-20：調整詞義卡的關係預覽堆疊順序與多義導覽狀態圓點；狀態與操作放上排（操作靠右），熟練度與下次複習時間放下排，中間加細分隔線。暫存 Vault 的範例卡已開啟，但因範例詞義鎖定，尚未實際驗證關係預覽及桌面／375px 版面；完整測試預設並行時 `vaultCache.test.ts` 快取啟用測試失敗，單獨及完整測試單 worker 執行均通過。
- 2026-12-19：盤點相鄰 repo 的 Agent 指引及 Ludwigia Toolkit 的 AGENTS 範本；Noema、Ludwigia 與範本加入第二次執行類似流程時重用或建立 workflow／skill 的規則。跨 repo 文件同步 workflow 與 Slurm skill 存在多份，尚未逐份比對或整合；既有權限與專案護欄應保留。
- 2026-12-19：
  - **同詞族（`family`）**：第四種詞義關係（同語言、選填、不推薦），Vault 4（3 啟動時只改版本號）；所有 AI Prompt 都會填。填空題要標明詞形；出題與手動新增題目有「允許多個答案」。
  - **繁中讀音改注音**（`shared/zhuyin.ts`，拼音留給簡中）：真實 Vault 83 個讀音已轉（良久的讀音是「…」，待作者補）。內容頁拿掉題目與字母／題目卡。
  - **標籤**（`shared/tags.ts`）：詞義（卡）與題目可加自己的標籤（意思標頭的 `TagEditor`、卡庫多選後「加標籤」），卡庫與題庫多選篩選（`TagFilter`）；`manual`、`ai-made`、語言名稱不顯示。
  - **實戰改版**：三軌（只開複製 Prompt）＋對話／翻譯模式卡；Prompt 先講好設定，結束時回 feedback JSON，貼回後更新讀（一次評分）與說（`ReviewState.speaking`）的熟練度（`shared/practiceFeedback.ts`、`/api/practice/apply`）。
  - **閱讀改版**：模式卡（閱讀測驗、克漏字、句子重組，共用 `ModeCards`）→ 題庫練習／即時練習／新增練習題；不加題型（克漏字＝`cloze` 文章＋一題填空，句子重組＝`sentence-building` 改寫題＋`ChunkBuilder`），`shared/readingBridge.ts`。新題目帶系統語言的作答說明（不顯示）。
  - **說的熟練度**可在卡片手動改（`/api/progress/speaking`）；卡庫讀、說兩個篩選（第二列）；標籤只在卡片右上角放一個（各意思的標籤合起來）；詞性固定在語言下一行。
  - 閱讀出題：AI 生成是膠囊按鈕、主題改成其他要求、標題與文章選填（有就當素材）；克漏字有詞庫與誘餌詞（題目的 `options`）。真實 Vault 已把 43 張一個定義塞多個意思的卡拆成 89 張。
  - **內容包整頁挑選**：點「瀏覽與挑選」進整頁（`PackDetail`），右側欄切換卡片／字母／題目，全選、全部清除、勾選後加入（`shared/packSelect.ts` 補齊詞、題目用到的卡、文章與故事）；已加入的從清單與摘要扣掉。良久改副詞。
  - **本機 API 守門**（`server/localGuard.ts`，原理見 docs/tech/local-api-security.md）。閱讀交卷的對錯回饋到連到的卡的熟練度（閱讀）。統計長條圖提示框、AI 新增完清空＋底部通知（`src/toast.ts`）、出題可貼原始素材且題數是上限、卡庫一頁 20 張卡、標題固定框量寬縮字（`FitTitle`）、關係膠囊滑過小卡、推薦自成一組。
  - **合併同一個詞的兩個意思**（`shared/mergeSenses.ts`、`/api/senses/merge`，意思狀態列的合併圖示，先列影響再寫入）：規則見 data-model-spec。
  - **題目解析與類似題**（`shared/questionCoach.ts`、`QuestionCoach`）：閱讀交卷、複習與學習路線對完答案後，每題可「AI 解析」或「延伸練習」（三軌共用，沿用出題規則）；類似題與閱讀即時練習都用 `QuestionSetRunner`：先作答，交卷後勾選要存哪些（`/api/import`）。
  - **卡片格可只勾一個意思**：編號 ①②③ 就是勾選框（`SensePick`）；釋義移到詞性下一行。
  - **下一步**：作者 2026-12-19 的 19 點清單已整理進 `TODO.md`（改用資料庫的選型、獨立 App 在 Discussion）。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張有定義、沒進度的卡直接加入複習。不跑也行：它們現在是封存，可在卡庫一次加入。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault（`NOEMA_VAULT=<暫存路徑> npm run dev`），避免影響使用者資料。

- 作者提過、還沒排的：光譜型詞的排列、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
