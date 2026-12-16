# Handoff

## Snapshot

- Updated: 2026-12-15. Branch: `main`。
- Stopping point: 將 Noema 學習練習拆分為三軌（頂層仍為 5 格分頁，於「複習」頁內切換）：(1) **SM-2 單題複習**（`ReviewView` + `reviewQueue.ts` 支援混合單題流與 `全部/單字卡/選擇/填空/改寫/字母` 篩選，排除閱讀題組，只用 SM-2 追蹤複習中與已熟練）；(2) **閱讀測驗**（`ReadingView`，離線以 Passage 題組為單位作答與記分）；(3) **實戰練習**（`PracticeView`，對話／翻譯經 Prompt Bridge 或 `POST /api/ai/practice-review` 審核）。閱讀與實戰紀錄獨立存於 `progress/practice-sessions.json`（`POST/DELETE /api/practice-sessions` 並納入進度匯出匯入，向下相容舊版進度檔）。尚待作者審查與真實瀏覽器驗收。前項 AI 出題見 `REVIEW.md`。本機 `.env.local` 指向 `../Noema-Vault`。
- 2026-12-14 追加：新增 `npm run dev:lan`（Vite `--host`），手機在同一網路（熱點）可用電腦區網 IP 開啟；API 仍只聽 127.0.0.1。已用暫時 Vault 驗證區網 IP 的頁面、`/api/health`、`/api/vault` 為 200，API 直連區網被拒；尚未在實機手機上操作。Tailscale 記在 `TODO.md` Discussion。
- 2026-12-14 再追加（未提交）：多選題 `multi_select`、Vault 記憶體快取（`fs.watch` 失效，`NOEMA_CACHE=0` 可關）、Vault 損壞提示、Prompt Bridge「複製並開啟」、複習篩選窄螢幕修正；細節與驗證見 `REVIEW.md` 第一項。vitest 98、lint、build 通過。
- Working tree: 用 `git status --short` 確認。

## In-progress work

- 2026-12-15：移除 Concept、詞義為核心（version 2）已提交（64878ee）並 push；審查重點見 `REVIEW.md`。第二階段（多語言 embedding 推薦）在 `TODO.md`。
- 2026-12-15（未提交）：**翻譯一個詞一個 + UI 優化**，細節見 `REVIEW.md` 第一項。
  - `shared/splitForms.ts`：「A、B（說明）」拆成多個詞；交換格式寫入前套用，Vault 每次啟動檢查（有拆時先寫 `split-backup.json`）。
  - **作者的 `../Noema-Vault` 已經被拆過**：作者自己開著的 `npm run dev`（tsx watch）在 agent 改伺服器時熱重載，22:44 對它跑了拆詞（141 個翻譯詞 → 單一詞，備份 `split-backup.json`）。那一版留下的舊註記「匯入時寫作「…」」與後來的「原本寫作「…」」都已依作者指示清掉；拆詞現在不留註記。Vault 的變更還沒在 Vault repo commit。
  - 新增單字只問系統語言的定義；加用法說明、例句翻譯；詞庫可編輯詞義（`SenseEditor`）。
  - 規劃完成、未實作（作者暫緩）：`docs/design/card-language-design.md`（系統語言定義必填、原文定義選填的語言規則）、`docs/design/vault-quarantine-design.md`（壞檔隔離）、`docs/design/card-library-design.md`（卡庫三狀態、四分頁、卡片連結與書籤、同時學多語言）；對應任務與 Markdown、題目連結、複習紀錄、每日學習模式都已寫進 `TODO.md`。
  - 複習同詞錯開；詞庫一詞多義時有整詞摘要；學習路線分頁先收起（`ROADMAP_ENABLED`）。
  - 詞庫可以刪除詞（垃圾桶 → 確認影響 → 刪）。
  - 移除 version 1 支援（`migrate.ts` 刪除，舊版明確拒絕）。
  - 詞庫加「補充用法與例句」（AI 批次補 note 與例句，預覽後寫入）。
  - 「字卡」分頁併進「詞庫」（狀態篩選、已熟練在每個意思上）；字母與題目卡在「內容」。

其他：作者提過、還沒做：題目的編輯與刪除；光譜型詞的排列；AI 建議關係；對話裡的單字一鍵加成字卡；字卡頁編輯與刪除；中韓印的台詞與文法課程；第二個故事。
