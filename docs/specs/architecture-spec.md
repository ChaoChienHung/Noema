# 架構規格（Architecture Spec）

Noema 是在本機執行的 TypeScript 全端 App：React 前端 + Hono 本機伺服器，資料存在 Vault 資料夾的 JSON 檔。精確資料結構見 [data-model-spec.md](data-model-spec.md)，Vault 檔案配置見 [vault-spec.md](vault-spec.md)，AI 呼叫見 [ai-provider-spec.md](ai-provider-spec.md)。

## 分層

```text
瀏覽器
  React 畫面（src/modules/、src/components/）
     │  只透過 src/api.ts
     ▼
本機伺服器（server/，預設 127.0.0.1:5174）
  路由（server/app.ts）
     ├── shared/exchange.ts   驗證、合併、參照檢查、篩選（唯一的批次寫入流程）
     ├── shared/graph.ts      從知識圖譜推導局部視圖（同義、反義、多義、細分）
     ├── shared/srs.ts        SM-2 排程（純函式）
     ├── server/vault.ts      讀寫 Vault 檔案（唯一碰檔案的地方）
     └── AI Provider（待實作） Mode B / C 經由伺服器呼叫，API Key 留在 .env.local
     ▼
Vault 資料夾（預設 ./vault，可指向獨立 Git repo）
```

- `shared/` 前後端共用，不得 import `node:*` 或瀏覽器專屬 API。
- 開發時 Vite（:5173）把 `/api` 轉到本機伺服器；`npm start` 時伺服器同時提供 `dist/` 與 `/api`。
- 伺服器只綁 `127.0.0.1`，不對外開放。
- 每次 API 請求都從磁碟重新載入 Vault，所以在外部 `git pull` 或手改 Vault 後，重新整理頁面就會反映。寫入操作由 `Vault.exclusive` 排隊執行。

## API

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/health` | 健康檢查 |
| GET | `/api/vault` | 取得全部內容、待修正清單（`quarantine`）、檢查回報（`reviews`）、進度與 Vault 路徑 |
| POST | `/api/quarantine/fix` | 修正「待修正」區的一個檔：`{ path, text, dryRun? }`。驗證 → 合併（不能和其他檔重複）→ 參照檢查 → 寫入，只解除這個檔的保護；不在待修正區回 404 |
| POST | `/api/reviews/resolve` | 處理檢查回報的一筆建議：`{ lexemeId, index, apply }`。`apply` 時用 `shared/applyFinding.ts` 套用、參照檢查後寫入；套用不了（卡已經改過、`other`）回 409 並保留這筆。之後把這筆從回報拿掉，沒有剩下的就刪檔 |
| POST | `/api/quarantine/discard` | 放棄「待修正」區的一個檔：`{ path }`，刪除；不在待修正區回 404 |
| GET | `/api/export?tag=&lang=` | 匯出內容（交換格式），可依標籤與語言篩選 |
| GET | `/api/export/progress` | 匯出進度檔 |
| POST | `/api/import` | 匯入內容：`{ file, resolutions?, defaultResolution?, dryRun? }` |
| POST | `/api/import/progress` | 匯入進度檔；同一項目以較新的 `lastReviewedAt` 為準。只接受目前的 version |
| POST | `/api/relations/delete` | 移除一條詞義關係：`{ from, type, to }`（兩個方向都算同一條）；找不到回 404。新增關係走 `/api/import` |
| POST | `/api/lexemes/delete` | 刪除一個詞：`{ lexemeId, dryRun? }`。連同它的詞義、兩端連到這些詞義的關係、這些詞義的複習進度一起刪；題目、文章、練習紀錄只拿掉 `senseIds` 參照、本身保留（`shared/deleteLexeme.ts`）。`dryRun` 只回傳影響（`impact`）給確認畫面；找不到回 404 |
| POST | `/api/review` | 記錄一次複習：`{ itemType, itemId, rating }`（`itemType` 為 `sense`、`symbol` 或 `question`），回傳新的 Review State |
| GET | `/api/ai/status` | LLM API（Mode B / C）是否設定好：`{ available, model? }`；不回傳端點與 API Key |
| POST | `/api/ai/questions` | 用 LLM API 出題：`{ senseIds, types, count, learnLang, systemLang, notes?, tags? }`，回傳解析好的交換格式 `{ file, reply }`，**不寫入**；未設定回 409、端點錯誤回 502、回答驗證失敗回 422（附 `issues` 與原文 `reply`） |
| POST | `/api/progress/locked` | 解鎖或鎖回去：`{ itemType, itemId, locked }`（`shared/srs.ts` 的 `setLocked`）。解鎖沒有進度的卡建立今天到期的進度；有 `locked` 旗標的拿掉旗標接著原本的排程；鎖回去加上旗標、排程保留（沒有進度就什麼都不存，回 null） |
| POST | `/api/progress/mastered` | 標成已熟練或取消：`{ itemType, itemId, mastered, restart? }`；取消時 `restart` 為 true 重新計算，否則接續原本的排程 |

錯誤回應格式：`{ error: string, issues?: { path, message }[] }`。驗證錯誤回 400；Vault 內檔案損壞回 500，`issues[].path` 以 `檔案:欄位路徑` 標示。

## 模組

| 模組 | 類型 | 狀態 |
| --- | --- | --- |
| 學習路線：故事 → 章 → 集，小說式劇本、各語言的文法說明、每集的練習 | 靜態 | 已實作（第一個故事英文版完整，中韓印只有字母與骨架課程） |
| SRS 複習：練習題（依內容換題型）與單字卡兩副牌、快捷鍵、下次間隔預覽、瀏覽器語音朗讀、365 天後詢問已熟練 | 靜態 | 已實作 |
| 複習紀錄與統計：逐次紀錄、每日數量、連續天數與熱力圖 | 靜態 | 已實作；歷史從啟用紀錄開始 |
| 字卡管理：篩選、已熟練勾選（取消時接續或重新計算）、新增單字 | 靜態 | 已實作（還不能編輯或刪除既有的卡） |
| 字母與音標：韓文字母、注音符號、英文 KK 音標、印尼文發音 | 靜態 | 已實作（`content/languages/`） |
| 卡庫：每個詞依意思分成定義組，各有同義、翻譯、反義、容易混淆、推薦單字與局部圖（可點擊跳轉、可新增與移除關係） | 靜態 | 已實作 |
| 系統語言設定、語言篩選（同時學多個語言） | 靜態 | 已實作（介面文字尚未多語化） |
| 匯入/匯出（含衝突處理） | 靜態 | 已實作 |
| 選擇題、填空題、句子改寫 | 靜態 | 已實作（學習路線與複習） |
| 閱讀測驗練習 | 靜態 | 資料模型已有，畫面待實作 |
| 新增題目：手動輸入（選擇、填空挖空、改寫），先進待匯入清單再一次匯入 | 靜態 | 已實作（「內容」頁；還不能編輯或刪除既有題目） |
| 內容編輯器（編輯既有的詞、詞義與其他內容） | 靜態 | 待實作 |
| 句型替換造句、進階造句 | 動態 | 待實作（預設 Mode B） |
| 對話練習、故事/對話產生 | 動態 | 待實作（預設 Mode A） |
| AI 產生題目 | 動態 | 已實作：Prompt Bridge（產生 Prompt、貼回解析）與 LLM API（沒設定時鎖住）；結果走同一個待匯入清單與匯入流程 |
| AI 產生字卡 | 動態 | 待實作（結果走匯入流程） |

靜態模組在沒有 API Key、離線時必須完整可用。
