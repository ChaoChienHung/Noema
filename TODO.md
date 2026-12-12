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
  - **Scope:** Concept + Lexeme + Concept Split 編輯器；選擇題、填空題（`{{blank}}` 語法，參考 Mentorion 的 `ManualQuestionComposer`）、閱讀測驗（Passage + 多題）；建立概念時可勾選要產生哪些方向的字卡。
  - **Acceptance:** 建立的內容走 `/api/import` 的同一套驗證寫入；錯誤顯示在對應欄位旁。

- [ ] P1 同義/反義詞可點擊跳轉
  - **Context:** 概念詳細已顯示相鄰一層的關係，但不能點。
  - **Acceptance:** 點擊相關詞時切換到該詞所屬的概念。

- [ ] P2 AI Provider 層與 Mode B
  - **Scope:** `server/`、`shared/`；依 [ai-provider-spec](docs/specs/ai-provider-spec.md)。
  - **Acceptance:** 在 `.env.local` 設定 `baseUrl`、`model`、API Key 後，前端能透過本機 API 送出 `LearningTaskRequest`；用假的 fetch 測試 request 格式與 HTTP 429 處理；Key 不會出現在任何 API 回應中。

- [ ] P2 AI 產生題目與字卡（Mode B）
  - **Acceptance:** 產生結果以交換格式回傳，走同一個匯入預覽與衝突處理流程。

- [ ] P2 Prompt Bridge（Mode A）
  - **Acceptance:**
    - 產生的 Prompt 要求外部 AI 只輸出交換格式 JSON。
    - 「複製並開啟 Web App」按鈕（Gemini / ChatGPT / Claude）。
    - 貼回內容走匯入流程；新內容進入 SRS。對話、故事本身不追蹤進度。

- [ ] P2 句型替換造句（Mode B）
  - **Acceptance:** 使用者用目前的 Concept 套入句型，AI 回傳正確與否與修正建議。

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
