# Vault 規格（Vault Spec）

Vault 是存放內容與進度的資料夾，設計成可以直接放進 Git repo。實作在 `server/vault.ts`；實體欄位見 [data-model-spec.md](data-model-spec.md)。

## 位置

- 由環境變數 `NOEMA_VAULT` 指定，相對路徑以 repo 根目錄為準；預設 `./vault`。
- 伺服器啟動時依序讀取 `.env.local`、`.env`（範本見 `.env.example`）。
- 預設的 `./vault/` 在 Noema 的 `.gitignore` 內。要用 Git 同步時，把 `NOEMA_VAULT` 指向另一個 repo（例：`../Noema-Vault`）。

## 檔案配置

```text
<vault>/
  vault.json                    { "format": "noema-vault", "version": 1 }
  concepts/<conceptId>.json     { concept, lexemes[], splits[], cards[] }
  passages/<passageId>.json     { passage }
  questions/<questionId>.json   { question }
  relations.json                Relation[]
  progress/review-states.json   ReviewState[]
```

- 詞、概念拆分、字卡跟著所屬概念放在同一個檔案；在不同電腦修改不同概念時不會產生 Git 衝突。
- 進度放在 `progress/`，要分享內容但不分享進度時，排除這個資料夾即可。
- API Key 與其他設定不放在 Vault。

## 寫入規則

- 首次啟動時若資料夾不存在，建立資料夾與 `vault.json`；已存在但 `vault.json` 格式或版本不符時拒絕啟動。
- 寫入整份內容時：
  - 內容與磁碟上相同的檔案不重寫，避免無意義的 Git 變更。
  - 已不存在的概念、文章、題目，刪除對應檔案。
  - 先寫暫存檔再 rename，避免寫到一半的檔案。

- JSON 以 2 空格縮排、結尾換行；進度依 `itemType:itemId` 排序，讓 diff 穩定。
- 寫入路徑以 ID 組成，寫入前再檢查一次 `ID_PATTERN`，不會寫到 Vault 外。
- 寫入操作排隊執行（`Vault.exclusive`），不會同時寫同一個檔案。

## 讀取與手動編輯

- 每次 API 請求都重新讀取 Vault，外部 `git pull` 或手動編輯後，重新整理頁面即可看到。
- 讀取時逐檔驗證；有錯時回報 `concepts/concept.water.json:lexemes[0].lang` 這種「檔案:欄位」路徑，並拒絕載入，直到修正。
- 檔名必須等於檔案內的 ID；概念檔內不得有屬於其他概念的項目。

## Git 衝突

- 同一個概念檔在兩邊都被修改時，Git 會產生衝突，需要手動解決後再啟動。
- 進度檔是單一檔案，兩台電腦都複習過時容易衝突；目前的建議是以較新的一方為準。之後可考慮改成每天一個檔案或每個項目一行。
