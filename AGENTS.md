# AGENTS

Noema（TypeScript 全端：Vite + React 19 前端、Hono 本機伺服器、zod schema；Node.js 22.12+；資料存成 Vault 資料夾裡的 JSON 檔）的根目錄 Agent 指示與**全 repo 不可退化條件**。共同術語、Repository Map、日常流程與唯一完整的文件分工表在 `README.md`；`docs/` 的分類與功能導覽在 `docs/README.md`。

## Commands

先跑最小的相關檢查；交接或跨模組變更前跑完整守門：

```bash
npx vitest run tests/<name>.test.ts   # 單一測試檔
npm run lint                          # oxlint + tsc -b 型別檢查
npm run build                         # 型別檢查 + 產生 dist/
npm test                              # 完整測試（vitest run）
npm run dev                           # 本機開發（API :5174 + Vite :5173）
```

手動測試時用暫時的 Vault，不要寫進使用者的 `./vault`：`NOEMA_VAULT=<暫存路徑> npm run dev`。

## Boundaries

### Always

- 編輯前讀 `README.md`（術語、Repository Map、文件分工）與 `docs/README.md`（功能導覽）；接手工作時檢查 `HANDOFF.md` 與 `git status --short`。
- 修改某區域前，先讀 `docs/README.md` 指向的子系統契約；重用既有元件與 `src/styles/tokens.css` 的 design tokens。
- 文件要整體一致：編輯任何文件時讀前後章節，避免矛盾、重複或局部補丁。
- 收尾前檢查 diff、相關測試與使用者可見行為（UI 變更要看桌面與手機寬度）；回報驗證了什麼、沒驗證什麼。
- 進行中狀態改變或工作全部完成時更新 `HANDOFF.md`（目標 <= 2,000 tokens，上限 6 KiB UTF-8）；不要抄 `TODO.md` 的待辦。

### Ask first

- 安裝新依賴、刪除資料、push 或部署（任務已授權者除外）。
- 契約不明確，或修正會跨子系統變成大型重構：先回報已驗證的事實與最小可行選項，再詢問缺的決定。
- 修改交換格式或 Vault 檔案結構（欄位、檔案配置、`version`）：會影響使用者已存在的 Vault 與匯出檔。

### Never

- 提交 secrets、API Key、token、憑證或帶敏感參數的 URL；API Key 只放 `.env.local`，不寫進 Vault、不寫進匯出檔。
- 手改 `dist/` 等建置產物，或在 `shared/model.ts` 之外另寫一份資料型別。
- 把 `TODO.md` 或 `REVIEW.md` 中未指派的項目當成要接手的進行中工作。
- 讓前端直接讀寫檔案或直接呼叫 LLM endpoint；前端一律透過 `src/api.ts` 呼叫本機 API，伺服器一律透過 `server/vault.ts` 讀寫 Vault。
- 寫死顏色、endpoint URL 或語言清單；分別放在 design tokens、Provider 設定與 `shared/languages.ts`。

## Documentation & Skills

細部規則交給專門文件，保留每條規則但不讓根文件膨脹。

`docs/` 包含：

- 規格與架構（`specs/`）、必須遵守的契約與護欄（`rules/`）
- 本 repo 的逐步流程（`workflows/`）、判斷指南（`guide/`）、填寫範本（`templates/`）
- 設計理由（`design/`）、實作現況（`tech/`）、可攜的 Agent 套組（`agents/`）

編輯前用 `docs/README.md` 找相關文件與子系統契約。

`skills/` 包含：

- 可攜、自足、能帶到任何 repo 使用的 skill（`SKILL.md`，可選 `references/`、`scripts/`、`assets/`）
- 不放本 repo 專屬流程：那些放 `docs/workflows/`（放置規則見 `docs/README.md`）

用 `skills/README.md` 找適用的 skill 與其 `SKILL.md` 入口。

## Repo-wide non-regression invariants

- **單一 schema**：所有資料型別與驗證規則只定義在 `shared/model.ts`（zod），前端、伺服器與測試共用。契約見 `docs/specs/data-model-spec.md`。
- **概念為核心的知識圖譜**：詞（Lexeme）透過詞義（Sense）多對多連到語言無關的概念（Concept），概念之間用有型別的關係連接。同義、反義、一詞多義、概念拆分一律從圖推導（`shared/graph.ts`），不另外存。語言特有的文法不得塞進 Concept 模型。畫面只顯示局部圖。
- **單一寫入入口**：手動建立、AI 產生、Prompt Bridge 貼回與檔案匯入，全部經過 `shared/exchange.ts` 的驗證、合併與參照檢查，任何一步失敗都不寫入。
- **Vault 是 Git 友善的檔案**：一個概念一個 JSON 檔，內容沒變就不重寫，輸出順序穩定。ID 同時是檔名，只允許 `ID_PATTERN` 的字元。預設 `./vault/` 在 `.gitignore` 內，個人資料不得進 Noema 主 repo。契約見 `docs/specs/vault-spec.md`。
- **內容與進度分離**：SRS 進度（Review State）存在 `progress/`，分開匯出；內容匯出檔不得含進度、設定或 API Key。使用者設定（系統語言、學習語言）只存在瀏覽器。
- **靜態模組零 AI 依賴**：字卡、字母／音標、SRS、同義/反義詞、閱讀測驗、選擇題、填空題在沒有任何 API Key、離線時都要能完整使用。
- **統一 AI 介面**：動態模組只送出 `LearningTaskRequest`；Mode B 與 Mode C 共用同一個 OpenAI 相容 client，切換只改 `baseUrl` 與 `model`。契約見 `docs/specs/ai-provider-spec.md`。
- **最小工具鏈**：`npm install && npm run dev` 就能在本機跑起來，不需要雲端帳號或其他語言的執行環境。只提交 source；`dist/`、`node_modules/` 留在 `.gitignore`。
- **`content/` 內容包必須能直接匯入**：由 `tests/content.test.ts` 檢查。

## Engineering discipline & tracking

- **把重複錯誤變成可執行檢查**：重現反覆出現的 bug 或 review 發現，盡可能收緊 schema 或模組邊界，並加上針對性的自動測試。只有無法可靠檢查的判斷才寫成文字規則。踩坑紀錄寫進 `docs/agents/provenance.md`。
- **文件分工**：`README.md`（文件分工）是唯一完整的檔案責任表；其他地方用一行連結過去。不複製逐檔清單或待辦；導覽改變時更新 `docs/README.md`，資料夾責任改變時才更新 `README.md` 的 Repository Map。
