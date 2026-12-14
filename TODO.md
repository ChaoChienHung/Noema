# TODO

> 定位：給 `git pull` 下來的人自己使用的個人學習工具。上市相關方向見 [README.md 的 Future Direction](README.md#future-direction)。

## Task rules

- 每個 checkbox 一個任務，寫清楚結果與驗收條件。
- 只在會影響實作時記錄範圍與依賴。
- 長期想法留在這裡，直到被接受、否決或完成。

## Task classification

- `P0..P4` 表示重要性與影響，不是實作成本。
- `Agent-friendly`：規則與驗收清楚，可以少量確認就交給 Agent。
- `Author-driven`：取決於作者的判斷、品味、命名、方向或寫作意圖。

## Agent-friendly

- [ ] P1 題目練習畫面
  - **Context:** 選擇題、填空題、閱讀測驗的資料模型與驗證已完成，還沒有練習畫面。
  - **Scope:** `src/modules/`；複習結果用 `itemType: "question"` 寫進 Review State。
  - **Acceptance:** 能依到期順序練習題目；填空題比對 `{{答案}}`；答完顯示 `explanation`；閱讀測驗先顯示文章再出題。

- [ ] P1 手動建立內容
  - **Scope:** Concept、Lexeme、Sense、概念關係的編輯器（新增詞時可搜尋並連到既有概念）；選擇題、填空題（`{{blank}}` 語法，參考 Mentorion 的 `ManualQuestionComposer`）、閱讀測驗（Passage + 多題）。
  - **Acceptance:** 建立的內容走 `/api/import` 的同一套驗證寫入；錯誤顯示在對應欄位旁。

- [ ] P1 介面多語化
  - **Context:** 系統語言目前只影響翻譯，介面文字固定是中文。
  - **Scope:** `src/` 的介面字串集中到一個語言檔，依 `systemLang` 顯示；先支援 `zh-Hant`、`en`、`id`、`ko`。
  - **Acceptance:** 切換系統語言後，所有介面文字跟著改變；缺少的翻譯退回英文。

- [ ] P2 韓文用言變化
  - **Context:** 形容詞與動詞只存辭書形（크다），實際文本（例如韓漫對白）多半是變化後的形式（커요、큰）。
  - **Scope:** 韓文 Lexeme 的 `langData` 記錄變化類型；練習畫面能從變化形找回辭書形。可能放進語言包（`languages/ko/`）的文法部分。
  - **Acceptance:** 看到 커요 能查到 크다 的概念頁。

- [ ] P2 韓文拼字練習與收尾音
  - **Context:** 字母卡只練單一字母；讀韓文還要會把字母拼成音節（ㄱ + ㅏ = 가）與收尾音（받침）的唸法。
  - **Acceptance:** 有離線可用的音節拼讀練習，題目從字母包自動組合。

- [ ] P3 字母卡的語音品質
  - **Context:** 瀏覽器語音合成唸單一字母或 KK 符號不可靠，所以目前只朗讀例詞。
  - **Acceptance:** 每個字母有可靠的發音（例如內容包附錄音檔，或選定的語音設定）。

- [ ] P2 反方向字卡（產出）
  - **Context:** 目前字卡是「看學習語言的詞 → 想意思」（辨識）。
  - **Acceptance:** 可選擇加入「看系統語言或圖片 → 說出學習語言的詞」的卡片，進度與辨識卡分開記；單語模式下不提供。

- [ ] P2 詞的局部視圖
  - **Context:** 目前局部圖以概念為中心；從詞出發看它的所有意思也很有用。
  - **Acceptance:** 點擊詞時顯示該詞所有詞義與各自連到的概念。

- [ ] P2 通用的 `LearningTaskRequest`
  - **Scope:** `server/ai.ts`、`shared/`；依 [ai-provider-spec](docs/specs/ai-provider-spec.md)。AI 出題已有自己的請求格式（`shared/questionBridge.ts`），之後的 task 再收斂成 `LearningTaskRequest`。
  - **Acceptance:** 前端能透過本機 API 送出 `LearningTaskRequest`；用假的 fetch 測試 request 格式與 HTTP 429 處理；Key 不會出現在任何 API 回應中。

- [ ] P2 AI 產生字卡（Mode A / B）
  - **Acceptance:** 沿用 AI 出題的 Prompt / 解析方式，產生結果以交換格式回傳，走同一個匯入預覽與衝突處理流程。

- [ ] P2 Prompt Bridge 的「複製並開啟 Web App」
  - **Acceptance:** 出題 Prompt 旁加按鈕（Gemini / ChatGPT / Claude）：複製後開新分頁；對話、故事的 Prompt 也用同一套。

- [ ] P2 句型替換造句（Mode B）
  - **Acceptance:** 使用者用目前的 Concept 套入句型，AI 回傳正確與否與修正建議。

- [ ] P2 每個 Vault 檔案帶 `kind` 與 `schemaVersion` 標頭
  - **Context:** 目前一個實體一個檔，以最外層的鍵（如 `"question"`）區分類型；版本只存在 `vault.json` 與匯出檔，整個 Vault 共用一個版本。字卡仍從概念、詞與詞義推導，不另存成檔。
  - **Scope:** `shared/model.ts` 改成以 `kind`、`schemaVersion` 判別的 schema，各類型可以個別遷移；`server/vault.ts` 讀寫；`shared/exchange.ts` 與 AI 出題的解析共用同一套。這會改 Vault 結構與交換格式，開工前要和作者確認，並附上現有 Noema-Vault 的遷移。
  - **Acceptance:** 每個檔案都寫成 `{ "kind", "schemaVersion", "data" }`；舊格式的 Vault 能自動遷移；未知類型或較新版本的檔案只把該檔標成唯讀並警告，App 仍可使用；有對應測試。

- [ ] P2 Vault 損壞時的提示
  - **Context:** 目前 Vault 有壞檔時整個 App 只顯示錯誤清單。
  - **Acceptance:** 錯誤畫面說明可能原因（Git 衝突標記、手動編輯錯誤）與修正方式。

- [ ] P3 前端 bundle 拆分
  - **Context:** zod 隨 `shared/` 進入前端 bundle（約 330 KB）。本機工具影響不大，有需要再處理。

## Author-driven

- [ ] P1 第一批種子內容
  - **Decision needed:** 先做哪個主題（例：食物、家庭、地點）與多少個 Concept。
  - **Acceptance:** `content/` 有一個可匯入的內容包，通過 `tests/content.test.ts`。

- [ ] P2 句型清單
  - **Decision needed:** 三種語言各自的基本句型，以及如何對應到 Concept。

- [ ] P2 進度檔的 Git 衝突策略
  - **Decision needed:** 兩台電腦都複習過時 `progress/review-states.json` 容易衝突。選項：維持單檔並以較新為準、改成每個項目一行（JSON Lines）、或每天一個檔案。

## Discussion

- Mode C：本地 LLM（Ollama / LM Studio）。小模型的印尼文能力還不夠，先擱置。
- 每個動態模組可個別指定 A/B/C 模式。
- HTTP 429 或本地 LLM 連不上時，自動提示改用 Prompt Bridge。
- 進階造句、對話練習、故事/對話產生的 App 內版本。
- 對話練習的滑動視窗（6–8 輪）+ 摘要。
- 各語言文法模組（印尼文詞綴、中文量詞/「了」、英文時態/冠詞）。
- 「同步」按鈕：由本機伺服器在 Vault 裡執行 `git add`、`commit`、`pull`、`push`。
- Chrome Side Panel 擴充功能。
- 新增語言：西班牙文、法文。
- Vault 規模與伺服器記憶體快取：用假資料量過（每個概念 4 種語言的詞，都有定義與例句）。1,000 個概念（約 5,000 檔）讀整個 Vault 要 0.4 秒；5,000 個概念（約 25,000 檔）要 2.4–2.7 秒，內容沒變的存檔要 3.9 秒，建圖譜索引只要 14 ms。檔案數不是問題，一個詞一個檔還能減少 Git 衝突。瓶頸在每個 API 請求都重讀整個 Vault。可能做法：不改檔案結構，只在 `server/vault.ts`、`server/app.ts` 加記憶體快取。啟動時讀一次；自己寫入時直接更新快取，只寫有變動的檔案；外部改動（git pull、手動編輯）用檔案監看或修改時間偵測後重讀，維持「重新整理就看得到」。磁碟區塊會把小檔撐大（25,000 檔約佔 98 MB），實際內容小得多，不構成問題。
