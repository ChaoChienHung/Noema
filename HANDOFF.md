# Handoff

## Snapshot

- 2026-12-17：
  - **Lexeme／Sense 編輯與新增介面明確分離**：`WordDetail.tsx` 將詞條編輯按鈕移至標題列右側與「合併」並排，展開 `LexemeEditor` 編輯詞條欄位（拼寫、讀音、詞根／詞源，走 `/api/import`）；`SenseEditor.tsx` 移除 `etymology` 成為純 `senseSchema` 編輯器；`AddWord.tsx` 將表單明確分為「詞條（Lexeme）」與「意思（字卡，Sense）」兩個獨立區塊。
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
- 作者提過、還沒排的：題目的編輯與刪除、光譜型詞的排列、AI 建議關係、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
