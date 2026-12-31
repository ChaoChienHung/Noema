# Vault 規格（Vault Spec）

Vault 是存放學習內容與個人進度的資料夾，底層為單一 SQLite 檔案 `<vault>/noema.db`（使用 Node 22.12+ 內建 `node:sqlite`，零額外依賴）。實作在 `server/vault.ts`（舊版 JSON 唯讀遷移器在 `server/legacyJsonVault.ts`）；實體欄位見 [data-model-spec.md](data-model-spec.md)。

## 位置

- 由環境變數 `NOEMA_VAULT` 指定，相對路徑以 repo 根目錄為準；預設 `./vault`。
- 伺服器啟動時依序讀取 `.env.local`、`.env`（範本見 `.env.example`）。
- 預設的 `./vault/` 在 Noema 的 `.gitignore` 內。備份可指向另一個 private repo（例：`../Noema-Vault`），但 SQLite 為二進位檔，不支援雙向 Git 自動合併；跨裝置請以單向備份或 JSON 匯出／匯入交換。

## 檔案配置

```text
<vault>/
  noema.db                SQLite 資料庫（WAL 模式、外鍵約束）
  noema-v<版本>-backup-<時間>.db  升級資料庫版本前的複本（確認無誤後可自行刪除，不必進 Git）
  legacy-json-backup/     由舊版 JSON Vault 自動遷移時保留的舊檔備份（確認無誤後可自行刪除）
```

### 資料表概覽（`SQLITE_SCHEMA_VERSION = 4`）

- `meta`：`format = 'noema-vault'`、`schema_version`（整數）。
- `lexemes`、`senses`、`relations`：詞、詞義與對稱關係（建有 `(lang, form_lower)`、`created_at`、`(lexeme_id, sort_order)`、`to_id` 索引）。
- `symbols`、`grammar_points`、`stories`、`passages`、`questions`、`question_links`：字母、文法點、故事、閱讀文章與題目（含題目連到意思、文章與文法點的關聯表與索引）。
- `review_states`、`review_log`、`practice_sessions`：個人 SRS 複習進度、逐筆複習紀錄與實戰練習紀錄（與內容分開匯出）。
- `sync_batches`：收過的離線同步批次（ID、時間、ID 對照），用來擋掉重送；見 [offline-sync-spec.md](offline-sync-spec.md)。打開 Vault 時自動建立，不升版本。
- `review_reports`：外部 agent 檢查卡片的建議（不進內容匯出）。
- `notes`：個人學習筆記（`id`、`title`、`content`、`pinned`、`created_at`、`updated_at`，不進內容匯出）。
- `lexemes_fts`、`questions_fts`：SQLite FTS5（`trigram` tokenizer）全文檢索虛擬表，支援 `/api/library` 與 `/api/questions` 後端分頁與搜尋。
- API Key 與使用者介面設定不放在 Vault。

## 初始化、遷移與寫入規則

- **全新 Vault**：目錄不存在或為空時，建立資料夾與 `noema.db`，寫入 `meta`。
- **舊版 JSON Vault 自動遷移**：若目錄內尚無 `noema.db` 但存在 `vault.json`（version 2、3、4），`init()` 會以 `server/legacyJsonVault.ts` 讀取所有內容、進度、複習紀錄、練習紀錄與檢查回報（必要時同步拆開多詞合一與轉換 v2 佔位詞），在單一 SQLite 交易內寫入 `noema.db`，再把舊 JSON 資料夾與檔案移至 `legacy-json-backup/`。version 1 或不支援的版本拒絕啟動且不動檔案。
- **資料庫升級**：`schema_version` 較舊時，`init()` 先用 `VACUUM INTO` 複製一份，再於單一交易內轉換；失敗就整批還原並拿掉複本。1 → 2 把 `question_senses` 換成 `question_links`，題目的 `senseIds` 換成 `links`；2 → 3 替只有題目有進度的意思補上進度（[sense-review-spec.md](sense-review-spec.md)）；3 → 4 多了 `grammar_points`，既有資料不變。CLI 的唯讀指令不會升級，會請使用者先開 Noema。
- **版本保護**：`noema.db` 的 `schema_version` 若高於程式支援版本，拒絕啟動。
- **交易安全**：`saveContent`、`saveProgress`、`appendReviewLog`、`savePracticeSessions`、`saveReviewReport` 一律在 `BEGIN IMMEDIATE` 交易內執行，任何驗證或外鍵檢查失敗即 `ROLLBACK`，不留下半套狀態。寫入透過 `Vault.exclusive` 排隊。
- **只寫有變的列**：`saveContent` 收整份內容，在交易裡先和資料庫現有的列比對，只新增、修改、刪除有差異的列（含 FTS 索引）；結果和整份重寫一樣。先寫入再刪除，搬到別的詞的意思才不會跟著舊的詞被外鍵連帶刪掉。
- **未註冊的詞（佔位詞）**：沿用 [placeholder-card-storage-design.md](../design/placeholder-card-storage-design.md) 的語意——`saveContent` 自動執行 `adoptPlaceholders`（新註冊同拼法且只有一個意思的詞時自動接上關係），並清除已沒有任何關係與引用的孤兒佔位詞。
- **待確認的關係**：未註冊的詞在卡庫已經有同拼法的詞、而且合起來有好幾個意思時，連到它的關係是「待確認」。不另外存狀態，由 `ContentGraph.unsureWord` 推導，所以 Vault 與交換格式都沒有新欄位。使用者逐條選意思（`POST /api/placeholders/adopt` 帶 `relation`），選完就是一般的關係。匯入檔裡未註冊的詞不併進已有的詞，避免多出空的意思。
- **匯出與匯入**：維持 JSON 交換格式（`shared/exchange.ts`），內容匯出不含進度、複習紀錄、練習紀錄與檢查回報。
