# Handoff

## Snapshot

- Updated: 2026-12-14. Branch: `main`。
- Stopping point: 將 Noema 學習練習拆分為三軌（頂層仍為 5 格分頁，於「複習」頁內切換）：(1) **SM-2 單題複習**（`ReviewView` + `reviewQueue.ts` 支援混合單題流與 `全部/單字卡/選擇/填空/改寫/字母` 篩選，排除閱讀題組，只用 SM-2 追蹤複習中與已熟練）；(2) **閱讀測驗**（`ReadingView`，離線以 Passage 題組為單位作答與記分）；(3) **實戰練習**（`PracticeView`，對話／翻譯經 Prompt Bridge 或 `POST /api/ai/practice-review` 審核）。閱讀與實戰紀錄獨立存於 `progress/practice-sessions.json`（`POST/DELETE /api/practice-sessions` 並納入進度匯出匯入，向下相容舊版進度檔）。尚待作者審查與真實瀏覽器驗收。前項 AI 出題見 `REVIEW.md`。本機 `.env.local` 指向 `../Noema-Vault`。
- Working tree: 用 `git status --short` 確認。

## In-progress work

None。作者提過、還沒做：題目的編輯與刪除；光譜型詞的排列；AI 建議關係；對話裡的單字一鍵加成字卡；字卡頁編輯與刪除；中韓印的台詞與文法課程；第二個故事。
