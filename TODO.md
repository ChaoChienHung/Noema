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

- [ ] P2 整理「用手機連到電腦」的各種方式，讓人一眼看出該用哪一種
  - **Context:** 作者提出（2026-12-30）。現在有三種用法：同一個網路（`npm run dev:lan`）、Tailscale、離線使用；說明散在 `README.md` 與 `docs/guide/user-guide.md`，差別要讀完整段才看得出來。
  - **Scope:** 先放一張比較表（什麼時候用、電腦要不要開著、需不需要 HTTPS、網址長什麼樣、誰連得到、能不能離線），再讓每種方式各自一節：第一次設定、平常怎麼用、連不上怎麼辦。完整步驟只留一份，其他文件用連結。Mentorion 也有前兩種，兩邊的章節名稱與順序一致，並寫清楚兩個 App 同時開時各用哪個網址。
  - **Acceptance:** 只看比較表就能選出方式；同一組步驟不在兩份文件重複；範例只用 `<機器>.<tailnet>.ts.net` 這類代稱；`python3 tools/check_docs.py` 沒有問題。

- [ ] P1 題庫（對標 Mentorion 的題庫管理）
  - **Context:** 作者提出（2026-12-16）。現在「內容」頁只能新增題目（手動、AI 出題的 Mode A Prompt Bridge／Mode B 雲端 API），加進去之後沒有地方集中看、找、改、刪。Mentorion 的 `QuestionBankManagerModal` 有題型 × 難度兩列複選篩選、文字搜尋、編輯、刪除與題目↔筆記連結。
  - **Scope:** 題庫頁：列出所有題目（選擇、填空、閱讀測驗），依題型、語言、連到的詞篩選並搜尋；編輯、刪除；AI 出題入口移進來（Mode A／B／C 共用 `shared/questionBridge.ts`）；和「題目與詞義的連結畫面」一起做（未連結題目區）。難度欄位要加進 schema 時先和作者確認。
  - **Acceptance:** 新增、修改、刪除都走 `/api/import` 或對應的單一寫入入口；篩選與搜尋有測試；桌面與手機寬度都看過。

- [ ] P1 AI 從原始素材出題（對標 Mentorion 的素材整理）
  - **2026-12-19 作者補充：** 出題可以直接貼原始素材進 Prompt；題數是「最多幾題」；標籤先不用。（Prompt 端已先做，這項剩素材對卡庫與建議新卡。）
  - **Context:** 作者提出（2026-12-16）。現在 AI 出題（`shared/questionBridge.ts`）只能從選好的詞義出題，可以選題型與題數，難度只能寫在「其他要求」裡。Mentorion 讓 AI 先消化一段原始素材（筆記、對話紀錄）再整理與出題，並先查核素材裡的錯誤。
  - **Scope:** 貼上一段原始素材（文章、對話、歌詞、新聞…，卡片語言自選）；可選題型（多選）、難度（1–5）、題數。AI 先消化素材：挑出值得學的詞與句型、對到卡庫已有的卡（用 `searchForms` 在本機對，不把整個卡庫放進 Prompt，同〈AI 新增單字〉），再出題；素材可以存成閱讀測驗的 Passage，題目連到素材與詞義。素材裡沒有的詞可以順便建議成新卡（走 AI 新增單字的預覽）。Mode A／B／C 共用同一套 Prompt 與 schema；Prompt 要求題目只考素材裡有的內容，素材有錯（拼字、文法）時標出來而不是照抄。題目的難度要存進 schema 時先和作者確認。
  - **Acceptance:** 素材長度有上限並在畫面上說明；預覽可以逐題、逐張卡取消；寫入走 `/api/import`；有解析測試（含題型、難度、題數照選擇）。

- [x] P1 同一張卡的兩個意思合併（作者 2026-12-19 定案的規則；2026-12-19 已實作：`shared/mergeSenses.ts`、`/api/senses/merge`，規則見 data-model-spec〈合併同一個詞的兩個意思〉）
  - **Context:** 跨詞合併已做（`shared/mergeLexemes.ts`），同一個詞的兩個意思還不能合。取代原本 card-library-design〈合併兩個詞〉裡的建議規則。
  - **Scope:** 在被拿掉的意思上按「合併到…」，選要留下的意思：留下的 ID、進度與單值欄位（定義、讀音、詞性、語體、用法說明）照留下的，留下的那邊是空的欄位才用被拿掉的；關係、搭配詞、例句、標籤合併並去重；題目與文章的參照改指向留下的。
  - **Acceptance:** 走單一寫入入口、先顯示影響（同刪除）；有測試（去重、空欄位補值、參照改指）。

- [ ] P2 統計：題庫裡各詞被連結的次數
  - **2026-12-27 進度：** 統計頁已有「題目重點」（最常被考、答錯率最高各前 10，可切換單字／意思，點了打開卡片）。剩餘：依語言篩選、列出沒有題目的卡、把文章的連結算進去。
  - **Scope:** 統計頁一張圖：每個詞義被題目（與文章）連結的次數排行，可依語言篩選；看出哪些卡沒有題目、哪些被考太多次。
  - **Acceptance:** 從 `questions[].senseIds` 推導，不另存；點了可跳到卡。

- [x] P1 AI 題目解析與鞏固題（參考 ../Mentorion）（2026-12-19：`shared/questionCoach.ts`、`QuestionCoach`、`QuestionSetRunner`）
  - **Scope:** 答錯或想看時，AI 解析這一題；可以「出幾題類似題鞏固」，走即時練習的流程：先出題、作答，答完再選哪些存進題庫。現在的即時練習也改成同樣的「答完再選要存哪些」。Mode A／B／C 共用同一套 Prompt 與 schema。
  - **Acceptance:** 沒有 Key 時能用 Prompt Bridge；存題走 `/api/import`；有解析測試。

- [ ] P1 選定多義卡裡的某一個意思
  - **Context:** 多義詞的卡在卡庫裡難以選到其中一個意思（多選、加標籤、合併時都需要）。
  - **Acceptance:** 卡庫卡片上可以單選其中一個意思；詳情頁的意思分頁也能直接選。

- [ ] P2 多義詞詳情的意思側欄改成可收合
  - **Context:** 一詞多義時左邊是意思清單，整體變窄，上方的動作列會折到第二行。
  - **Scope:** 側欄預設收成窄條（只顯示編號），滑鼠移上去或點了才展開、蓋在內容上，不推擠版面。
  - **Acceptance:** 桌面寬度動作列不折行；手機維持現在的橫向分頁。

- [ ] P3 已熟練的卡片與題目：在卡庫與題庫裡批次決定（繼續循環／封存／刪除）
  - **Context:** 作者提出（2026-12-27）。熟練度到 6 之後仍最長每 180 天複習一次，不會畢業。完整的「待決定」清單先在 Mentorion 做（見它的 `TODO.md`）；那邊的關鍵是限時測驗會一次冒出一大批，當下沒空決定；Noema 一題一題複習、不限時，沒有這個問題，所以等已熟練的多到造成負擔再做簡單版。
  - **Decision（2026-12-27）:** 規則和 Mentorion 相同：複習途中不打斷；不寄 email；沒處理就照常循環；選過「繼續」就不再問，除非掉下 6 又重新升到 6。
  - **Scope:** 不做獨立頁面：卡庫與題庫加「已熟練、待決定」篩選，用現有的批次封存與刪除，再加「繼續循環」。待決定的項目從熟練度推導，只多存「已選繼續」的標記；這會改進度格式，開工前和作者確認。
  - **Acceptance:** 不處理時排程與現在相同；單字卡刪除前照舊顯示影響；有推導與標記清除的測試；桌面與手機寬度都看過。

- [ ] P2 AI 新增的關係連到多義詞時要選意思
  - **Context:** 關係的另一端是已有多個意思的詞時，現在顯示但不強制選。
  - **Scope:** 先在本機自動猜（不用 AI）：
    - 文字相似度：AI 給這個關係詞的釋義，和候選意思的系統語言定義比對；中日韓用字元二元組（bigram）、拼音文字用詞，算 TF-IDF 或 BM25 分數。
    - 圖的訊號：候選意思和這張新卡的其他關係詞已經相連（共同鄰居）就加分。
    - 第一名明顯贏過第二名（分數差超過門檻）才自動選；否則標 *，選好前不能新增。
  - **Acceptance:** 不會寫進連錯意思的關係；有比對規則的測試。

- [ ] P3 局部圖滑過關係時並排兩邊的定義
  - **Decision（2026-12-19）:** 同義詞之間的細微差異不另外存，靠各意思的定義與用法說明寫清楚（AI Prompt 已要求一張卡只寫一個意思）。
  - **Acceptance:** 滑過局部圖的一條關係，並排顯示兩端的定義，看得出差異。

- [ ] P2 局部圖的長標籤不遮住其他節點
  - **Acceptance:** 節點文字超過一定長度就截斷加 …，滑鼠移上去看全文。

- [ ] P3 新增卡片時依意思推薦
  - **Context:** 寫法相近的推薦已經做好（`shared/similarForms.ts`）。意思相同（例：翻譯相同）的卡通常是同義詞，不是重複。
  - **Acceptance:** 填了翻譯或定義後，列出意思相同的卡，可以一鍵加成同義關係。

- [ ] P2 學習路線打開時加語言選單
  - **Context:** 全域學習語言已拿掉（同時學多個語言），學習路線先鎖住，暫時用「上次選的語言」（`src/langs.ts` 的 `lastLang`）。設計在 [docs/design/card-library-design.md](docs/design/card-library-design.md)〈同時學多個語言〉。
  - **Acceptance:** 打開 `ROADMAP_ENABLED` 時，學習路線頁有自己的語言選單；換語言不影響其他頁的語言篩選。

- [ ] P2 用法說明支援 Markdown 小子集
  - **Context:** 作者選自己寫、不加依賴；規則在 [docs/design/card-language-design.md](docs/design/card-language-design.md) 的〈用法說明支援 Markdown〉。
  - **Acceptance:** `**粗體**`、`*斜體*`、`` `code` ``、條列、換行、連結能顯示；原始 HTML 一律跳脫；有測試。

- [ ] P1 卡庫的「相關題目」與題目↔卡片互連（參考 Mentorion 的題目↔筆記）
  - **Context:** 設計在 [docs/design/question-link-design.md](docs/design/question-link-design.md)。題目的 `senseIds` 已經是多對多連結，格式不用改；只連重點詞（作者決定）。
  - **Scope:** 卡庫每個意思列出相關題目（依題型分組、點了到題庫）；題庫每題列出連到的卡；連上、解除連結；未連結題目區。複習卡背不顯示。
  - **Acceptance:** 連結與解除走 `/api/import`；刪詞後題目出現在未連結區；跳轉用卡片連結的書籤。

- [ ] P2 練習模式裡的題目：造句、對話、翻譯、情境
  - **Context:** 設計在 [docs/design/question-link-design.md](docs/design/question-link-design.md)〈練習模式裡的題目〉。例：「以市場為主題跟 LLM 對話，angkutan 至少用 3 次」。
  - **Scope:** 新題型與欄位（重點詞、主題、使用次數、參考答案）會改 schema，開工前和作者確認；實戰練習可以從題目開始，紀錄指向題目；離線檢查重點詞的使用次數；AI 回饋 Mode A／B／C；沒有 AI 時參考答案自評。
  - **Acceptance:** 沒有 API Key 時能作答、檢查使用次數、自評；有 SM-2 進度；有使用次數檢查與解析的測試。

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

- [ ] P3 多模態題目（圖片、影片、漫畫挖空）
  - **Context:** 作者的未來展望（2026-12-16）：Noema 專門學語言，題目不一定只有文字。先把文字版的 MVP 做穩，再往這裡擴充。
  - **Scope:** 題目可以帶圖片或影片（存在 Vault 的資源資料夾，不放外部連結）；例：把漫畫對話框挖空讓人填、看圖選詞、聽影片片段填空。會改 Vault 結構與交換格式，開工前要和作者確認。
  - **Acceptance:** 沒有網路、沒有 API Key 時一樣能做；匯出入能帶著資源檔。

## Author-driven

- [ ] P0 Vault 改用資料庫（為大量資源包做準備）
  - **2026-12-22 進度（Phase 1 + FTS5/分頁後端完成）：** 後端 `server/vault.ts` 已全面改用 Node 22 內建 `node:sqlite`（`<vault>/noema.db`，WAL + 外鍵 + 索引 + FTS5 `trigram` 全文檢索），`Noema-Vault` 已完成遷移並驗證 100% 筆數一致，並已提供 `/api/library` 與 `/api/questions` 分頁搜尋 API 及 `tools/bench-sqlite.ts` 10 萬詞／100 萬題基準腳本。剩餘：前端卡庫與題庫改接後端分頁 API、唯讀大型資源包按需掛載。
  - **Context:** 作者提出（2026-12-19）：資源包（IELTS、GRE、TOEFL、國高中英文與國文）可能有十幾萬到百萬題。現在一個實體一個 JSON 檔、啟動時整個 Vault 讀進記憶體、前端拿整份快照，到這個量級會慢又吃記憶體。
  - **Decision（2026-12-19）:** 趁資料量還小，整個 Vault 改成 SQLite：作者很少用 Git 改內容，直接看資料也可以用 SQLite 工具，以後在 App 裡編輯即可。用哪一套資料庫見 Discussion〈資料庫選型〉。
  - **Scope:** `server/vault.ts` 改成讀寫資料庫，`shared/model.ts` 的 zod schema 仍是唯一型別來源；現有 JSON Vault 一次性遷移（先備份）；匯出／匯入仍是 JSON 交換格式（`shared/exchange.ts`）；前端改成分頁向伺服器查詢，不再一次拿整份快照；資源包唯讀、用到才讀，只把挑進來的卡寫進使用者資料。會改 AGENTS.md 的「Vault 是 Git 友善的檔案」不退化條件、vault-spec 與 Git 同步方式，開工前和作者確認細節。
  - **Acceptance:** 現有 Noema-Vault 遷移後內容與進度一筆不少（有比對測試）；10 萬詞、100 萬題的合成資料下，啟動與卡庫翻頁都在 1 秒內；匯出檔格式不變。

- [ ] P1 手機版第一版：離線複習與新增單字，連得到電腦時同步
  - **2026-12-30 進度：** 已實作，規則見 [offline-sync-spec.md](docs/specs/offline-sync-spec.md)。剩作者在真的手機上驗證（REVIEW.md）。
  - **Context:** 作者提出（2026-12-23）。手機要能像 Anki 一樣離線使用，再和電腦同步。電腦是同步點，只有同步時要開著；不用雲端帳號。
  - **Decision（2026-12-23）:**
    - 形式是可安裝的網頁（PWA），經 Tailscale 的 HTTPS 網址連電腦（離線功能需要 HTTPS，區網的 `http://<IP>` 不行）。
    - 第一版手機只做複習和新增單字；編輯卡片與 AI 補充留在電腦。
    - 複習進度逐張卡比對上次同步後的變化：只有一邊複習過就用那一邊；兩邊都複習過就用下次複習日較近的那邊，記憶資料（穩定度、難度）整組拿；都沒複習就不動。沒被選到的那次不影響排程，但留在複習紀錄裡。不照時間重算。
    - 電腦刪掉的卡，手機不會加回來（2026-12-30：手機只送自己新增的內容，不必另外留刪除紀錄）。
    - 之後手機能編輯卡片時，每一欄用最後修改時間較晚的那邊；例句、搭配詞整欄算一份。第一版不做。
  - **Acceptance:** 電腦關著時手機能複習與新增單字；連上後自動同步，重複同步結果不變；上面每條規則都有測試；同步中斷不會遺失手機上的紀錄；桌面與手機寬度都看過。

- [ ] P1 第一批種子內容
  - **Decision needed:** 先做哪個主題（例：食物、家庭、地點）與多少個詞。
  - **Acceptance:** `content/` 有一個可匯入的內容包，通過 `tests/content.test.ts`。

- [ ] P2 要不要還跑卡庫的一次性轉換
  - **Decision needed:** 有了「就緒」狀態後，資料齊、沒有進度的卡自動是就緒，在卡庫「就緒」分頁可以一次全部加入複習，所以 `tools/activate-cards.ts`（把這些卡直接轉成學習中）多半不需要了。作者決定是刪掉這個工具，還是照舊跑一次。
  - **Acceptance:** 工具刪掉（連同 `shared/activateCards.ts` 與測試），或作者同意後執行 `npx tsx tools/activate-cards.ts <Vault 路徑> --write`。

- [ ] P2 Articles：文章成為可以學、可以連結的內容（作者提出，2026-12-27）
  - **2026-12-29 進度：** 第一步完成，題目改用 `links`，資料與格式已支援文章連結；剩第二、三步。
  - **Context:** 題目現在只能連到單字的意思（`links`、`testedWords`）。考整篇文章的題目（賞析、主旨、作者用意）沒有特定單字，連不到任何東西，也進不了統計頁的「題目重點」。閱讀測驗已經有 `Passage`，題目用 `passageId` 掛上去，但沒有集中看文章的地方，單題也不能事後連到文章。
  - **Decision（2026-12-27）:** 沿用 `Passage`；題目用帶類型的 `links` 連到意思或文章；文章沒有熟練度。規則與實作順序見 [question-link-spec.md](docs/specs/question-link-spec.md)。
  - **Scope:** 依規格的三步實作；做完後把既有沒有重點單字的題目補連到對應的文章。
  - **Decision needed:** 規格的〈待確認〉；節錄與出處怎麼存。
  - **Acceptance:** 考文章的題目能從文章找到，也能從題目跳到文章；舊題目與舊匯出檔照常可用；連結寫入走 `/api/import`。

- [ ] P2 Grammar：文法點成為可以學、可以連結的內容（作者提出，2026-12-27）
  - **Context:** 考句型或文法的題目同樣沒有重點單字，出題 Prompt 目前要 AI 留空 `testedWords`。相關：下面的〈句型清單〉、Discussion 的「各語言文法模組」、學習路線每集的文法說明。
  - **Scope:** 每個語言的文法點（名稱、說明、例句）；題目用 [question-link-spec.md](docs/specs/question-link-spec.md) 的 `links` 連到文法點；AI 出題時標出在考的文法點；「題目重點」可以用文法統計。
  - **Decision needed:** 文法點由誰列（內建清單、自己加、AI 建議）；AI 標的名稱不一致時怎麼對到同一個文法點；要不要有熟練度與複習；和句型清單是不是同一件事。改 schema 前先和作者確認。
  - **Acceptance:** 考文法的題目能連到文法點並進統計；沒有 API Key 時能手動建立與連結；三軌 AI 共用同一套 Prompt 與 schema。

- [ ] P2 句型清單
  - **Decision needed:** 三種語言各自的基本句型，以及如何對應到詞義。

- [ ] P3 書籤與標籤分組（作者提出，2026-12-16；之後再做）
  - **Context:** 卡片可以加書籤；同一個標籤的詞自成一組（group），可以只看、只複習那一組。詞已經有 `tags`（例：`manual`、`ai-made`），卡庫的書籤列（`src/bookmarks.ts`）是瀏覽用的暫時路徑，不是存起來的書籤。
  - **Decision needed:** 書籤存在哪（Vault 內容、進度，或只在瀏覽器）；分組是否就是標籤，還是另外命名的清單；分組要出現在卡庫篩選、複習篩選，還是兩邊都有。
  - **Acceptance:** 規則和作者確認後寫進 card-library-design，再實作。

- [ ] P2 進度檔的 Git 衝突策略
  - **Decision needed:** 兩台電腦都複習過時 `progress/review-states.json` 容易衝突。選項：維持單檔並以較新為準、改成每個項目一行（JSON Lines）、或每天一個檔案。

## Discussion

- **授權、免費發布與未來商業化**（作者 2026-12-20）：程式碼先公開並採用 [PolyForm Noncommercial 1.0.0](LICENSE)；允許條款涵蓋的非商業使用、修改與散布，商業使用另洽權利人。這是 source-available，不是符合開源定義的授權。未來可考慮免費上架 App Store，也不排除自行商業化或調整新版本發布方式；已授權的舊版本可能繼續依原條款使用與散布。作者不要求任意撤銷遵守條款者的使用權，也不因商業化可能性而決定將 repo 設為 private。
  - 待確認：內容包、文件及其他非程式碼內容的權利與授權範圍；第三方套件、素材和外部貢獻的授權與聲明；各 AI 工具的適用條款及人類創意投入紀錄。公開免費 App 同樣須遵守第三方授權與平台規則；上架前另評估技術打包、成本與各地適用法律，必要時諮詢律師。
- **做成獨立安裝的 App（像 Anki，不用帳戶）**（作者 2026-12-19：完成度更高後再處理）：現在要 Node.js、`npm install`、`npm run dev`。選項：Electron（直接帶 Node，伺服器不用改，安裝檔較大）、Tauri＋Node sidecar（安裝檔小，要另外打包 Node）、PWA（不能讀寫本機資料夾）。待定：使用者怎麼更新（自動更新、版本提示、資料遷移跟著版本走）、macOS 簽章與公證、Windows 簽章。
- **資料庫選型**（作者 2026-12-19 決定改用資料庫，選哪一套待定）：要能單檔、離線、跟著 App 安裝、不用另外架伺服器。
  - SQLite：Anki 就是用它；單一檔案、交易安全（WAL）、全文搜尋（FTS5）。Node 22.5 起內建 `node:sqlite`（不用新依賴，但仍標為實驗性）；`better-sqlite3` 穩定、快，但是原生模組，打包 Electron 時要重新編譯。
  - libSQL（SQLite 的分支）：多了內建的同步與遠端複本，以後想跨裝置同步時有用。
  - DuckDB：適合統計分析，不適合大量小筆寫入（複習評分）。
  - PGlite（WebAssembly 版 Postgres）、瀏覽器的 IndexedDB：可以在瀏覽器或 PWA 裡跑，但效能與工具比 SQLite 少。
  - 待定：跨裝置同步怎麼做（SQLite 檔不適合 Git 合併；可以像 Anki 匯出／匯入，或另外做同步）。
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
- 外出時用手機連本機（Tailscale；離線與同步的做法已定，見 Author-driven〈手機版第一版〉）：熱點同網段的 `dev:lan` 只在電腦旁邊可用。Tailscale 以 WireGuard 建私人點對點網路（tailnet），每台裝置得到固定 `100.x.y.z` IP 與 MagicDNS 名稱，協調伺服器只交換金鑰、資料不經過它，打不通時才經 DERP 中繼（仍加密）。手機與電腦登入同一帳號後，手機用 5G 也能連回家裡的電腦，且外人連不到（不同於 ngrok 公開網址；本 App 沒有登入牆，不應公開到網路）。待確認：Vite `server.allowedHosts` 要加 MagicDNS 名稱；`tailscale serve` 可提供 `https://<機器>.<tailnet>.ts.net` 憑證，讓加入主畫面的 PWA 能用離線快取與推播。
