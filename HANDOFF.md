# Handoff

## Snapshot

- 2026-12-22：修正內容包列表的鎖定標籤被拉滿整列。

- 2026-12-22：內容包的列表、卡片格與唯讀詳情依系統語言標示缺定義的已鎖定卡，仍可挑選加入。四語切換已打通，主選單、設定、複習頁、擴充包、匯入／匯出、統計及部分共用元件已新增印尼文與韓文；其他文案與使用手冊仍回退英文或中文，完整翻譯尚未完成。

- 2026-12-22：內容包挑選頁可切換列表與卡片格；卡片格與卡庫共用 `LibraryWordCard`，選取跨檢視保留，點詞或詞義可開唯讀詳情與關係。

- 2026-12-22：從個人 Vault 的 GRE 標籤整理 145 詞、181 卡至 `content/gre-vocabulary.json`；食物範例移到測試素材。介面「內容」改為「擴充」（英文 Explore）；181 張未開始複習的 GRE 卡已移出個人 Vault，進度保留；移除一條跨卡關係，完整操作前備份在 `/tmp/noema-gre-before-removal.json`。

- 2026-12-22：卡庫與題庫統一顯示「已鎖定」，保留缺漏提示。

- 2026-12-22：複習改樂觀更新與背景佇列（docs/tech/optimistic-update.md），桌面與 375px 延遲 9 秒仍能立即換題。lint、build 通過，單 worker 331 項通過；並行時 vaultCache 快取啟用測試曾失敗。

- 2026-12-21：CLI 見 README。英文筆記新增 2,629 詞、3,515 卡，改接 81 詞，本批僅保留 GRE（181 卡）。

- 2026-12-21：題庫可以**編輯、刪除、預覽**題目，列表改為桌面固定三欄 Grid＋收合固定兩行 `...` 等高（展開完整顯示）、移除膠囊形 hover 底色。手動新增與編輯視窗已抽成共用表單 `QuestionForm`（`shared/questionEdit.ts`，統一用 `WordSensePicker` 多選詞彙與預覽）；編輯走 `/api/import` 覆蓋同 ID，刪除是 `POST /api/questions/delete`（`shared/deleteQuestion.ts`，題目與進度一起刪，先 dryRun 確認）；預覽（`QuestionPreview`，用 `ExerciseCard`，不記錄）放在題庫展開區、共用表單與待匯入清單。lint、build、`npm test`（46 檔 / 326 測試）通過；**瀏覽器實機與 375px 尚未驗證**（本機 Chrome 未開 remote debugging）。真實 Vault 的 `q.id.ai.7f09d0ce`（menggerakkan）已補必要線索。
- 2026-12-20：AI 出題的原始素材改放目標詞彙上方並加大；「要考的詞」統一為「目標詞彙」，題目／卡片的數量欄改稱數量上限。暫存 Vault 驗證桌面與手機版素材欄，以及僅填素材時的 Prompt；手機上的多答案說明另調整為可換行。
- 2026-12-20：調整詞義卡的關係預覽堆疊順序與多義導覽狀態圓點；狀態與操作放上排（操作靠右），熟練度與下次複習時間放下排，中間加細分隔線。暫存 Vault 的範例卡已開啟，但因範例詞義鎖定，尚未實際驗證關係預覽及桌面／375px 版面；完整測試預設並行時 `vaultCache.test.ts` 快取啟用測試失敗，單獨及完整測試單 worker 執行均通過。
- 2026-12-19：標籤、三軌實戰、閱讀模式、內容包挑選、詞義合併與題目解析等功能已實作；詳見現有程式與規格。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張有定義、沒進度的卡直接加入複習。不跑也行：它們現在是封存，可在卡庫一次加入。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault（`NOEMA_VAULT=<暫存路徑> npm run dev`），避免影響使用者資料。

- 作者提過、還沒排的：光譜型詞的排列、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
