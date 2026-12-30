# REVIEW

## Awaiting review

- [ ] 手機離線複習、離線新增單字與自動同步（2026-12-30）
  - **Delivered:** 每台裝置可在「設定 → 離線使用」打開；程式與卡庫存在裝置上，評分與新增單字先存下來，連得到電腦時自動同步。規則見 `docs/specs/offline-sync-spec.md`，做法見 `docs/tech/offline-sync.md`。Vault 多一張表 `sync_batches`。
  - **Evidence:** `tests/offlineSync.test.ts`；用完整大小的卡庫複本與桌面版 Chrome（375px 與 1280px）實際停掉伺服器試過：打開、複習、加字、重新整理、回應遺失後重送、兩邊都複習、換版更新、移除離線資料。同步後裝置與電腦的內容、進度、統計逐字相同。
  - **Not verified:** 真的手機、iOS Safari、真的 Tailscale 連線；手機儲存空間不足時的行為。
  - **Review focus:** 兩邊都複習過時取較近的複習日；封存與說的熟練度一律以電腦為準。

- [ ] 內建擴充包共用字庫、對應卡庫已有的卡（2026-12-24）
  - **Delivered:** 字庫與名單（`content/library/`、`content/packs/`），GRE 搬入；內建包打開時才向本機伺服器取；卡庫已有的字用自己的卡、鎖定的卡只補空欄、「仍要加入」；`pack` 工具寫進字庫，新增 `add` 與 `export`。規則見 `docs/specs/data-model-spec.md`。
  - **Evidence:** 搬移前後 1,000 詞、1,074 詞義、322 條關係逐筆相同；`tests/packLibrary.test.ts`、`tests/packEdit.test.ts`、`tests/content.test.ts`；暫存 Vault 在桌面與 375px 實際按過挑選、補卡、仍要加入、全部加入。用 20 張高中卡確認：加入高中包後，TOEFL、IELTS 也顯示已加入。網頁程式由 1.89 MB 降到 0.96 MB。
  - **Not verified:** 瀏覽器列出 4,000 字的包順不順（伺服器以 9,000 字的假資料量過，各步都在 0.1 秒內）。
  - **Review focus:** 兩邊都只有一個意思就當成同一張卡，可能誤判，靠「仍要加入」補救（只在列表樣式顯示）。

- [ ] 用手機連電腦使用 Noema：手機版面、加入主畫面、Tailscale（2026-12-23，離線另列）
  - **Delivered:**
    - 手機版面：上方列由約 155px 縮成 56px；設定視窗不再跑出畫面；修正篩選選單重疊、實戰頁橫向溢出、目標詞彙清單過寬、卡庫列表釋義被擠掉；放大按鈕與可點範圍；輸入框 16px；安全區；複習的卡片與評分按鈕同一畫面。規則見 `docs/specs/ui-design-spec.md`。
    - 加入主畫面：`public/manifest.webmanifest`、四個 PNG 圖示、`index.html` 的 meta；沒有 service worker。
    - Tailscale：`NOEMA_ALLOWED_HOSTS` 同時套用到 API 守門與 Vite，忽略萬用寫法；`npm start` 加上壓縮與快取標頭。步驟見 `README.md`。
  - **Evidence:** 測試（`localGuard`、`webManifest`）、lint、build 通過；暫存 Vault 在 375px 與 1280px 逐頁看過；用假的 `Host` 標頭確認只放行設定的主機。
  - **Not verified:** 真的手機、iOS Safari 的全螢幕與安全區、真的 Tailscale 連線。
  - **Review focus:** 手機上評分改成一列四個、複習途中不顯示頁面標題、局部圖不畫釋義；主畫面圖示沿用綠色 favicon，和介面的赤陶色不同。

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