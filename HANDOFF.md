# Handoff

## Snapshot

- 作者 Vault 的 100 筆中文用法說明已移到 `noteTranslations["zh-Hant"]`，98 個詞檔、0 衝突；先在複本測試，再掃描確認無剩餘。中文短句及挖空選擇題改用一般句子字級。

- 2026-12-16：作者同意新增 `progress/review-log.jsonl`；複習追加日期、項目、評分、是否首次複習，統計頁顯示記錄開始後的次數、新學、連續天數、記得比例、12 週熱力圖和近 7 天。舊進度只存最後複習時間；目前進度匯出不含逐次紀錄，完整備份須保留 Vault 的 `progress/`。
- 作者 Vault 的 9 題中文填空已改成選擇題（含「纏綿」「泛起」），格式驗證通過；設定浮層調整層級避免被卡庫遮住。
- 卡庫狀態、固定欄位、關係新增、表單標籤及填空提示近期均有未提交改動；詳見 git diff 和 UI 規格。AI 出題 Prompt 已補強線索與不洩漏答案規則。
- 驗證：完整測試 186、lint、build、文件檢查通過；暫存 Vault 在桌面查看統計頁、桌面及 375px 查看設定浮層。手機統計畫面尚未充分驗證。使用者 Vault 的舊紀錄有 93 筆最後複習時間，不能推回逐次歷史。
- `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault，避免影響使用者資料。用 `git status --short` 確認既有未提交變更。

## 十步做了什麼（細節在各規格）

1. **壞檔隔離與「待修正」區**：`shared/vaultFiles.ts`、`server/vault.ts`、`/api/quarantine/fix|discard`、`QuarantineView`。
2. **agent 檢查回報**：Vault `review/<lexemeId>.json`、`shared/applyFinding.ts`、`/api/reviews/resolve`；流程 `docs/workflows/agent-card-review-workflow.md`。
3. **單字卡語言規則**：先選卡片語言、兩個定義欄、`noteTranslations`、下次複習的基準日。
4. **卡庫**：`shared/cardState.ts` 三狀態、`/api/progress/locked`、四分頁＋細分。
5. **同時學多個語言**：拿掉 `learnLang`，設定剩系統語言、`langs`、`lastLang`。同一輪也改了側欄分頁、彈出視窗、「紙本」配色、右邊的篩選欄（`FilterPicker`）、固定大小的翻面單字卡。
6. **翻譯可以選語言**：新增表單、卡庫「＋ 翻譯」、AI 批次預覽。
7. **卡片連結與書籤**：`src/bookmarks.ts`、`CardPeek`（複習卡背的連結與「詳細」）。
8. **合併兩個詞**：`shared/mergeLexemes.ts`＋`/api/lexemes/merge`。追加：題目說明文字以系統語言為鍵（`shared/questionText.ts`），缺的題目是已鎖定；題目卡大小固定、提示在下方、填空提示遮掉答案。
9. **AI 批次新增卡片**：`shared/cardBridge.ts`（Prompt、schema、解析、`matchForm`）、`/api/ai/cards`、`src/cardBatch.ts`（預設連法與 Draft，有測試）、`AiCardBatch`（卡庫右上角）。
10. 文件、TODO 收尾。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張以前「還沒學」的卡轉成學習中。沒轉之前它們是已鎖定，不進複習。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- 「合併後兩個一樣的意思合成一個」規則還沒和作者確認，在 `TODO.md`。
- 作者提過、還沒排的：題目的編輯與刪除、光譜型詞的排列、AI 建議關係、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
