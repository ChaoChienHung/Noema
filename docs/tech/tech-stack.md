# 技術棧（Tech Stack）

選擇理由見 [design-journal.md](../design/design-journal.md)。版本以 `package.json` 為準。

| 用途 | 選擇 |
| --- | --- |
| 執行環境 | Node.js 22.12+（Vite、Vitest、Hono 的最低需求） |
| 前端 | React 19 + TypeScript，Vite 建置與開發伺服器 |
| 手機 App | Capacitor 8（`android/`），包裝同一份前端；見 [device-sync-spec.md](../specs/device-sync-spec.md) |
| 本機伺服器 | Hono + `@hono/node-server`，用 `tsx` 直接執行 TypeScript |
| Schema 與驗證 | zod（`shared/model.ts`，前後端共用） |
| 資料儲存 | Vault 資料夾內的 JSON 檔（Node `fs`） |
| 測試 | Vitest；伺服器測試用 `app.request()` 直接呼叫路由，Vault 用暫存資料夾 |
| Lint | oxlint + `tsc -b` |
| 開發時並行啟動 | concurrently（API 伺服器 + Vite） |

## 設定檔

- `tsconfig.app.json`：前端（`src/`、`shared/`），bundler 模式。
- `tsconfig.node.json`：伺服器、測試與設定檔（`server/`、`shared/`、`tests/`、`vite.config.ts`），nodenext 模式。
- `vite.config.ts`：React plugin、`/api` 代理到本機伺服器、Vitest 設定。
- `.env.example`：`NOEMA_VAULT`、`NOEMA_PORT` 的範本；實際值放 `.env.local`（不提交）。

## Import 慣例

- 相對 import 一律寫 `.ts` / `.tsx` 副檔名（nodenext 與 `tsx` 都需要）。
- `shared/` 不 import `node:*` 或瀏覽器專屬 API。
