# 驗證規則

交付前依變更類型驗證；回報時分清楚「已驗證」與「未驗證」。命令以 `AGENTS.md` 的 Commands 為準。

- **所有程式變更**：
  - 先跑相關的測試檔，交接或跨模組變更前跑 `npm test`、`npm run lint`、`npm run build`。
  - 檢查 diff，確認沒有改到任務範圍外的檔案。

- **Schema 與交換格式**（`shared/model.ts`、`shared/exchange.ts`）：
  - 新欄位或新規則要有驗證器測試，包括錯誤輸入回報的路徑與訊息。
  - 匯出 → 匯入的 round-trip 測試必須通過。
  - 修改後 `content/` 的內容包仍要通過 `tests/content.test.ts`；不相容的修改要同時更新內容包與 `version` 規則。

- **Vault**（`server/vault.ts`）：
  - 測試用暫存資料夾，不碰 `./vault`。
  - 重複寫入相同內容不得改動檔案；驗證或參照失敗時不得寫入任何檔案。
  - 內容匯出不得含 Review State、設定或 API Key。

- **SRS**：排程邏輯是純函式，修改時補上對應的單元測試。
- **AI Provider**：
  - 用假的 fetch 測試 request 格式與錯誤處理（含 HTTP 429）。
  - 不在自動化測試中呼叫真實 API；API Key 不得出現在任何 API 回應中。

- **UI**：
  - 用 `NOEMA_VAULT=<暫存路徑> npm run dev` 實際操作受影響的流程，不寫進使用者的 Vault。
  - 檢查桌面與手機寬度（375px），以及瀏覽器主控台沒有錯誤。

- **靜態模組**：確認在未設定任何 API Key 時仍可使用。
