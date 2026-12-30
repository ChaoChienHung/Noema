# 實驗與踩坑紀錄（Provenance & Failure Log）

持續追加的紀錄檔：每次把重複錯誤轉成自動化測試或調整 Agent 工作流邊界時，記錄「原本怎麼做、哪裡踩坑、最後確立什麼護欄」，讓不同模型或新對話接手時都能理解規範由來。

| 日期（Date） | 工作流／改動（Workflow / Change） | 發生過的問題或漂移（What was tried / failed） | 解法／確立的護欄（Durable fix / Guardrail） |
| --- | --- | --- | --- |
| 2026-12-30 | 多義詞的卡片內容 | 很多卡的同義詞、例句掛到同一個詞的別的意思，也有兩張卡意思重疊、定義只有翻譯詞。Prompt 只說「這個意思」，補例句與關係時沒列出其他意思；`normalize`／`relations` 用「第幾個意思」對內建字庫與 WordNet，拆卡時整份複製例句 | 三個卡片 Prompt 共用 `senseQualityRules`，補充一律列出其他意思；工具改用 `matchingSense`（ID、定義或單一意思），不照順序猜、不自動拆卡；`tests/senseQuality.test.ts` |
| 2026-12-25 | 隨手筆記疊在卡片視窗上 | 修了兩次，自動測試都說筆記在最上面（`elementFromPoint`、網頁快照），使用者的 Safari 卻看不到：可捲動的 `<dialog>` 在實際合成畫面時把裡面的 fixed 元素裁掉 | 筆記改用 `popover` 進最上層。視覺問題不能只看 DOM 判斷；Safari 要抓視窗實際合成的畫面確認 |
| 2026-12-15 | Vault 啟動時拆開「A、B」翻譯詞 | 作者自己開著 `npm run dev`（`tsx watch`），agent 改伺服器程式時熱重載，啟動檢查直接在作者的 Vault 上跑了（agent 本來只打算在複本上試） | 動到 `Vault.init` 或任何啟動時會寫檔的程式前，先用 `ps` 看有沒有作者的 dev server 在跑，有就先請作者停掉；寫檔的啟動步驟一律先寫備份 |
| 2026-12-15 | 移除 Concept，關係改連在詞義上 | 概念模型靠文字規則（概念建模指南）判斷怎麼切概念，AI 與人都容易切錯；跨語言反義也只能靠自覺不要寫 | 改由 schema 與 `checkReferences` 擋：關係兩端排序存一次、不能指向自己、`antonym`／`contrast` 跨語言直接拒絕；遷移與升級當時有測試；升級完後遷移程式已移除，舊版改為明確拒絕（`tests/exchange.test.ts`、`tests/vault.test.ts`） |
| 2026-12-19 | 未註冊的詞改看內容 | 只靠 id 形狀（`p-` 開頭）判斷未註冊；Vault 3 之前在原地補了內容的佔位卡（liable、excerpt、libel）留著 `p-` id，有定義、在複習中，卻不進卡庫、膠囊標「未新增」，新增同拼法的詞也接不上，變成兩張 | 一律用 `isUnregistered`／`ContentGraph.isUnregistered`（推出來的 id＋沒有內容），`isPlaceholderId` 只留在 placeholders.ts 與草稿裡；`tests/placeholders.test.ts` 有案例 |
<!-- 有新的踩坑與護欄調整，依格式往上追加。 -->
