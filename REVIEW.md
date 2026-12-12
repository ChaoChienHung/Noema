# REVIEW

## Awaiting review

- [ ] Repo 文件骨架
  - **Delivered:** 根文件（`AGENTS.md`、`README.md`、`TODO.md`、`HANDOFF.md`、`REVIEW.md`）、`docs/`（README、specs、rules、workflows、design、tech、agents）、`skills/README.md`。架構參考 Ludwigia。
  - **Evidence:** `AGENTS.md` < 12 KiB、`HANDOFF.md` < 6 KiB；文件間的相對連結都指向存在的檔案。
  - **Review focus:** `AGENTS.md` 的不可退化條件是否符合你的想法。

- [ ] 本機伺服器 + Vault + 匯入/匯出 + 字卡 SRS（第一版可執行的 App）
  - **Delivered:**
    - 架構：TypeScript 全端（React + Hono + zod），資料存在 Vault 資料夾的 JSON 檔，一個概念一個檔案；`NOEMA_VAULT` 可指向獨立 Git repo。
    - `shared/`：資料模型 schema、交換格式驗證/合併/參照檢查/篩選、SM-2、語言註冊表。
    - `server/`：Vault 讀寫（只寫有變的檔案、原子寫入、ID 即檔名的安全檢查）與 API。
    - `src/`：複習、概念瀏覽（含概念拆分與同義/反義詞）、匯入/匯出（含衝突選擇）三個畫面。
    - `content/sample-food.json`：米/飯/稻 ↔ beras/nasi/padi 等範例內容包。
  - **Evidence:**
    - `npm test` 25 個測試通過（交換格式、SM-2、Vault round-trip、重複匯入不改檔、錯誤不寫入、手改壞檔回報檔名與欄位、內容包可匯入）。
    - `npm run lint`、`npm run build` 通過。
    - 用暫時的 Vault 在瀏覽器實際操作：載入範例、貼上有衝突的 JSON 並選「使用匯入」、複習一張字卡（進度檔正確寫入）、概念頁在 375px 寬度正常；主控台沒有錯誤。
  - **Review focus:**
    - 架構從純前端改成本機伺服器 + Vault，理由見 `docs/design/design-journal.md`。
    - Vault 檔案配置（`docs/specs/vault-spec.md`），特別是「詞、拆分、字卡放在概念檔裡」與進度檔是單一檔案。
    - 資料模型欄位（`shared/model.ts`、`docs/specs/data-model-spec.md`）。
    - 畫面只是最小可用版本，樣式與互動還沒細修。
