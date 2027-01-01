# AI Provider 規格（AI Provider Spec）

> 狀態：AI 出題、補充用法、AI 新增單字、AI 填寫、題目解析與類似題等已實作（見下方各節），Mode A 與 Mode B 都可用；`LearningTaskRequest` 的通用版本與其他 task 尚未實作。Mode C 列在 `TODO.md` 的 Discussion（設定方式與 Mode B 相同，已可接本地端點，但沒有測過真的本地 LLM）。

動態模組只送出 `LearningTaskRequest`，並以 **Strategy Pattern（三軌並存：Mode A Prompt Bridge ／ Mode B Cloud API ／ Mode C Local LLM）** 統一執行介面：三條策略共用同一套 `shared/` 的 Prompt 範本、規則與 zod 驗證器 SSOT，僅依執行通道微調輸出格式指令（例如原生 JSON／tool calling vs. 貼回網頁版回覆），不得分叉業務邏輯。Mode B 與 Mode C 共用本機伺服器 client（切換只改 `baseUrl` 與 `model`，本地 LLM 可省略 API Key），金鑰僅存在伺服器讀取的 `.env.local`，前端拿不到。

## 三軌的共同介面

每個「問一次、檢查一次」的 AI 功能寫成一個 `AiTask`（`src/aiTracks.ts`）：`prompt()` 組 Prompt、`parse()` 檢查回答、`ask()` 呼叫本機伺服器。怎麼送出去由 `AI_TRACKS` 的三軌決定，畫面共用 `src/useAiTask.ts` 與 `AiTaskPanel`，功能裡不判斷是哪一軌。

- 伺服器的 AI 路由共用 `server/aiRoutes.ts` 的同一段流程：驗證請求 → 組 Prompt → 呼叫模型 → 檢查。每個功能只提供 Prompt 與檢查方式。
- `GET /api/ai/status` 的 `track` 是 `api` 或 `local`（看 `NOEMA_AI_BASE_URL` 是不是本機），只影響畫面上的名稱。
- 新增功能時兩邊用 `shared/` 的同一個 Prompt 函式；同樣的選項，複製的 Prompt 與送給模型的要一樣（`tests/ai.test.ts`）。
- 只有複製 Prompt 的多步驟流程（閱讀、實戰的造句與翻譯）還沒有改用這個介面。

為什麼這樣設計見 [design-patterns.md](../tech/design-patterns.md)。

## LearningTaskRequest

```ts
interface LearningTaskRequest {
  task:
    | 'pattern_substitution'   // 句型替換造句
    | 'advanced_sentence'      // 進階造句
    | 'conversation'           // 對話練習
    | 'story_generation'       // 故事/對話產生
    | 'content_generation'     // 產生題目、字卡（輸出交換格式）
  learnLang: string            // 這次任務的語言（使用者在表單選的，沒有全域的學習語言）
  systemLang: string           // 解說用的系統語言；和 learnLang 相同時用單語解說
  senses: { senseId: string; form: string; definition?: string; translations: string[] }[] // 相關詞義：學習語言的詞、系統語言的定義與翻譯
  userInput?: string           // 使用者的造句或回覆
  history?: { role: 'user' | 'assistant'; content: string }[] // 對話用
  options?: Record<string, unknown> // 例：句型 ID、難度、題數
}
```

每個 `task` 對應一份 Prompt 範本，Mode A 與 Mode B 使用同一份範本。型別定案後放進 `shared/`。

## Mode A — Prompt Bridge

- 把 Prompt 範本與 `LearningTaskRequest` 編成一段可貼上的文字。
- **不用先輸入也能複製**（作者決定，2026-12-31）：沒給主題、詞或問題時，Prompt 請 LLM 先問一句再照規則回答；「補充」沒勾任何意思時自動選前面幾個。直接呼叫 API 的按鈕沒辦法來回問，仍要先填。
- 一鍵複製（作者決定，2026-12-17）：「複製 Prompt」一按就組好 Prompt、複製到剪貼簿，並打開貼回回答的欄位；Prompt 原文也顯示出來，旁邊有「再複製一次」。瀏覽器不給剪貼簿權限時提示手動選取複製。各面板共用 `src/clipboard.ts`。
- 「複製並開啟」按鈕：複製到剪貼簿，再開新分頁到使用者選的 Web App（Gemini、ChatGPT、Claude）。按鈕是單色圖示（名字在提示與 `aria-label`），接在步驟標題「再複製一次」後面；放不下時整組換行（`OpenLlmButtons`）。
- Prompt 的說明文字跟著介面語言（系統語言是中文時用中文，其他用英文；`shared/i18n.ts`）：每個 Prompt 產生器多一個 `uiLang` 參數，規則、題型與回傳格式兩種語言一樣；Mode B/C 的路由用請求的 `X-Noema-Lang` 決定。
- `content_generation` 的 Prompt 必須要求外部 AI 只輸出 [交換格式](data-model-spec.md#exchange-format) 的 JSON；使用者貼回後走匯入流程。
- 對話、故事只在外部 Web App 進行，App 不追蹤進度，SRS 也不依賴 Mode A。

## Mode B — Cloud API

- 本機伺服器呼叫 OpenAI 相容的 `POST {baseUrl}/chat/completions`，前端只呼叫本機 API。
- 設定放 `.env.local`：`NOEMA_AI_BASE_URL`、`NOEMA_AI_MODEL`（兩個都有才算設定好）、`NOEMA_AI_API_KEY`（本地 LLM 可省略）。client 在 `server/ai.ts`。
  - 例：Gemini `https://generativelanguage.googleapis.com/v1beta/openai`、OpenRouter `https://openrouter.ai/api/v1`、Groq `https://api.groq.com/openai/v1`。

- 需要結構化輸出時要求 JSON，並在寫入前用和匯入相同的驗證器檢查；驗證失敗就顯示錯誤，不寫入。
- 對話練習在 Mode B 執行時，只送最近 6–8 輪，加上更早內容的摘要。

## Mode C — Local LLM

- 與 Mode B 共用同一個 client，只換 `baseUrl` 與 `model`（例：Ollama `http://localhost:11434/v1`）。
- 由本機伺服器呼叫，不需要設定 CORS。

## 路由與降級

- 每個動態模組可個別指定模式；預設：造句類用 B，對話與故事用 A。
- Mode B 回傳 HTTP 429、或 Mode C 連不上時，顯示一鍵切換到 Mode A 的提示。

## AI 出題（已實作）

「題庫」頁的「新增題目」有兩種方式：手動輸入，或「AI 新增題目」。AI 出題的原始素材輸入框放在目標詞彙上方，素材、目標詞彙或其他要求至少填一項；再選題型、題數與執行方式：

- **選詞**（`WordSensePicker`）：一次勾多個詞，勾詞就是選它所有的意思；一詞多義的詞勾了之後展開意思，可以只留其中幾個（詞的勾選框顯示部分選取）。搜尋用 `shared/similarForms.ts` 的 `searchForms`，寫法與意思都比對；「全選列出的 N 個詞」選搜尋結果的所有意思。送出的仍是詞義 ID 清單（`senseIds`）。


- **用 LLM API 產生（Mode B / C）**：`GET /api/ai/status` 回報沒設定時按鈕鎖住並說明要設定哪些環境變數。伺服器用和 Mode A 相同的 Prompt 呼叫模型、解析回答，只回傳題目、不寫入。
- **複製 Prompt（Mode A）**：組好 Prompt 並複製；使用者把任何 LLM 的回答整段貼回，在瀏覽器解析。

兩條路的 Prompt 與解析都在 `shared/questionBridge.ts`（`buildQuestionPrompt`、`parseQuestionReply`）：

- Prompt 要求只輸出 [交換格式](data-model-spec.md#exchange-format) 的 JSON，只含 `questions`；題目句子、選項、答案用學習語言，`instruction`、`hint`、`explanation` 用系統語言（單語模式全用學習語言）。填空題以 `{{完整答案}}` 挖空，只把符合語境、詞性與自然用法的替代答案用 `|` 列出；題幹與提示不洩漏答案並提供足夠線索，字首字尾由程式產生。答案有詞形變化（過去式、複數等）時，題幹要用時間詞或語境讓詞形確定，否則在 `hint` 寫明要的詞形（2026-12-19）。出題選項「允許多個答案」（`multipleAnswers`，預設關）：關時每題只要一個標準答案，不用 `|`；勾了才把所有自然、同義的寫法用 `|` 列出。手動新增題目也有同一個勾選，勾了出現「其他可接受的答案」，存檔時接成 `{{答案|其他}}`。`senseIds` 只能用列出的詞義；沒有指定詞（從素材出題）時留空，改在 `testedWords` 標重點單字的原形，考句型或事實時留空陣列。閱讀測驗與克漏字的 Prompt（`shared/readingBridge.ts`）一律要求 `testedWords`。連到意思的規則見 [data-model-spec.md](data-model-spec.md)〈題目更新單字〉。
- 解析容許回答包在 ```` ```json ```` 區塊或前後有說明文字；接受完整交換格式、只有 `{ questions }`、或直接一個題目陣列。缺的 `lang`、`source`（`ai`；手動輸入為 `manual`）、`id`（`q.<lang>.<source>.<8 碼>`）會補上，標籤合併進每一題。
- 題目以外的內容（詞、詞義、關係…）一律拒絕，請改用「匯入」。
- 錯誤用「第 N 題 · 欄位」標示（例：`第 2 題 · answer 選擇題的答案必須是選項之一`），包括找不到的詞義與重複的 ID；有任何錯誤就整批不收，使用者可直接改貼上的文字再解析。

手動輸入、LLM API 與貼回的題目都先進「待匯入」清單預覽（可逐題移除），按「匯入 N 題」後才送 `/api/import`，走同一套驗證、合併、衝突選擇與參照檢查。

## 補充單字卡資料（已實作）

- 對象：要學的語言裡，缺系統語言定義（鎖住的卡）、詞性、語體、讀音（只算 `PRONUNCIATION_STYLES` 有列的語言）、用法說明（`note`）、例句或一條關係都沒有的詞義（`enrichCandidates`、`needsEnrichment`）。鎖住的卡一定要列，而且排最前面（作者決定，2026-12-23）；未註冊的詞不算。
- 一次最多 15 個詞義（`ENRICH_BATCH_LIMIT`）。Prompt 列出詞、定義、翻譯與已有的用法和例句，請 LLM 只補缺的：鎖住的詞義一定要寫系統語言的 `definition`（另附原文定義）；每個詞義都附上這個詞的其他意思，免得例句或關係寫成別的意思；缺的 `partOfSpeech`／`register`／`pronunciation` 逐個標「還要寫」（語體沒有傾向就寫 neutral；不在清單裡的值當成沒寫）；`note` 用系統語言寫 1–2 句（語感、搭配、近義差別、構詞），1–2 句例句附系統語言翻譯；同語言的 `synonyms`／`antonyms`／`contrasts`／`family`（同詞族，選填）與系統語言的 `translations`（只寫詞，沒有就留空，不硬湊）。Prompt 也列出已有的關係，請它不要重複。
- 兩種用法共用同一個 Prompt（`shared/enrichBridge.ts`）：`POST /api/ai/enrich`（Mode B／C，只回傳解析好的補充，不寫入），或 Prompt Bridge（複製 Prompt、貼回回答，前端用同一個解析器）。
- 回答只接受這次送出的 senseId。鎖住的詞義回答沒寫 `definition` 就算錯，整批不收。合併規則：已有的定義、詞性、語體、讀音與用法說明不覆蓋，例句去掉重複後接在原本的後面。使用者在預覽裡逐個確認，寫入走 `/api/import`，以合併後的詞義覆蓋原本的。只有新關係、沒有新用法或例句的詞義也算一筆。
- **覆蓋原本內容**（作者決定，2026-12-29；預設關閉）：給定義不夠正式的舊卡用。清單改列這個語言全部的卡（未註冊的詞除外），Prompt 要求每個詞義都用詞典式的正式寫法重寫 `definition`（詞和系統語言不同時也重寫 `originalDefinition`），並重寫詞性、語體、讀音、用法說明與例句；漏寫 `definition` 就整批不收。回答有寫的欄位取代原本的，沒寫的保留，不會清空；關係只加不刪，ID 不變所以複習進度不動。一定要先預覽（並列原本的內容）才能寫入。重寫過的詞義記在瀏覽器（`src/rewrittenSenses.ts`），下次排到最後面。
- 關係在前端組成 Draft（`src/enrichDraft.ts`，和手動新增同一套 `resolveTarget`／`relate`）：已經連上的、連到自己的略過；卡庫完全同字且只有一個意思時連過去；沒有就建成未註冊的詞（不放卡庫，見 [vault-spec.md](vault-spec.md)〈未註冊的詞〉）；同字有好幾個意思時先連成「待確認」（見 [ui-design-spec.md](ui-design-spec.md)），之後由使用者選。新詞、它們的意思與新關係和覆蓋的詞義一起送 `/api/import`。

## AI 新增單字（已實作）

- 給卡片語言、主題或詞清單（最多 2000 字，`CARD_TOPIC_LIMIT`）、張數上限（最多 20，`CARD_BATCH_LIMIT`）與其他要求。張數是**上限不是目標**（作者決定，2026-12-19）：Prompt 寫「最多 N 張，素材只值得做幾張就做幾張，不要湊數」，給一個詞就只做那個詞的卡。一次就是一個 Prompt／一次 API 請求，不分批：再多 LLM 容易漏寫、格式出錯或被輸出長度截斷，要更多就換個主題再做一次。**卡庫不放進 Prompt**，Prompt 長度只看素材。
- 每張卡：`form`、讀音、詞性 `partOfSpeech`、語體 `register`（沒有特別傾向寫 neutral；兩者選填，值不在清單裡就當沒寫）、系統語言的 `definition`（必填，不寫詞性）、卡片語言的 `originalDefinition`、系統語言的 `note`、最多 3 個例句（附系統語言翻譯）、`translations`（`{ lang, form }`）、同語言的 `synonyms`／`antonyms`／`contrasts`／`family`（只寫詞；同詞族選填）。不寫 ID。
- 共用 `shared/cardBridge.ts`（`buildCardPrompt`、`aiCardSchema`、`parseCardReply`）：`POST /api/ai/cards`（Mode B／C，只回傳解析好的卡，不寫入），或 Prompt Bridge。壞掉的卡回報「第 N 張 · 欄位」，整批不寫；連到自己、重複的關係與和卡片同語言的翻譯直接拿掉。
- 回來後在本機比對（`matchForm`，和手動新增同一套 `searchForms`），預覽與組成 Draft 在 `src/cardBatch.ts`：同一批有的詞連到這批的卡；卡庫完全同字且只有一個意思時連過去，好幾個意思時可以當場選，沒選就先連成「待確認」；寫法相近或沒有時新增沒有定義、已鎖定的卡（同一個寫法只建一張）。新卡 `source: ai`，寫入走 `/api/import`。

## AI 填寫單字卡（已實作）

- 編輯單字卡（`SenseEditor`）的「AI 填寫」：替**一個**詞義填詞性、語體、讀音、系統語言的定義、原文定義（詞和系統語言不同時）、用法說明、1–2 句例句與同語言的 `synonyms`／`antonyms`／`contrasts`（各 0–3 個，有的話寫、沒有留空不硬湊）；詞和系統語言不同時另外建議 1–3 個系統語言的翻譯。
- Prompt 放這個詞、讀音、已連上的翻譯與同義／反義／容易混淆、表單目前寫的內容（當參考，沿著同一個意思改寫）與同一個詞的其他意思（不要寫成那些意思）。
- 共用 `shared/senseFillBridge.ts`（`buildSenseFillPrompt`、`senseFillSchema`、`parseSenseFillReply`）：`POST /api/ai/fill`（Mode B／C，只回傳解析好的欄位，不寫入），或 Prompt Bridge（前端用同一個 Prompt 與解析器）。`definition` 必填；詞性、語體寫錯的值當成沒寫，不讓整份失敗。
- **讀音**依卡片語言的標音方式（`shared/languages.ts` 的 `PRONUNCIATION_STYLES`：繁體中文注音（2026-12-19 起；漢語拼音留給簡體中文，`shared/zhuyin.ts` 可把舊的拼音轉成注音）、英文 IPA、韓文羅馬拼音；沒列出的語言照拼寫就讀得出來，Prompt 不要讀音）。AI 新增單字（`shared/cardBridge.ts`）用同一份標音方式。
- **建議關係（翻譯、同義、反義、同詞族、容易混淆）**：已經連上或連到自己的不重複列；卡庫沒有這個詞就新增一個（沒有定義，是已鎖定的卡），只有一個意思就連上它，有好幾個意思時先連成「待確認」，存檔後再選。勾選的關係和詞義在同一次匯入寫入。
- 結果填進表單，不直接寫入：預設只填空的欄位，勾選後才取代已經寫的；使用者檢查後按儲存，寫入走 `/api/import`。
- **編輯詞條的「AI 填寫」**（`LexemeEditor`，`shared/wordFillBridge.ts`）：只檢查拼寫 `form` 與填詞根／詞源 `etymology`，Prompt 附上這個詞所有的意思；面板與上面共用（`AiFillPanel.tsx` 的 `FillPanel`）。`POST /api/ai/fill-word`（Mode B／C）或 Prompt Bridge，同樣只填進表單。拼寫本來就有值，所以勾了「也取代」才會改。

## 實戰練習（對話／翻譯，已實作）

「實戰」頁（`PracticeView`）先選練習方式（三軌：複製 Prompt、LLM API、Local LLM；作者決定 2026-12-19，目前只開複製 Prompt，另兩軌鎖住），再從模式卡片選對話或翻譯。Prompt 在 `shared/practiceBridge.ts`，回饋在 `shared/practiceFeedback.ts`。

- **對話（`buildDialoguePrompt`，多輪）**：Prompt 一開始就講好主題（選填，預設自由對話）、情境（選填）與想練的詞（卡庫裡的詞依說的熟練度由低到高排、可多選，附 senseId 與釋義；也可以自己輸入卡庫沒有的詞），要 LLM 一次只說一輪、等使用者回覆。
- **翻譯（`buildTranslationPrompt`）**：來源與目標語言自己選（可對調，不限系統語言翻學習語言）；給原文就一句一句翻，沒給就由 LLM 依主題出題。
- **結束時的回饋**：使用者說「結束」時，LLM 只輸出 JSON：`summary`、`level?`（`cefr`：A1–C2，可加 +／-；`why`：一句理由。依這次表現粗估的 CEFR 程度，只在預覽顯示、不寫進進度，格式不對就略過）、`corrections[]`（`original`、`better`、`why`）、`words[]`（`form`、`lang`、`senseId?`、`skill`：`reading`／`speaking`、`verdict`：`mastered`／`shaky`／`misused`／`unknown`、`note`、`better`）。對話裡自己說出來的是說、看懂對方的是讀；翻譯時目標語言的詞是說、來源語言的是讀。
- **貼回與套用**：解析（格式不對的詞略過並回報）→ 對到卡庫（照抄的 senseId 優先，否則同語言同拼法的所有意思，可選）→ 預覽、勾選 → `POST /api/practice/apply`。讀＝一次複習評分（熟練＝記得、不穩＝困難、用錯／不知道＝忘了），說＝說的熟練度（+1／不變／−1／歸 0）；同一張卡取最差的判斷；讀的部分還沒到下次複習日時只有忘了會更新；封存或沒開始的卡照樣更新但維持封存。卡庫沒有的詞可以一鍵送進「AI 新增卡片」（預先填好這些詞）。回饋原文存成 `PracticeSession`。
- `POST /api/ai/practice-review`（舊的單次審核）保留給之後的 LLM API 軌，畫面目前不用。

## 和人練的情境（已實作）

「和人練」請 AI 出五個情境（`shared/scenes.ts`：`buildScenePrompt`、`parseSceneReply`、`sceneSchema`）。Prompt 帶練習的語言、選填的主題與這次分到的詞。複製 Prompt 再貼回，或走 `POST /api/ai/scenes`（Mode B／C）；兩邊都不寫入 Vault。畫面與規則見 [word-games-spec.md](word-games-spec.md)。

## 閱讀出題（閱讀測驗／克漏字／句子重組，已實作）

閱讀頁的即時練習與新增練習題共用 `shared/readingBridge.ts`：`buildReadingPrompt`（模式、語言、其他要求、題數或空格數、題型、克漏字的誘餌詞數；有素材時照素材出題，素材沒有標題就請 LLM 取一個）→ 貼回 `parseReadingReply`／`parseBuildingReply` → `buildReadingSet`／`buildClozeSet`／`buildBuildingSet` 組成文章＋題目，寫入仍走交換格式匯入。即時練習先作答、交卷後列出題目，使用者勾選要存哪些（預設全選；文章跟著第一次存的題目一起存，之後還可以再存其他題；不存就直接離開，成績也不記），見下一節的「答完再選要存哪些」；新增練習題的「AI 生成」是表單上方的膠囊按鈕，把 AI 的回答填進表單，使用者檢查後再作答或儲存；標題與文章都可以留空。LLM API 與 Local LLM 兩軌之後接同一組 Prompt 與解析。

選好的「想用到的詞」連同 senseId 寫進 Prompt；解析時只留選定的 senseId、一題最多一個（克漏字是一組），沒選的詞不連，因為同一個詞有好幾個意思時分不出來。用既有素材出題時不指定詞。即時練習有兩種 Prompt（`answerIn`，作者 2026-12-27）：

- **在 Noema 作答**（`noema`，預設）：AI 只回題目，貼回後在 Noema 作答，交卷時自動更新連到的單字。
- **在 AI 作答**（`ai`）：AI 在對話裡出題、等使用者作答、批改，最後輸出 `score` 與 `results[]`（`senseId`、`type`、`correct`）。貼回後由 `parseChatResults` 解析，略過卡庫沒有的詞與格式不對的，再用同一套 `questionChanges` 更新單字，並存一筆 `PracticeSession`（`reviewSource: 'bridge'`，`prompt` 欄記模式）。題目本身不存。

單字卡的 Prompt 明確規定原文定義 `originalDefinition` 一定用卡片語言、不可以用其他語言（非英文卡會點名英文；作者回報印尼文卡出現英文，2026-12-26）。規則只有一份：`shared/cardBridge.ts` 的 `originalDefinitionRule`。解析時不檢查語言。

單字卡的 Prompt（`cardBridge`、`senseFillBridge`）要求一張卡只放一個意思：不要用「或」「；」把兩個意思併進同一個定義，有幾個意思就做幾張（作者決定，2026-12-19）。

三個單字卡 Prompt（AI 新增單字、補充、AI 填寫）都附同一段品質要求：定義正式完整、意思不重疊、例句與關係對應這張卡的定義（作者決定，2026-12-30）。文字只有一份：`shared/cardBridge.ts` 的 `senseQualityRules`；判斷原則見 [sense-modeling-guide.md](../guide/sense-modeling-guide.md)〈一張合格的卡〉。解析時不檢查這些，仍要靠預覽確認。

## 題目解析與類似題（已實作）

作答後（閱讀的一組題目交卷後、複習與篇章的每一題對完答案後）每題有兩個按鈕：「AI 解析」與「延伸練習」（`src/components/QuestionCoach.tsx`）。參考 Mentorion 的錯題解析與弱點補強題（作者 2026-12-19）。Prompt 與 schema 在 `shared/questionCoach.ts`，Mode A／B／C 共用：

- **請求帶整題**：題目可能還沒存（即時練習），所以送的是題目本身（`questionSchema`）、所屬文章（選填）、學習者的作答（寫成一行，`responseText`：選擇題是選的選項、填空題把作答填回句子）、對錯與系統語言（`answeredQuestionSchema`）。Prompt 列出題型、說明、題目（填空題保留 `{{答案}}` 並說明它是答案）、選項、正確答案、作答與對錯、題庫裡的解析、這題連到的詞與定義；有文章時附上文章（最多 4000 字）。
- **AI 解析**（`buildExplainPrompt`／`parseExplainReply`）：用系統語言、Markdown，先說正確答案為什麼對，答錯時指出作答錯在哪、可能混淆了什麼，有選項時逐一說明其他選項，補用法與 1–2 個例句。可以附一個追問（最多 1000 字，Prompt 要求先回答追問）。回答容許整段包在 ```` ```markdown ```` 裡或回 `{ "explanation": … }`，空的就報錯。解析只顯示，不寫入 Vault。`POST /api/ai/explain`（Mode B／C）回傳 `{ explanation, reply }`。
- **延伸練習**（`buildSimilarPrompt`／`parseSimilarReply`）：沿用〈AI 出題〉的同一份規則與輸出格式（`buildQuestionPrompt` 的 `focus`：換開頭、加三條規則與「原題」段落），不另寫一套。考和原題相同的考點但換新句子與語境；答錯時針對作答透露的混淆設計、由淺入深，答對時稍微提高難度；每題自帶語境，不依賴原題的文章。題數是上限（1–10，`SIMILAR_LIMIT`），題型預設和原題一樣、可改；句子重組固定是改寫題、答案用 `/` 切詞塊，解析後加上 `sentence-building` 標籤並檢查至少兩塊。解析用出題的 `parseQuestionReply`，再拿掉 `passageId`、`episodeId`，語言必須和原題一樣。`POST /api/ai/similar`（Mode B／C）只回傳題目，不寫入。
- **答完再選要存哪些**：類似題在同一個視窗裡用即時練習的流程（`QuestionSetRunner`，和閱讀共用）作答：先作答、交卷看結果，再勾選要存的題目（預設全選、可以分次存），存檔一律走 `/api/import`。類似題也有自己的「AI 解析」與「延伸練習」。
- 沒有設定 LLM API 時「用 LLM API」鎖住，「複製 Prompt」照樣能用（零 Key）。

