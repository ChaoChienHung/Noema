# Vault 規格（Vault Spec）

Vault 是存放內容與進度的資料夾，設計成可以直接放進 Git repo。實作在 `server/vault.ts`；實體欄位見 [data-model-spec.md](data-model-spec.md)。

## 位置

- 由環境變數 `NOEMA_VAULT` 指定，相對路徑以 repo 根目錄為準；預設 `./vault`。
- 伺服器啟動時依序讀取 `.env.local`、`.env`（範本見 `.env.example`）。
- 預設的 `./vault/` 在 Noema 的 `.gitignore` 內。要用 Git 同步時，把 `NOEMA_VAULT` 指向另一個 repo（例：`../Noema-Vault`）。

## 檔案配置

```text
<vault>/
  vault.json                        { "format": "noema-vault", "version": 4 }
  lexemes/<lang>/<lexemeId>.json    { lexeme, senses[], relations[]?, links[]? }   詞、它的所有詞義、from 是這些詞義的關係、連到佔位卡的連結
  languages/<lang>/symbols.json     { symbols[] }              字母與音標，依 order 排序
  stories/<storyId>.json            { story }                  學習路線的故事（章、集、劇本、各語言的課）
  passages/<passageId>.json         { passage }
  questions/<questionId>.json       { question }
  progress/review-states.json       ReviewState[]
  progress/review-log.jsonl         每次複習一行 JSON（日期、卡片、評分、是否首次複習）
  progress/practice-sessions.json   PracticeSession[]
  review/<lexemeId>.json            ReviewReport               agent 檢查卡片的回報（選用，處理完刪除）
```

- 詞自己一個檔案，依語言分資料夾；詞義跟著詞。在不同電腦修改不同的詞時不會產生 Git 衝突。
- 詞義關係只存一筆：兩端排序後，存在 `from` 那個詞義所屬的詞檔，依 `from:type:to` 排序；沒有關係時省略 `relations`。
- 單字卡就是詞義，沒有另外的卡片檔。
- 字母一個語言一個檔案：數量固定、很少改，一個檔案比較好讀。
- 故事一個檔案：章與集是有順序的一整份劇本，多語言的台詞與課程都在裡面。題目還是一題一個檔案，用 `episodeId` 指回集。
- 進度放在 `progress/`，要分享內容但不分享進度時，排除這個資料夾即可。
- 複習紀錄只追加、不進內容匯出；現有進度匯出格式也不含此紀錄，備份完整歷史須保留 Vault 的 `progress/`。紀錄從功能啟用後開始，不能由最後複習時間還原歷史。
- `review/` 是外部 agent 檢查卡片後寫的建議（`shared/model.ts` 的 `reviewReportSchema`），不是內容：不進內容匯出檔，在「待修正 → 檢查發現」逐筆套用或忽略，每處理一筆就從檔裡拿掉，沒有剩下的就刪檔。格式錯的回報進待修正區。流程見 [agent-card-review-workflow.md](../workflows/agent-card-review-workflow.md)。
- API Key 與其他設定不放在 Vault。

## 寫入規則

- 首次啟動時若資料夾不存在，建立資料夾與 `vault.json`；已存在但 `vault.json` 格式或版本不符時拒絕啟動。
- **版本**：Vault 版本（`VAULT_VERSION`，目前 4）和交換格式版本（`EXCHANGE_VERSION`，2）分開。version 2 的 Vault 啟動時先收成連結（見下方〈未註冊的詞〉；升級時不看 id，所有沒內容的詞都當未註冊，先存 `placeholder-backup.json`）；version 3 → 4 只多了同詞族關係（`family`），資料不用轉換，啟動時只更新版本號。其他版本（version 1、或比 4 新）拒絕啟動、不動任何檔案。交換格式只是多了一種關係值，版本不變；舊版程式匯入含 `family` 的檔案會驗證失敗、不寫入。
- **未註冊的詞**（2026-12-17，`shared/placeholders.ts`）：新增別的詞時順帶出現的詞（翻譯、AI 帶出來的同義／反義）是**未註冊**的，使用者自己新增的詞（新增單字、AI 新增的那個詞、匯入）是**已註冊**的。
  - 未註冊的詞用語言＋拼法推出的 id（`lex.<lang>.p-<hash>`、`sense.<lang>.p-<hash>`；拼法去前後空白、NFC、不分大小寫），判斷未註冊看 id **也看內容**：推出來的 id、只有一個空的意思、詞本身沒有內容（`isUnregistered`、`ContentGraph.isUnregistered`）。舊版在原地補了內容的佔位卡保留推出來的 id，但已經是一張卡（卡庫列它、關係膠囊不標「未新增」）。已註冊的詞是隨機 id，沒有內容也是卡庫裡的鎖定卡，照樣有詞檔。
  - 未註冊的詞不建詞檔，存在連到它的詞檔的 `links`（`{ sense, type, lang, form }`，依這四個欄位排序）；讀 Vault 時依語言＋拼法聚合，還原成一個詞與一個意思，時間用連到它的詞裡最早的。條件（存檔時 `packPlaceholders`）：id 是推出來的、只有一個意思且除 id 與來源外沒有任何欄位、詞沒有詞源與語言特有欄位、標籤只有 `ai-made`／`manual`；沒有進度、題目、文章、練習、檢查回報或隱藏參照指到它；至少一條關係，而且另一端都不是未註冊的空詞（兩個空詞互連時都寫詞檔）。最後一條關係刪掉時，它跟著消失。
  - **註冊**：匯入或新增同語言、同拼法的詞時，匯入不把新詞併進未註冊的詞（`shared/exchange.ts`）。存檔時（`adoptPlaceholders`）新詞只有一個意思就把連到未註冊詞的關係全部接過去、未註冊的詞拿掉；有好幾個意思時不動，由使用者在詞的詳情選意思（`POST /api/placeholders/adopt { placeholderSenseId, senseId }`）。
  - 交換格式與匯出不變：匯出時未註冊的詞仍是完整的詞與意思。設計由來見 [placeholder-card-storage-design.md](../design/placeholder-card-storage-design.md)。
- **拆開多個詞寫在一起的詞**：每次啟動都檢查，有「A、B」這類詞時依 [data-model-spec.md](data-model-spec.md)「一個詞檔只放一個詞」拆開。拆之前把整份內容與進度寫成 `split-backup.json`，再寫回內容並把進度、練習紀錄指到拆出來的詞義；沒有要拆的就什麼都不動。伺服器啟動訊息列出拆了幾個詞。
- 寫入整份內容時：
  - 內容與磁碟上相同的檔案不重寫，避免無意義的 Git 變更。
  - 已不存在的詞、故事、文章、題目，刪除對應檔案；詞換了語言時，從舊語言資料夾移到新的。
  - **「待修正」的檔絕不覆蓋、不刪除**：要寫入的內容會蓋到待修正的檔時整個請求失敗（列出那個檔）；同步資料夾時跳過它們。只有修正 API 通過驗證後，才解除那一個檔的保護。
  - 載入時隱藏的參照（見下方）寫回檔案；待修正區清空後還接不上的參照不再寫回（清掉）。
  - 先寫暫存檔再 rename，避免寫到一半的檔案。

- JSON 以 2 空格縮排、結尾換行；進度依 `itemType:itemId` 排序，`practice-sessions.json` 依 `createdAt` 新到舊排序，讓 diff 穩定。手動封存的項目在進度裡多一個 `"archived": true`；FSRS 的穩定度與難度四捨五入到小數 4 位。舊的 SM-2 進度讀進來時自動換算，下次寫入時才變成新格式（[data-model-spec.md](data-model-spec.md)〈字卡與複習排程〉）。
- 寫入路徑以 ID 組成，寫入前再檢查一次 `ID_PATTERN`，不會寫到 Vault 外。
- 寫入操作排隊執行（`Vault.exclusive`），不會同時寫同一個檔案。
- **逐檔快取**（伺服器預設開啟，`NOEMA_CACHE=0` 關閉；2026-12-17）：記住每個檔上次讀到或寫入的原文與驗證結果。監看回報哪個檔變了就只丟那個檔，所以重讀 Vault 只讀有變的檔；存檔時原文一樣的檔不再去讀硬碟比對；自己寫入或刪除的檔立刻更新快取，不等監看事件。實測 5 萬個詞（66,667 個意思）：改一個意思後存檔 23 秒 → 0.5 秒，存檔後重讀 7 秒 → 0.9 秒；啟動時仍要整份讀一次（約 6 秒），`GET /api/vault` 一次回傳約 23 MB。

## 讀取與手動編輯

- 每次 API 請求都重新讀取 Vault，外部 `git pull` 或手動編輯後，重新整理頁面即可看到。
- 讀取時逐檔驗證（`shared/vaultFiles.ts` 的 `validateVaultFile`，前端的修正編輯器用同一套）：Git 衝突標記、JSON 語法（附行號）、schema、檔名與 ID、語言資料夾。
- **壞檔只隔離自己**：有問題的檔放進「待修正」區（`/api/vault` 的 `quarantine`：路徑、種類、原文、`lexemes/id/lex.id.air.json:senses[0].register` 這種「檔案:欄位」問題清單），其他檔照常載入。不在語言註冊表的語言資料夾整個列為一筆。待修正的內容不顯示、不進複習；它的複習進度留在 `progress/`，不刪。
- **參照先隱藏、不刪**：指向待修正內容（或已經不存在）的詞義關係、題目與文章的 `senseIds`、題目的 `passageId`／`episodeId`、字母的 `episodeId`，載入時先從內容拿掉（參照檢查才會過），寫入時補回檔案；檔修好後自然恢復。
- **修正與放棄**：`POST /api/quarantine/fix` 驗證這個檔 → 和其他內容合併（不能和其他檔重複）→ 參照檢查 → 寫入；`POST /api/quarantine/discard` 刪除這個檔（Vault 在 git 裡時可以還原）。
- `vault.json` 壞掉或版本不對仍然拒絕啟動；進度檔（`progress/`）格式錯誤也還是整個回報錯誤。設計由來見 [vault-quarantine-design.md](../design/vault-quarantine-design.md)。
- 檔名必須等於檔案內的 ID；詞與字母的 `lang` 必須等於所在資料夾；詞檔內的詞義 `lexemeId` 必須是該詞，關係的 `from` 必須是該檔的詞義之一。

## Git 衝突

- 同一個詞檔在兩邊都被修改時，Git 會產生衝突；有衝突標記的檔進「待修正」區，其他照常使用，解決後重新整理。
- 進度檔是單一檔案，兩台電腦都複習過時容易衝突；目前的建議是以較新的一方為準。之後可考慮改成每天一個檔案或每個項目一行。
