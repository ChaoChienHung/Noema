# AGENTS

Noema（TypeScript 全端：Vite + React 19 前端、Hono 本機伺服器、zod schema；Node.js 22.12+；資料存成 Vault 資料夾裡的 JSON 檔）的根目錄 Agent 指示與**全 repo 不可退化條件**。共同術語、Repository Map、日常流程與唯一完整的文件分工表在 `README.md`；`docs/` 的分類與功能導覽在 `docs/README.md`。

## Related

- `README.md`：術語、Repository Map、日常工作流與文件分工表。
- `docs/`：規格、契約、流程、指南與技術現況；從 `docs/README.md` 進入。
- `skills/`：可攜任務流程（目前沒有）；依下方「文件與 Skills」的方式檢查。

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

- **先從索引進入（無條件）**：任何非瑣碎任務開始前，先做「文件與 Skills」的兩步（`docs/README.md` 路由、`skills/` 觸發條件），並讀 `README.md`（術語、Repository Map、文件分工）。接手工作時讀 `HANDOFF.md`（有掛載 Vault 就讀 Vault 的）並核對 `git status --short`。
- 修改某區域前，先讀 `docs/README.md` 指向的子系統契約；重用既有元件與 `src/styles/tokens.css` 的 design tokens。
- 文件要整體一致：編輯任何文件時讀前後章節，避免矛盾、重複或局部補丁。
- 收尾前檢查 diff、相關測試與使用者可見行為（UI 變更要看桌面與手機寬度）；回報驗證了什麼、沒驗證什麼。
- **合作方式**：把自己當成平等的合作者；不同意或看到風險就直說，並講出理由。不確定的事要標明是推測，看不出目的時先問。解釋原因時從事實一步步講到結論，不跳步。
- 進行中狀態改變或工作全部完成時更新 `HANDOFF.md`（有掛載 Vault 就寫 Vault 的，這個 repo 的保持空白範本；目標 <= 2,000 tokens，上限 6 KiB UTF-8）；不要抄 `TODO.md` 的待辦。
- **個人內容寫進 Vault**：掛載私有 Vault 時（`.env.local` 的 `NOEMA_VAULT`），先讀它的 `AGENTS.md` 與 `docs/`；使用者自己的偏好、寫作指南、草稿、筆記與進度都寫在那裡。只有任何人 clone 後都看得到、用得上的內容，才寫進這個 repo。沒有 Vault 時放不進 Git 的 `docs/local/`；不確定就當成個人內容。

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

## 文件與 Skills（Documentation & Skills）

本文件不放「任務 → 文件」的路由：路由集中在一處，才能持續增加而不讓本文件膨脹。沒有 Agent 會自動載入這兩個資料夾，所以任何非瑣碎任務開始前：

1. **`docs/`**：讀 `docs/README.md`，並打開它為這個任務指向的每份文件。新增路由時改 `docs/README.md`，不改本文件。
2. **`skills/`**：本 repo 目前沒有。新增後用 `grep -H '^description:' skills/*/SKILL.md` 列出觸發條件；描述中的 `Use when ...` 符合任務時，完整讀該 `SKILL.md` 並照做。

本 repo 專屬流程放 `docs/workflows/`；可攜、自足的流程放 `skills/`（放置規則見 `docs/README.md`）。

## Repo-wide non-regression invariants

- **單一 schema**：所有資料型別與驗證規則只定義在 `shared/model.ts`（zod），前端、伺服器與測試共用。契約見 `docs/specs/data-model-spec.md`。
- **詞義為核心的知識圖譜**：詞（Lexeme）有一到多個詞義（Sense），一個詞義就是一張單字卡；詞義之間用雙向、不遞移的關係連接（`synonym`、`antonym`、`contrast`），翻譯就是跨語言的 `synonym`，反義與容易混淆只能同語言。同義、翻譯、反義、推薦一律從圖推導（`shared/graph.ts`），不另外存。不再有語言無關的 Concept 層。畫面只顯示局部圖。
- **每張卡的內容只屬於那一個意思**：同一個詞的詞義不重疊；定義正式、完整、詳細；例句、搭配詞、用法說明與關係都對照**這張卡的定義**，不是對照詞。不論手動、AI、內容包或工具都一樣，工具也不得用「第幾個意思」猜對應。標準見 `docs/guide/sense-modeling-guide.md`〈一張合格的卡〉；AI Prompt 共用 `shared/cardBridge.ts` 的 `senseQualityRules`，會寫卡片內容的新 Prompt 一律附上，並加進 `tests/senseQuality.test.ts`。
- **單一寫入入口**：手動建立、AI 產生、Prompt Bridge 貼回與檔案匯入，全部經過 `shared/exchange.ts` 的驗證、合併與參照檢查，任何一步失敗都不寫入。
- **Vault 是單一 SQLite 資料庫**：內容與進度存在 `<vault>/noema.db`（Node 22 內建 `node:sqlite`，WAL 模式、外鍵約束、交易原子寫入）；匯入／匯出仍維持 JSON 交換格式（`shared/exchange.ts`）。ID 只允許 `ID_PATTERN` 的字元。預設 `./vault/` 在 `.gitignore` 內，個人資料不得進 Noema 主 repo。契約見 `docs/specs/vault-spec.md`。
- **內容與進度分離**：SRS 進度（Review State）存在 `progress/`，分開匯出；內容匯出檔不得含進度、設定或 API Key。使用者設定（系統語言、語言篩選）只存在瀏覽器。
- **靜態模組零 AI 依賴**：字卡、字母／音標、SRS、同義/反義詞、閱讀測驗、選擇題、填空題在沒有任何 API Key、離線時都要能完整使用。
- **統一 AI 介面與三軌 Strategy Pattern（Mode A Prompt Bridge ＋ Mode B Cloud LLM API ＋ Mode C Local LLM）**：任何導入 LLM 的功能（出題、用法補充、對話／翻譯審核及未來動態模組）必須共用同一套 `shared/` 的 Prompt／規則與 zod Schema SSOT，並實作三種執行策略：(1) 零 Key **Mode A（Prompt Bridge）**（可複製 Prompt 產生器 + 共用嚴格解析匯入）、(2) **Mode B（Cloud LLM API）**（OpenAI 相容端點）、(3) **Mode C（Local LLM）**（與 Mode B 共用 client，透過本機 OpenAI 相容 `baseUrl` 運作且可省略雲端 API Key；若無穩定原生 tool calling 則自動退回嚴格 JSON 解析）。動態模組只送出 `LearningTaskRequest`，各策略僅能微調輸出格式提示，不得複製業務邏輯或驗證規則。契約見 `docs/specs/ai-provider-spec.md`。
- **最小工具鏈**：`npm install && npm run dev` 就能在本機跑起來，不需要雲端帳號或其他語言的執行環境。只提交 source；`dist/`、`node_modules/` 留在 `.gitignore`。
- **`content/` 內容包必須能直接匯入**：由 `tests/content.test.ts` 檢查。

## Engineering discipline & tracking

- **收斂重複流程**：類似流程做到第二次時先找既有 workflow 或 skill，優先重用或改善；沒有合適的，repo 專屬流程放 `docs/workflows/`，可攜且可獨立觸發的放 `skills/`。記錄觸發條件、輸入、步驟、驗證與邊界，並更新相應入口；全 repo 護欄與權限邊界仍留在 `AGENTS.md`，可確定檢查的盡量自動化。
- **重複的糾正先問**：使用者第二次給同樣的糾正，或同樣的習慣出現第二次時，問要不要變成規則；同意後才寫，並放在適用範圍最小的地方。
- **把重複錯誤變成可執行檢查**：重現反覆出現的 bug 或 review 發現，盡可能收緊 schema 或模組邊界，並加上針對性的自動測試。只有無法可靠檢查的判斷才寫成文字規則。踩坑紀錄寫進 `docs/agents/provenance.md`。
- **文件分工**：`README.md`（文件分工）是唯一完整的檔案責任表；其他地方用一行連結過去。不複製逐檔清單或待辦；導覽改變時更新 `docs/README.md`，資料夾責任改變時才更新 `README.md` 的 Repository Map。
