# Handoff

## Snapshot

- 2026-12-19：
  - **同詞族（`family`）**：第四種詞義關係（同語言、選填、不推薦），Vault 4（3 啟動時只改版本號）；所有 AI Prompt 都會填。填空題要標明詞形；出題與手動新增題目有「允許多個答案」。
  - **繁中讀音改注音**（`shared/zhuyin.ts`，拼音留給簡中）：真實 Vault 83 個讀音已轉（良久的讀音是「…」，待作者補）。內容頁拿掉題目與字母／題目卡。
  - **標籤**（`shared/tags.ts`）：詞義（卡）與題目可加自己的標籤（意思標頭的 `TagEditor`、卡庫多選後「加標籤」），卡庫與題庫多選篩選（`TagFilter`）；`manual`、`ai-made`、語言名稱不顯示。
  - **實戰改版**：三軌（只開複製 Prompt）＋對話／翻譯模式卡；Prompt 先講好設定，結束時回 feedback JSON，貼回後更新讀（一次評分）與說（`ReviewState.speaking`）的熟練度（`shared/practiceFeedback.ts`、`/api/practice/apply`）。
  - **閱讀改版**：模式卡（閱讀測驗、克漏字、句子重組，共用 `ModeCards`）→ 題庫練習／即時練習／新增練習題；不加題型（克漏字＝`cloze` 文章＋一題填空，句子重組＝`sentence-building` 改寫題＋`ChunkBuilder`），`shared/readingBridge.ts`。新題目帶系統語言的作答說明（不顯示）。
  - **說的熟練度**可在卡片手動改（`/api/progress/speaking`）；卡庫讀、說兩個篩選（第二列）；標籤只在卡片右上角放一個（各意思的標籤合起來）；詞性固定在語言下一行。
  - 閱讀出題：AI 生成是膠囊按鈕、主題改成其他要求、標題與文章選填（有就當素材）；克漏字有詞庫與誘餌詞（題目的 `options`）。真實 Vault 已把 43 張一個定義塞多個意思的卡拆成 89 張。
  - **內容包整頁挑選**：點「瀏覽與挑選」進整頁（`PackDetail`），右側欄切換卡片／字母／題目，全選、全部清除、勾選後加入（`shared/packSelect.ts` 補齊詞、題目用到的卡、文章與故事）；已加入的從清單與摘要扣掉。良久改副詞。
  - **本機 API 守門**（`server/localGuard.ts`）：POST 要 JSON、Host／Origin 只限本機與 IP（擋跨站寫入與 DNS rebinding）。統計長條圖提示框、AI 新增完清空＋底部通知（`src/toast.ts`）、出題可貼原始素材且題數是上限、卡庫一頁 20 張卡、標題固定框量寬縮字（`FitTitle`）、關係膠囊滑過小卡、推薦自成一組。
  - **合併同一個詞的兩個意思**（`shared/mergeSenses.ts`、`/api/senses/merge`，意思狀態列的合併圖示，先列影響再寫入）：規則見 data-model-spec。
  - **下一步**：作者 2026-12-19 的 19 點清單已整理進 `TODO.md`（大量資源包與效能、獨立 App、閱讀題進複習等待作者決定）。
- 2026-12-17：
  - **補充用法補關係、AI 新增張數是上限**：補充用法也要同義／反義／容易混淆／翻譯（`src/enrichDraft.ts`，沒有的詞建成未註冊的詞）；AI 新增「最多 20 張」是上限不是目標（Prompt 要求不湊數），一次一個 Prompt、不分批。關係膠囊只寫詞（釋義在提示）；點未註冊的詞從任何入口都開同一個「新增單字」（`src/peek.ts`）。卡庫多選動作列加「刪除」（先確認影響，`/api/senses/delete-many`）。新增單字加詞性、語體（與編輯共用 `SenseMetaFields`）；手機動作列改一行。
  - **已註冊／未註冊**：新增別的詞時順帶出現的詞（未註冊，id 由語言＋拼法推出）不放卡庫、不建詞檔，存成連到它的詞檔的 `links`；新增同拼法的詞時自動接上（多義時在詞詳情選意思）。`shared/placeholders.ts`，Vault 版本 3，vault-spec〈未註冊的詞〉。真實 Vault 已由開發伺服器自動升級（備份 `placeholder-backup.json`，Noema-Vault 已 commit 並 push）。
  - **規模**：Vault 逐檔快取（`server/vault.ts`），5 萬詞存檔 23 秒 → 0.5 秒（vault-spec〈寫入規則〉）；推薦單字按證據排序、每組最多 5 個、不推薦容易混淆（`ContentGraph.recommend`）。
  - **搭配詞（`collocations`）與 Prompt Bridge 雙按鈕**：`senseSchema` 新增選填 `collocations: string[]`（純短片語不帶翻譯、不另建字卡，串接 `WordDetail`、`SenseEditor`、`AddWord`、`AiAddCards`、`senseFillBridge`、`cardBridge`、`questionBridge`，表單預設收合成「＋ 搭配詞」）；`AiAddCards` 與 `EnrichPanel` 的 Prompt Bridge 改為「解析並預覽」＋「解析並新增／寫入」兩顆按鈕並排。
  - **讀音收斂至 `senseSchema` 與 Lexeme／Sense 介面分離**：`lexemeSchema` 移除 `pronunciation`（`lexemeFileSchema` 與 `exchangeFileSchema` 讀入時自動將舊檔的 `lexeme.pronunciation` 下放到未標讀音的 senses，向後相容）；`shared/graph.ts` 新增 `sharedPronunciation` 供列表精簡顯示；`WordDetail` 詞條編輯（與合併並排）只管拼寫與詞根／詞源，`SenseEditor` 與 `AddWord` 的「意思」區管理讀音；`content/sample-food.json` 已同步遷移。
  - **先前已完成（細節見各規格）**：統計圖、局部圖、FSRS、介面語言、使用手冊、題庫、複習紀錄、壞檔隔離、AI 批次新增與合併詞。
  - `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault（`NOEMA_VAULT=<暫存路徑> npm run dev`），避免影響使用者資料。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張有定義、沒進度的卡直接加入複習。不跑也行：它們現在是封存，可在卡庫一次加入。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- 作者提過、還沒排的：題目的編輯與刪除、光譜型詞的排列、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
