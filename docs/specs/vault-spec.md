# Vault 規格（Vault Spec）

Vault 是存放內容與進度的資料夾，設計成可以直接放進 Git repo。實作在 `server/vault.ts`；實體欄位見 [data-model-spec.md](data-model-spec.md)。

## 位置

- 由環境變數 `NOEMA_VAULT` 指定，相對路徑以 repo 根目錄為準；預設 `./vault`。
- 伺服器啟動時依序讀取 `.env.local`、`.env`（範本見 `.env.example`）。
- 預設的 `./vault/` 在 Noema 的 `.gitignore` 內。要用 Git 同步時，把 `NOEMA_VAULT` 指向另一個 repo（例：`../Noema-Vault`）。

## 檔案配置

```text
<vault>/
  vault.json                        { "format": "noema-vault", "version": 2 }
  lexemes/<lang>/<lexemeId>.json    { lexeme, senses[], relations[]? }   詞、它的所有詞義、from 是這些詞義的關係
  languages/<lang>/symbols.json     { symbols[] }              字母與音標，依 order 排序
  stories/<storyId>.json            { story }                  學習路線的故事（章、集、劇本、各語言的課）
  passages/<passageId>.json         { passage }
  questions/<questionId>.json       { question }
  progress/review-states.json       ReviewState[]
  progress/practice-sessions.json   PracticeSession[]
```

- 詞自己一個檔案，依語言分資料夾；詞義跟著詞。在不同電腦修改不同的詞時不會產生 Git 衝突。
- 詞義關係只存一筆：兩端排序後，存在 `from` 那個詞義所屬的詞檔，依 `from:type:to` 排序；沒有關係時省略 `relations`。
- 單字卡就是詞義，沒有另外的卡片檔。
- 字母一個語言一個檔案：數量固定、很少改，一個檔案比較好讀。
- 故事一個檔案：章與集是有順序的一整份劇本，多語言的台詞與課程都在裡面。題目還是一題一個檔案，用 `episodeId` 指回集。
- 進度放在 `progress/`，要分享內容但不分享進度時，排除這個資料夾即可。
- API Key 與其他設定不放在 Vault。

## 寫入規則

- 首次啟動時若資料夾不存在，建立資料夾與 `vault.json`；已存在但 `vault.json` 格式或版本不符時拒絕啟動。
- **從 version 1 自動升級**：`vault.json` 是 version 1 時，啟動時讀取舊的 `concepts/` 與詞檔，依 [data-model-spec.md](data-model-spec.md)「從 version 1 遷移」轉換內容與進度。轉換結果驗證失敗就拒絕啟動、不改任何檔案；成功時先把舊資料寫成 `migration-backup-v1.json`，再寫入新內容、刪除 `concepts/`、把 `vault.json` 改成 version 2。伺服器啟動訊息列出捨棄的關係與進度數量。
- **拆開多個詞寫在一起的詞**：每次啟動都檢查，有「A、B」這類詞時依 [data-model-spec.md](data-model-spec.md)「一個詞檔只放一個詞」拆開。拆之前把整份內容與進度寫成 `split-backup.json`，再寫回內容並把進度、練習紀錄指到拆出來的詞義；沒有要拆的就什麼都不動。伺服器啟動訊息列出拆了幾個詞。
- 寫入整份內容時：
  - 內容與磁碟上相同的檔案不重寫，避免無意義的 Git 變更。
  - 已不存在的詞、故事、文章、題目，刪除對應檔案；詞換了語言時，從舊語言資料夾移到新的。
  - 先寫暫存檔再 rename，避免寫到一半的檔案。

- JSON 以 2 空格縮排、結尾換行；進度依 `itemType:itemId` 排序，`practice-sessions.json` 依 `createdAt` 新到舊排序，讓 diff 穩定。已熟練的項目在進度裡多一個 `"mastered": true`。
- 寫入路徑以 ID 組成，寫入前再檢查一次 `ID_PATTERN`，不會寫到 Vault 外。
- 寫入操作排隊執行（`Vault.exclusive`），不會同時寫同一個檔案。

## 讀取與手動編輯

- 每次 API 請求都重新讀取 Vault，外部 `git pull` 或手動編輯後，重新整理頁面即可看到。
- 讀取時逐檔驗證；有錯時回報 `lexemes/id/lex.id.air.json:senses[0].register` 這種「檔案:欄位」路徑，並拒絕載入，直到修正。
- 檔名必須等於檔案內的 ID；詞與字母的 `lang` 必須等於所在資料夾；詞檔內的詞義 `lexemeId` 必須是該詞，關係的 `from` 必須是該檔的詞義之一。

## Git 衝突

- 同一個詞檔在兩邊都被修改時，Git 會產生衝突，需要手動解決後再啟動。
- 進度檔是單一檔案，兩台電腦都複習過時容易衝突；目前的建議是以較新的一方為準。之後可考慮改成每天一個檔案或每個項目一行。
