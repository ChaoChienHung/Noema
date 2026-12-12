# AI Provider 規格（AI Provider Spec）

> 狀態：尚未實作。MVP 先做 Mode A 與 Mode B；Mode C 列在 `TODO.md` 的 Discussion。

動態模組只送出 `LearningTaskRequest`，由 AI Provider 層依使用者設定決定用哪個模式執行。Mode B 與 Mode C 經由本機伺服器呼叫，API Key 只存在伺服器讀取的 `.env.local`，前端拿不到。

## LearningTaskRequest

```ts
interface LearningTaskRequest {
  task:
    | 'pattern_substitution'   // 句型替換造句
    | 'advanced_sentence'      // 進階造句
    | 'conversation'           // 對話練習
    | 'story_generation'       // 故事/對話產生
    | 'content_generation'     // 產生題目、字卡（輸出交換格式）
  learnLang: string            // 學習語言
  systemLang: string           // 解說用的系統語言；和 learnLang 相同時用單語解說
  concepts: { conceptId: string; gloss: string; forms: Record<string, string[]> }[] // 相關概念與各語言詞形
  userInput?: string           // 使用者的造句或回覆
  history?: { role: 'user' | 'assistant'; content: string }[] // 對話用
  options?: Record<string, unknown> // 例：句型 ID、難度、題數
}
```

每個 `task` 對應一份 Prompt 範本，Mode A 與 Mode B 使用同一份範本。型別定案後放進 `shared/`。

## Mode A — Prompt Bridge

- 把 Prompt 範本與 `LearningTaskRequest` 編成一段可貼上的文字。
- 「複製並開啟」按鈕：複製到剪貼簿，再開新分頁到使用者選的 Web App（Gemini、ChatGPT、Claude）。
- `content_generation` 的 Prompt 必須要求外部 AI 只輸出 [交換格式](data-model-spec.md#exchange-format) 的 JSON；使用者貼回後走匯入流程。
- 對話、故事只在外部 Web App 進行，App 不追蹤進度，SRS 也不依賴 Mode A。

## Mode B — Cloud API

- 本機伺服器呼叫 OpenAI 相容的 `POST {baseUrl}/chat/completions`，前端只呼叫本機 API。
- 設定放 `.env.local`：`NOEMA_AI_BASE_URL`、`NOEMA_AI_MODEL`、`NOEMA_AI_API_KEY`（名稱待實作時確認）。
  - 例：Gemini `https://generativelanguage.googleapis.com/v1beta/openai`、OpenRouter `https://openrouter.ai/api/v1`、Groq `https://api.groq.com/openai/v1`。

- 需要結構化輸出時要求 JSON，並在寫入前用和匯入相同的驗證器檢查；驗證失敗就顯示錯誤，不寫入。
- 對話練習在 Mode B 執行時，只送最近 6–8 輪，加上更早內容的摘要。

## Mode C — Local LLM

- 與 Mode B 共用同一個 client，只換 `baseUrl` 與 `model`（例：Ollama `http://localhost:11434/v1`）。
- 由本機伺服器呼叫，不需要設定 CORS。

## 路由與降級

- 每個動態模組可個別指定模式；預設：造句類用 B，對話與故事用 A。
- Mode B 回傳 HTTP 429、或 Mode C 連不上時，顯示一鍵切換到 Mode A 的提示。
