# Handoff

## Snapshot

- Updated: 2026-12-13. Branch: `main`。
- Stopping point: 「內容」頁加上「新增題目」：手動輸入，或 AI 新增題目（用 LLM API 產生——沒設定 `NOEMA_AI_BASE_URL`、`NOEMA_AI_MODEL` 時鎖住；或產生 Prompt 貼到任何 LLM，再把回答貼回解析）。三種來源先進待匯入清單，一次匯入多題，寫入走 `/api/import`。Prompt 與解析在 `shared/questionBridge.ts`，client 在 `server/ai.ts`，契約見 `docs/specs/ai-provider-spec.md` 的〈AI 出題〉。交換格式與 Vault 結構沒有改。`npm test`（84）、lint、build 通過，瀏覽器用暫時 Vault 在桌面與 375px 操作過；沒有用真的 LLM API 測。已 commit，等待作者審查（`REVIEW.md`）。之前的狀態：學習路線（故事 → 章 → 集）、字卡頁、單字卡要有系統語言的定義才解鎖，都已 commit。本機 `.env.local` 指向 `../Noema-Vault`。
- Working tree: 用 `git status --short` 確認。

## In-progress work

None。作者提過、還沒做：題目的編輯與刪除；光譜型詞的排列；AI 建議關係；對話裡的單字一鍵加成字卡；字卡頁編輯與刪除；中韓印的台詞與文法課程；第二個故事。
