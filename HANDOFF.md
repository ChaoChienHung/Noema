# Handoff

## Snapshot

- 2026-12-19：
  - **同詞族（`family`）**：第四種詞義關係（同語言、選填、不推薦），Vault 4（3 啟動時只改版本號）；所有 AI Prompt 都會填。填空題要標明詞形；出題與手動新增題目有「允許多個答案」。
  - **繁中讀音改注音**（`shared/zhuyin.ts`，拼音留給簡中）：真實 Vault 83 個讀音已轉（良久的讀音是「…」，待作者補）。內容頁拿掉題目與字母／題目卡。
  - **標籤**（`shared/tags.ts`）：詞與題目可加自己的標籤（`TagEditor`）、卡庫與題庫多選篩選（`TagFilter`）；`manual`、`ai-made`、語言名稱不顯示。
  - **下一步（作者提的，待確認範圍）**：內容頁的擴充包（GRE、IELTS、TOEFL，依系統語言、卡帶對應標籤）；閱讀與實戰補齊。
- 2026-12-17：
  - **補充用法補關係、AI 新增張數是上限**：補充用法也要同義／反義／容易混淆／翻譯（`src/enrichDraft.ts`，沒有的詞建成未註冊的詞）；AI 新增「最多 20 張」是上限不是目標（Prompt 要求不湊數），一次一個 Prompt、不分批。關係膠囊只寫詞（釋義在提示）；點未註冊的詞從任何入口都開同一個「新增單字」（`src/peek.ts`）。卡庫多選動作列加「刪除」（先確認影響，`/api/senses/delete-many`）。新增單字加詞性、語體（與編輯共用 `SenseMetaFields`）；手機動作列改一行。
  - **已註冊／未註冊**：新增別的詞時順帶出現的詞（未註冊，id 由語言＋拼法推出）不放卡庫、不建詞檔，存成連到它的詞檔的 `links`；新增同拼法的詞時自動接上（多義時在詞詳情選意思）。`shared/placeholders.ts`，Vault 版本 3，vault-spec〈未註冊的詞〉。真實 Vault 已由開發伺服器自動升級（備份 `placeholder-backup.json`，Noema-Vault 已 commit 並 push）。
  - **規模**：Vault 逐檔快取（`server/vault.ts`），5 萬詞存檔 23 秒 → 0.5 秒（vault-spec〈寫入規則〉）；推薦單字按證據排序、每組最多 5 個、不推薦容易混淆（`ContentGraph.recommend`）。
  - **搭配詞（`collocations`）與 Prompt Bridge 雙按鈕**：`senseSchema` 新增選填 `collocations: string[]`（純短片語不帶翻譯、不另建字卡，串接 `WordDetail`、`SenseEditor`、`AddWord`、`AiAddCards`、`senseFillBridge`、`cardBridge`、`questionBridge`，表單預設收合成「＋ 搭配詞」）；`AiAddCards` 與 `EnrichPanel` 的 Prompt Bridge 改為「解析並預覽」＋「解析並新增／寫入」兩顆按鈕並排。
  - **讀音收斂至 `senseSchema` 與 Lexeme／Sense 介面分離**：`lexemeSchema` 移除 `pronunciation`（`lexemeFileSchema` 與 `exchangeFileSchema` 讀入時自動將舊檔的 `lexeme.pronunciation` 下放到未標讀音的 senses，向後相容）；`shared/graph.ts` 新增 `sharedPronunciation` 供列表精簡顯示；`WordDetail` 詞條編輯（與合併並排）只管拼寫與詞根／詞源，`SenseEditor` 與 `AddWord` 的「意思」區管理讀音；`content/sample-food.json` 已同步遷移。
  - **統計頁近 7 天＋未來 7 天堆疊長條圖**：`StatsView.tsx` 將近 7 天文字清單改為 14 天（近 7 天＋未來 7 天）互動式堆疊長條圖（`buildDailyChart`、`niceChartMax` 位於 `src/reviewStats.ts`），由下往上依序為「複習（實心 `--accent`）→ 預期複習（虛線 `--accent-soft` / `--accent`，今天含逾期未完成，未來為該日到期，排除封存）→ 新學（實心 `--chart-new`）→ 預留給每日學習模式的預期新學（虛線 `--chart-new-soft` / `--chart-new`）」；懸停／點擊各欄可看該日細項，手機版縮短 X 軸日期避免重疊。驗證：測試 238、lint、build、check_docs 通過（未執行瀏覽器實機截圖）。
  - **新增單字關係介面統一與題庫重複語言標籤修正**：`AddWord.tsx` 改用與 `WordDetail.tsx` 相同的 `.neighbors` 分列關係介面（`SensePicker` 擋 Enter 誤送出）；`QuestionBankView.tsx` 過濾掉與題目語言名稱相同的 `q.tags`。
  - **複習答題防重刷與閱讀快閃練習**：`ReviewView.tsx` 練習題按「檢查」當下同步進度並鎖定該題供看解析；`ReadingView.tsx` 改為直接進入快閃作答，交卷後再決定是否儲存。
  - **局部圖、容易混淆去重、連結數排序與狀態列**：`LocalGraph` 超過 12 節點改交錯雙圈（上限 18）＋ `pickBalancedNeighbors` 均衡抽樣＋圖例可點擊切換；容易混淆排除已在同義／反義出現的詞；卡庫與題庫新增連結數排序；`CardStatusControl` 固定尺寸與同尺寸細框膠囊；AI 填寫補上關係建議；熟練度獨立篩選與手動調整（Lv.0–Lv.6）。
  - **先前已完成（細節見各規格）**：SM-2 換成 FSRS（`docs/specs/fsrs-spec.md`）；介面跟著系統語言（中／英）；使用手冊與 Info 視窗；題庫分頁與全站反白工具列＋詞根／詞源；`progress/review-log.jsonl` 複習紀錄與統計頁；壞檔隔離與待修正區；agent 檢查建議（`review/`）；AI 批次新增卡片與合併詞。
  - `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault（`NOEMA_VAULT=<暫存路徑> npm run dev`），避免影響使用者資料。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張有定義、沒進度的卡直接加入複習。不跑也行：它們現在是封存，可在卡庫一次加入。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- 「合併後兩個一樣的意思合成一個」規則還沒和作者確認，在 `TODO.md`。
- 作者提過、還沒排的：題目的編輯與刪除、光譜型詞的排列、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
