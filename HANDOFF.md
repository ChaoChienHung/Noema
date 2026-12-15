# Handoff

## Snapshot

- Updated: 2026-12-15. Branch: `main`。
- Stopping point: 將 Noema 學習練習拆分為三軌（頂層仍為 5 格分頁，於「複習」頁內切換）：(1) **SM-2 單題複習**（`ReviewView` + `reviewQueue.ts` 支援混合單題流與 `全部/單字卡/選擇/填空/改寫/字母` 篩選，排除閱讀題組，只用 SM-2 追蹤複習中與已熟練）；(2) **閱讀測驗**（`ReadingView`，離線以 Passage 題組為單位作答與記分）；(3) **實戰練習**（`PracticeView`，對話／翻譯經 Prompt Bridge 或 `POST /api/ai/practice-review` 審核）。閱讀與實戰紀錄獨立存於 `progress/practice-sessions.json`（`POST/DELETE /api/practice-sessions` 並納入進度匯出匯入，向下相容舊版進度檔）。尚待作者審查與真實瀏覽器驗收。前項 AI 出題見 `REVIEW.md`。本機 `.env.local` 指向 `../Noema-Vault`。
- 2026-12-14 追加：新增 `npm run dev:lan`（Vite `--host`），手機在同一網路（熱點）可用電腦區網 IP 開啟；API 仍只聽 127.0.0.1。已用暫時 Vault 驗證區網 IP 的頁面、`/api/health`、`/api/vault` 為 200，API 直連區網被拒；尚未在實機手機上操作。Tailscale 記在 `TODO.md` Discussion。
- 2026-12-14 再追加（未提交）：多選題 `multi_select`、Vault 記憶體快取（`fs.watch` 失效，`NOEMA_CACHE=0` 可關）、Vault 損壞提示、Prompt Bridge「複製並開啟」、複習篩選窄螢幕修正；細節與驗證見 `REVIEW.md` 第一項。vitest 98、lint、build 通過。
- Working tree: 用 `git status --short` 確認。

## In-progress work

- 2026-12-15（未提交）：**移除 Concept，改以詞義為核心**，交換格式與 Vault 升 `version` 2。細節、驗證與待審重點見 `REVIEW.md` 第一項；背景見 [docs/design/sense-centric-model-design.md](docs/design/sense-centric-model-design.md)。
  - 作者的 `../Noema-Vault` 還是 version 1：**下次用 `npm run dev` 啟動時會自動升級**（先寫 `migration-backup-v1.json`）。建議作者先在 Vault repo commit 一次再啟動，升級後用 `git diff` 檢查。Agent 沒有對它跑過遷移。
  - 第二階段（多語言 embedding 推薦）在 `TODO.md`。

其他：作者提過、還沒做：題目的編輯與刪除；光譜型詞的排列；AI 建議關係；對話裡的單字一鍵加成字卡；字卡頁編輯與刪除；中韓印的台詞與文法課程；第二個故事。
