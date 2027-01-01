# 架構規格（Architecture Spec）

Noema 是在本機執行的 TypeScript 全端 App：React 前端 + Hono 本機伺服器，資料存在 Vault 資料夾的 JSON 檔。精確資料結構見 [data-model-spec.md](data-model-spec.md)，Vault 檔案配置見 [vault-spec.md](vault-spec.md)，AI 呼叫見 [ai-provider-spec.md](ai-provider-spec.md)。

## 分層

```text
瀏覽器
  React 畫面（src/modules/、src/components/）
     │  只透過 src/api.ts
     ▼
本機伺服器（server/，預設 127.0.0.1:5174）
  路由（server/app.ts；AI 的在 server/aiRoutes.ts）
     ├── shared/exchange.ts   驗證、合併、參照檢查、篩選（唯一的批次寫入流程）
     ├── shared/graph.ts      從知識圖譜推導局部視圖（同義、反義、多義、細分）
     ├── shared/srs.ts        FSRS 排程（純函式；公式在 shared/fsrs.ts）
     ├── server/vault.ts      讀寫 Vault 檔案（唯一碰檔案的地方）
     └── server/ai.ts         Mode B / C 呼叫模型，API Key 留在 .env.local
     ▼
Vault 資料夾（預設 ./vault，可指向獨立 Git repo）
```

- `shared/` 前後端共用，不得 import `node:*` 或瀏覽器專屬 API。
- 開發時 Vite（:5173）把 `/api` 轉到本機伺服器；`npm start` 時伺服器同時提供 `dist/` 與 `/api`（回應有 gzip 壓縮；`dist/assets/` 長期快取，其他檔案每次確認，重新 build 後手機才拿得到新版）。
- 可以加入手機主畫面（`public/manifest.webmanifest` 與 PNG 圖示，來源是 `public/favicon.svg`）；每台裝置可以自己打開離線使用，見 [offline-sync-spec.md](offline-sync-spec.md)。
- 伺服器只綁 `127.0.0.1`，不對外開放。
- 沒有登入，所以 `/api` 有守門（`server/localGuard.ts`）：POST 一定要 `Content-Type: application/json`（別的網站不能免預檢送出寫入請求）；Host 與 Origin 只能是 localhost、`*.localhost`、IP 位址或 `NOEMA_ALLOWED_HOSTS` 列出的名稱（擋 DNS rebinding）；`Sec-Fetch-Site: cross-site` 一律拒絕。原理見 [local-api-security.md](../tech/local-api-security.md)。
- 本機伺服器預設快取 Vault 並監看檔案變更，`NOEMA_CACHE=0` 可停用快取。伺服器的寫入操作由 `Vault.exclusive` 排隊執行。複習頁另以[前端佇列](../tech/optimistic-update.md)依序送出評分。

## API

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/health` | 健康檢查 |
| GET | `/api/vault` | 取得全部內容、待修正清單（`quarantine`）、檢查回報（`reviews`）、進度、每張單字卡與每一題的作答統計（`answers`）與 Vault 路徑 |
| POST | `/api/quarantine/fix` | 修正「待修正」區的一個檔：`{ path, text, dryRun? }`。驗證 → 合併（不能和其他檔重複）→ 參照檢查 → 寫入，只解除這個檔的保護；不在待修正區回 404 |
| POST | `/api/reviews/resolve` | 處理檢查回報的一筆建議：`{ lexemeId, index, apply }`。`apply` 時用 `shared/applyFinding.ts` 套用、參照檢查後寫入；套用不了（卡已經改過、`other`）回 409 並保留這筆。之後把這筆從回報拿掉，沒有剩下的就刪檔 |
| POST | `/api/quarantine/discard` | 放棄「待修正」區的一個檔：`{ path }`，刪除；不在待修正區回 404 |
| GET | `/api/export?tag=&lang=` | 匯出內容（交換格式），可依標籤與語言篩選 |
| GET | `/api/export/progress` | 匯出進度檔 |
| GET | `/api/packs` | 內建擴充包的清單：名稱、還沒加入的數量與狀態，對照目前的 Vault（`shared/packLibrary.ts`、`server/contentLibrary.ts`） |
| GET | `/api/packs/:id` | 一個內建包的內容，已對應到使用者的卡；`fill` 是要補空欄位的卡，`twins` 是可以「仍要加入」的卡。`?only=<詞義 id>` 只取字庫的那一張。加入走 `/api/import` |
| POST | `/api/import` | 匯入內容：`{ file, resolutions?, defaultResolution?, dryRun? }` |
| POST | `/api/import/progress` | 匯入進度檔；同一項目以較新的 `lastReviewedAt` 為準。只接受目前的 version |
| POST | `/api/relations/delete` | 移除一條詞義關係：`{ from, type, to }`（兩個方向都算同一條）；找不到回 404。新增關係走 `/api/import` |
| POST | `/api/senses/delete` | 刪除一個意思：`{ senseId, dryRun? }`（卡庫所有操作的單位都是意思）。連同它的複習進度一起刪；是詞的最後一個意思時詞也刪，**關係留著**、改接到同拼法的未註冊詞（重新新增時自動接回）；詞還有其他意思時，那個意思的關係才跟著刪；題目、文章、練習紀錄只拿掉 `senseIds` 參照、本身保留（`shared/deleteSense.ts`）。`dryRun` 只回傳影響（`impact`，含 `lexemeDeleted`）給確認畫面；找不到回 404 |
| POST | `/api/senses/delete-many` | 一次刪好幾個意思（卡庫批次刪除）：`{ senseIds, dryRun? }`，規則同上，整批一次寫入（`deleteSenses`）；`impact` 的關係（`relations` 刪掉的、`relationsKept` 留下的）、題目只算一次，`lexemesDeleted` 是整個詞一起刪的數目；有一個 ID 找不到就整批不刪、回 404 |
| POST | `/api/questions/delete` | 刪除題目：`{ questionIds, dryRun? }`，題目檔與它的複習進度一起刪；文章、集數與複習紀錄不動（題目自己記 `passageId`／`episodeId`，沒有別的內容以 ID 參照題目；`shared/deleteQuestion.ts`）。`dryRun` 只回傳影響（`impact.reviewStates`）；有一個 ID 找不到就整批不刪、回 404。編輯題目不另開入口，走 `/api/import`（`resolutions: incoming`） |
| POST | `/api/senses/merge` | 合併同一個詞的兩個意思：`{ sourceId, targetId, dryRun? }`，`sourceId` 拿掉、併進 `targetId`（規則見 data-model-spec〈合併同一個詞的兩個意思〉，`shared/mergeSenses.ts`）。`dryRun` 只回傳影響；不同詞或同一個意思回 400、找不到回 404 |
| POST | `/api/review` | 記錄一次複習：`{ itemType, itemId, grade, anchor?, guard? }`（`itemType` 為 `sense`、`symbol` 或 `question`；`grade` 1 忘了、2 困難、3 記得、4 簡單），回傳新的 Review State；題目另外帶 `linked`（一起更新的單字進度）。還沒到期又答對時不更新，回傳原本的進度（見 [data-model-spec.md](data-model-spec.md)〈題目更新單字〉）。選填 `guard: { at, previous }` 供[背景評分](../tech/optimistic-update.md)重送去重，前次時間不符回 409 |
| GET | `/api/sync` | 離線裝置確認連得到電腦：`{ version }` |
| POST | `/api/sync` | 離線同步：`{ version, contentHash?, batch? }`，套用一批紀錄（同一批只套用一次）並回傳最新快照；版本不同回 409。見 [offline-sync-spec.md](offline-sync-spec.md) |
| GET | `/api/ai/status` | LLM API（Mode B / C）是否設定好：`{ available, model? }`；不回傳端點與 API Key |
| POST | `/api/ai/questions` | 用 LLM API 出題：`{ senseIds, types, count, learnLang, systemLang, notes?, tags? }`，回傳解析好的交換格式 `{ file, reply }`，**不寫入**；未設定回 409、端點錯誤回 502、回答驗證失敗回 422（附 `issues` 與原文 `reply`） |
| POST | `/api/ai/explain` | 作答後的 AI 解析：`{ question, passage?, userAnswer?, correct?, systemLang, followup? }`（題目可以還沒存），回傳 Markdown `{ explanation, reply }`，**不寫入**；錯誤碼同上（[ai-provider-spec.md](ai-provider-spec.md)〈題目解析與類似題〉） |
| POST | `/api/ai/similar` | 延伸練習：同上的原題欄位加 `{ count, types?, notes? }`，回傳解析好的交換格式 `{ file, reply }`，**不寫入**（作答後由前端勾選再送 `/api/import`） |
| POST | `/api/progress/archived` | 封存或取消封存一張卡：`{ itemType, itemId, archived }`（`shared/srs.ts` 的 `setArchived`）。封存加上 `archived`、排程保留（沒有進度的也存一筆）；取消封存拿掉旗標接著原本的排程，沒有進度的建立今天到期的進度 |
| POST | `/api/progress/start` | 一次把很多張封存的卡加入複習：`{ items }`；複習中的不動，回傳 `{ started }` |
| POST | `/api/progress/archive` | 一次封存很多張複習中的卡：`{ items }`；排程保留，回傳 `{ changed }` |

錯誤回應格式：`{ error: string, issues?: { path, message }[] }`。驗證錯誤回 400；Vault 內檔案損壞回 500，`issues[].path` 以 `檔案:欄位路徑` 標示。

## 模組

| 模組 | 類型 | 狀態 |
| --- | --- | --- |
| 篇章：文法點的說明、練習與複習 | 靜態 | 已實作（只有英文，說明只有中文版） |
| 篇章：故事 → 章 → 集，小說式劇本、每集的練習 | 靜態 | 已實作，等故事重寫，目前鎖住 |
| 複習（FSRS）：練習題（依內容換題型）與單字卡兩副牌、四級評分與快捷鍵、下次間隔預覽、瀏覽器語音朗讀、升到已熟練時提示 | 靜態 | 已實作 |
| 複習紀錄與統計：逐次紀錄、每日數量、連續天數、熱力圖與題目重點前 10 名 | 靜態 | 已實作；歷史從啟用紀錄開始 |
| 字卡管理：篩選（含已熟練）、封存與加入複習、熟練度、新增單字 | 靜態 | 已實作 |
| 字母與音標：韓文字母、注音符號、英文 KK 音標、印尼文發音 | 靜態 | 已實作（`content/languages/`） |
| 卡庫：每個詞依意思分成定義組，各有同義、翻譯、反義、容易混淆、推薦單字與局部圖（可點擊跳轉、可新增與移除關係） | 靜態 | 已實作 |
| 系統語言設定、語言篩選（同時學多個語言） | 靜態 | 已實作（介面文字尚未多語化） |
| 匯入/匯出（含衝突處理） | 靜態 | 已實作 |
| 選擇題、填空題、句子改寫 | 靜態 | 已實作（篇章與複習） |
| 閱讀測驗練習 | 靜態 | 資料模型已有，畫面待實作 |
| 新增題目：手動輸入（選擇、填空挖空、改寫），先進待匯入清單再一次匯入 | 靜態 | 已實作（「內容」頁；還不能編輯或刪除既有題目） |
| 內容編輯器（編輯既有的詞、詞義與其他內容） | 靜態 | 待實作 |
| 句型替換造句、進階造句 | 動態 | 待實作（預設 Mode B） |
| 對話練習、故事/對話產生 | 動態 | 待實作（預設 Mode A） |
| AI 產生題目 | 動態 | 已實作：Prompt Bridge（產生 Prompt、貼回解析）與 LLM API（沒設定時鎖住）；結果走同一個待匯入清單與匯入流程 |
| AI 產生字卡 | 動態 | 待實作（結果走匯入流程） |

靜態模組在沒有 API Key、離線時必須完整可用。
