# TODO

> 定位：給 `git pull` 下來的人自己使用的個人學習工具。上市相關方向見 [README.md 的 Future Direction](README.md#future-direction)。

## Task rules

- 每個 checkbox 一個任務，寫清楚結果與驗收條件。
- 只在會影響實作時記錄範圍與依賴。
- 長期想法留在這裡，直到被接受、否決或完成。
- 一個任務可以是大方向，底下再縮排兩格列出選填子項（`  - [ ]`）；子項是朝父項推進的步驟時，驗收條件寫在父項，子項各自交付時寫在子項。
- 子項全部勾選或刪除後才勾父項；`python3 tools/check_docs.py` 會標出「父項已勾、子項未勾」。

## Task classification

- `P0..P4` 表示重要性與影響，不是實作成本。
- `Agent-friendly`：規則與驗收清楚，可以少量確認就交給 Agent。
- `Author-driven`：取決於作者的判斷、品味、命名、方向或寫作意圖。

## Agent-friendly

- [ ] P1 單字卡的語言規則：系統語言定義必填、原文定義選填
  - **Context:** 設計與作者的決定在 [docs/design/card-language-design.md](docs/design/card-language-design.md)。
  - **Scope:** 新增卡片先選卡片語言、欄位依「卡片語言是否等於系統語言」決定、placeholder 標明語言（文件〈新增卡片〉）；系統語言定義必填（缺了就鎖卡，同現在）、原文定義與例句選填；翻譯、例句翻譯、用法說明只顯示系統語言那一份；單語模式只顯示原文；用法說明分語言（`noteTranslations`）；下次複習的基準日設定（原訂排程日／實際複習日）。現有 `note` 搬到 `noteTranslations["zh-Hant"]` 會改作者的 Vault，先在複本上跑、作者確認後才套用。
  - **Acceptance:** 文件〈要改的地方〉逐項完成；規則搬進 `data-model-spec.md` 與 `ui-design-spec.md`；有鎖卡、單語、換系統語言、兩種基準日的測試。

- [ ] P1 卡庫：卡片三個狀態、四個分頁、卡片連結與書籤
  - **Context:** 設計與作者確認過的細節在 [docs/design/card-library-design.md](docs/design/card-library-design.md)。
  - **Scope:** 詞庫改名卡庫；已鎖定、學習中、已熟練三個狀態取代「還沒學」（`locked: true` 進度旗標）；全部／學習中／已熟練／已鎖定四個分頁；關係標籤點過去打開那張卡，書籤棧可以跳回；複習時在疊加面板看連到的卡。現有卡一次性轉成學習中會寫作者的 Vault，先在複本上跑、作者確認後才套用。
  - **Acceptance:** 文件各節完成；規則搬進 `data-model-spec.md` 與 `ui-design-spec.md`；有狀態轉換、預設狀態、書籤棧（往下、回訪祖先、跳回書籤）的測試。

- [ ] P1 同時學多個語言：拿掉「學習語言」設定
  - **Context:** 見 [docs/design/card-library-design.md](docs/design/card-library-design.md) 的〈同時學多個語言〉。
  - **Scope:** 設定只留系統語言；卡庫、複習、內容包、題目都有語言多選；單語或雙語改看每張卡；學習路線進去再選語言。會改 `AGENTS.md` 的使用者設定描述，開工前和作者確認。
  - **Acceptance:** 沒有任何地方再讀全域 `learnLang`；選多個語言時複習佇列與到期數正確；有測試。

- [ ] P1 壞檔隔離與「待修正」區
  - **Context:** 設計在 [docs/design/vault-quarantine-design.md](docs/design/vault-quarantine-design.md)。現在一個檔壞掉整個 Vault 就拒絕載入。
  - **Scope:** 壞檔只隔離自己、其他照常；寫入時絕不覆蓋或刪除待修正的檔；待修正區可以直接改 JSON（即時驗證）、用表單補欄位或放棄；修好的檔走 `shared/exchange.ts` 寫入。
  - **Acceptance:** 文件〈要改的地方〉的測試全部通過；規則搬進 `vault-spec.md` 與 `ui-design-spec.md`。

- [ ] P2 用法說明支援 Markdown 小子集
  - **Context:** 作者選自己寫、不加依賴；規則在 [docs/design/card-language-design.md](docs/design/card-language-design.md) 的〈用法說明支援 Markdown〉。
  - **Acceptance:** `**粗體**`、`*斜體*`、`` `code` ``、條列、換行、連結能顯示；原始 HTML 一律跳脫；有測試。

- [ ] P2 題目與詞義的連結畫面（參考 Mentorion 的題目↔筆記）
  - **Context:** 題目的 `senseIds` 已經是多對多連結，格式不用改；刪詞時只拿掉參照。
  - **Scope:** 詞庫每個意思列出相關題目，可以連上、解除連結；內容頁加「未連結題目」區，沒有連到任何詞義的題目集中在那裡，可以重新指派或刪除。
  - **Acceptance:** 連結與解除走 `/api/import`；刪詞後題目出現在未連結區。

- [ ] P2 複習紀錄與統計（參考 Mentorion 的 Stats）
  - **Context:** `progress/review-states.json` 只記每張卡目前的狀態，沒有歷史。紀錄只能從加上去那天開始累積。
  - **Scope:** 每次複習在 `progress/` 追加一筆（日期、卡片、評分）；統計頁：每天複習數與新學數、連續天數、熱力圖、答對率。新增 Vault 檔案，開工前和作者確認檔名與欄位。
  - **Acceptance:** 紀錄只增不改、不進內容匯出檔；統計從紀錄算出；有測試。

- [ ] P2 每日學習模式（參考 Mentorion 的 Daily Study Mode）
  - **Context:** 依賴「複習紀錄與統計」。只是提醒，不改排程。
  - **Scope:** 設定每天新學 N 張單字卡、開始與結束日；每天各算各的缺額，加總成欠債，多做不抵其他天；複習頁頂端顯示今天還差幾張與欠債。
  - **Acceptance:** 從複習紀錄重算，和何時開啟無關；有測試。

- [ ] P1 手動建立內容
  - **Context:** 新增單字（新的詞或新的意思）、在詞庫新增與移除詞義關係、編輯詞義（`SenseEditor`）、刪除整個詞已經可以用。
  - **Scope:** 編輯與刪除既有的詞、詞義（定義、例句、讀音、標籤）；選擇題、填空題（`{{blank}}` 語法，參考 Mentorion 的 `ManualQuestionComposer`）、閱讀測驗（Passage + 多題）。
  - **Acceptance:** 建立的內容走 `/api/import` 的同一套驗證寫入；錯誤顯示在對應欄位旁。

- [ ] P1 介面多語化
  - **Context:** 系統語言目前只影響翻譯，介面文字固定是中文。
  - **Scope:** `src/` 的介面字串集中到一個語言檔，依 `systemLang` 顯示；先支援 `zh-Hant`、`en`、`id`、`ko`。
  - **Acceptance:** 切換系統語言後，所有介面文字跟著改變；缺少的翻譯退回英文。

- [ ] P2 韓文用言變化
  - **Context:** 形容詞與動詞只存辭書形（크다），實際文本（例如韓漫對白）多半是變化後的形式（커요、큰）。
  - **Scope:** 韓文 Lexeme 的 `langData` 記錄變化類型；練習畫面能從變化形找回辭書形。可能放進語言包（`languages/ko/`）的文法部分。
  - **Acceptance:** 看到 커요 能查到 크다 在詞庫的定義組。

- [ ] P2 韓文拼字練習與收尾音
  - **Context:** 字母卡只練單一字母；讀韓文還要會把字母拼成音節（ㄱ + ㅏ = 가）與收尾音（받침）的唸法。
  - **Acceptance:** 有離線可用的音節拼讀練習，題目從字母包自動組合。

- [ ] P3 字母卡的語音品質
  - **Context:** 瀏覽器語音合成唸單一字母或 KK 符號不可靠，所以目前只朗讀例詞。
  - **Acceptance:** 每個字母有可靠的發音（例如內容包附錄音檔，或選定的語音設定）。

- [ ] P2 反方向字卡（產出）
  - **Context:** 目前字卡是「看學習語言的詞 → 想意思」（辨識）。
  - **Acceptance:** 可選擇加入「看系統語言或圖片 → 說出學習語言的詞」的卡片，進度與辨識卡分開記；單語模式下不提供。

- [ ] P2 用多語言 embedding 推薦相關詞
  - **Context:** 「推薦單字」目前只從已有的關係往外走一步（`ContentGraph.recommend`），圖還稀疏時推薦很少。設計見 [sense-centric-model-design.md](docs/design/sense-centric-model-design.md)「推薦相關詞」的第二階段。
  - **Scope:** 用多語言的 word／sentence embedding（不用只支援單一語言的 word2vec）算詞義之間的相似度，當推薦的補充來源；要能離線、不進 Vault 內容檔。選哪個模型、算好的向量放哪裡，開工前要和作者確認（可能是新依賴）。
  - **Acceptance:** 沒有任何關係的詞義也能看到推薦；推薦一樣點了才連上；沒有 embedding 時退回現在的一步推薦。

- [ ] P2 通用的 `LearningTaskRequest`
  - **Scope:** `server/ai.ts`、`shared/`；依 [ai-provider-spec](docs/specs/ai-provider-spec.md)。AI 出題已有自己的請求格式（`shared/questionBridge.ts`），之後的 task 再收斂成 `LearningTaskRequest`。
  - **Acceptance:** 前端能透過本機 API 送出 `LearningTaskRequest`；用假的 fetch 測試 request 格式與 HTTP 429 處理；Key 不會出現在任何 API 回應中。

- [ ] P2 AI 產生字卡（Mode A / B）
  - **Acceptance:** 沿用 AI 出題的 Prompt / 解析方式，產生結果以交換格式回傳，走同一個匯入預覽與衝突處理流程。

- [ ] P2 句型替換造句（Mode B）
  - **Acceptance:** 使用者用目前在學的詞套入句型，AI 回傳正確與否與修正建議。

- [ ] P2 每個 Vault 檔案帶 `kind` 與 `schemaVersion` 標頭
  - **Context:** 目前一個實體一個檔，以最外層的鍵（如 `"question"`）區分類型；版本只存在 `vault.json` 與匯出檔，整個 Vault 共用一個版本。字卡仍從詞義推導，不另存成檔。
  - **Scope:** `shared/model.ts` 改成以 `kind`、`schemaVersion` 判別的 schema，各類型可以個別遷移；`server/vault.ts` 讀寫；`shared/exchange.ts` 與 AI 出題的解析共用同一套。這會改 Vault 結構與交換格式，開工前要和作者確認，並附上現有 Noema-Vault 的遷移。
  - **Acceptance:** 每個檔案都寫成 `{ "kind", "schemaVersion", "data" }`；舊格式的 Vault 能自動遷移；未知類型或較新版本的檔案只把該檔標成唯讀並警告，App 仍可使用；有對應測試。

- [ ] P3 前端 bundle 拆分
  - **Context:** zod 隨 `shared/` 進入前端 bundle（約 330 KB）。本機工具影響不大，有需要再處理。

- [ ] P2 字卡消失後再出現時的進度處理
  - **Context:** 字卡就是詞義，進度依詞義 ID（`sense:<id>`）記錄；刪掉詞義會讓字卡消失，但 `ReviewState` 和內容分開存放，舊紀錄還在。同一個詞義 ID 加回來（例如重新匯入內容包），字卡會重新出現。
  - **Decision（2026-12-15）:** 刪除時不清掉 `ReviewState`，讓它當孤兒留著（便宜，也能救回誤刪）。字卡回來時預設接續舊排程，舊 `dueDate` 已過就當天到期，交給 SM-2 處理逾期，不另外重算。換成另一個詞時詞義 ID 本來就不同，自然從頭開始（改成詞義為核心後，原本「記下 lexeme id」的做法不需要了）。
  - **Scope:** `shared/srs.ts` 與讀取 `ReviewState` 的地方；`docs/specs/data-model-spec.md`「字卡與 SRS」同步。介面若要讓使用者選，沿用取消「已熟練」時的「接續原本進度／重新計算」。
  - **Acceptance:** 刪掉詞義再加回同一個 ID，排程延續；刪除不會移除進度檔裡的紀錄。

## Author-driven

- [ ] P1 第一批種子內容
  - **Decision needed:** 先做哪個主題（例：食物、家庭、地點）與多少個詞。
  - **Acceptance:** `content/` 有一個可匯入的內容包，通過 `tests/content.test.ts`。

- [ ] P2 句型清單
  - **Decision needed:** 三種語言各自的基本句型，以及如何對應到詞義。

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
- 語言包拆成獨立 repo：暫不拆（2026-12-15 決定）。`content/languages/` 四個語言約 104 KB，拆出去省不到記憶體，卻要跨 repo 對 schema 版本、多 clone 一個 repo、兩邊一起測。若在意執行時記憶體，先改成只載入正在學的語言；等語言包帶音檔、圖片等大檔時再評估另一個 repo、Git LFS 或 release 附件。
- Vault 規模與伺服器記憶體快取：已實作（`Vault({ cache: true })` + `fs.watch` 失效，見 `REVIEW.md` 2026-12-14）。量測背景（version 1 時）：5,000 個概念（約 25,000 檔）讀整個 Vault 要 2.4–2.7 秒，建圖譜索引 14 ms，瓶頸在每個請求重讀。之後若要省掉重讀也可以改成只重讀變動的檔案。
- 外出時用手機連本機（Tailscale，之後研究）：熱點同網段的 `dev:lan` 只在電腦旁邊可用。Tailscale 以 WireGuard 建私人點對點網路（tailnet），每台裝置得到固定 `100.x.y.z` IP 與 MagicDNS 名稱，協調伺服器只交換金鑰、資料不經過它，打不通時才經 DERP 中繼（仍加密）。手機與電腦登入同一帳號後，手機用 5G 也能連回家裡的電腦，且外人連不到（不同於 ngrok 公開網址；本 App 沒有登入牆，不應公開到網路）。待確認：Vite `server.allowedHosts` 要加 MagicDNS 名稱；`tailscale serve` 可提供 `https://<機器>.<tailnet>.ts.net` 憑證，讓加入主畫面的 PWA 能用離線快取與推播。
