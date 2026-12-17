# Handoff

## Snapshot

- 2026-12-17：
  - **新增單字關係介面統一與題庫重複語言標籤修正**：`AddWord.tsx` 改用與單字詳情（`WordDetail.tsx` `RelationList`）相同的 `.neighbors` 分列關係介面（依 `RELATION_KINDS` 顯示同義詞、非單語時的翻譯＋語言選單、反義詞、容易混淆，選取後呈色碼膠囊、`SensePicker` 擋 Enter 誤送出表單，移除舊的獨立翻譯輸入欄與 `.relation-row`／`.target-chosen`／`.translation-row` CSS）；`QuestionBankView.tsx` 過濾掉與題目語言名稱相同的 `q.tags`（修正多語言篩選時出現兩個 `English` 的問題）。驗證：測試 236、lint、build 通過（未執行瀏覽器實機截圖，因本機 Chrome 未開啟 remote debugging）。
  - **複習答題防重刷與閱讀快閃練習**：`ReviewView.tsx` 練習題按「檢查」當下立即同步進度（`onChange()`）並以 `pinned` 鎖住該題供看解析，按「繼續／Enter」才解除，修掉切分頁回來重問同一題的漏洞；`ReadingView.tsx` 改為「新增練習題」直接進入快閃作答（不寫 Vault），交卷後再選擇「儲存素材與題目」或「不儲存，返回」。
  - **局部圖超量處理、容易混淆去重、連結數排序**：`LocalGraph` 超過 12 節點改交錯雙圈（上限 18）、改用 `pickBalancedNeighbors` 均衡輪流抽樣、下方圖例加上數量並可點擊切換顯示；`ContentGraph.neighbors` / `recommend`、`SenseEditor`、`senseFillBridge` 與 `cardBridge`（含 Prompt 與解析）皆排除已在同義／反義出現的容易混淆詞；卡庫（`WordsView`）與題庫（`QuestionBankView`）新增「連結最少／連結最多」排序並於該排序下顯示連結數（`ContentGraph.lexemeLinkCount` 計算關係＋題目＋文章）。
  - **狀態列固定尺寸與同尺寸細框膠囊**：`CardStatusControl`（單字詳情、題庫、字母／題目卡共用）的狀態標籤、熟練度下拉（`4.5rem × 28px`，`tabular-nums`）與「加入複習／封存」按鈕（`min-width: 5.5rem`／英文 `7.5rem`，高 `34px` 對齊右側圓形圖示按鈕）改為固定寬高，「封存」改為同尺寸細框膠囊（`.card-status-archive`），切換狀態時不跳動。
  - **AI 填寫單字卡補上同義／反義／容易混淆**：`shared/senseFillBridge.ts`（帶入已連上的關係、明寫沒有就留空不要硬湊）、`SenseEditor.tsx` 改成分組勾選並在存檔時一併連上；`shared/cardBridge.ts` 同步補強不硬湊提示。
  - **熟練度獨立篩選、標註與手動調整**：卡庫篩選列統一加上方標籤（語言／狀態／熟練度／排序），`狀態` 移出已熟練、新增 `熟練度`（Lv.0–Lv.6）下拉與每張卡的 `Lv.X` 標籤；`CardStatusControl` 可手動切換 Lv.0–Lv.6（`shared/srs.ts` `setMasteryLevel`、`POST /api/progress/mastery`，預設穩定度與到期日為 0→今天、1–6→1/3/10/30/90/180 天後）。
  - **介面文案與編輯**：所有「已鎖定」改為「鎖定」；單字詳情標題旁可原地修改拼寫（`lexeme.form`，走 `/api/import`）；意思編輯按鈕移至狀態列與刪除並列。
  - **Agent Persona**：新增 `docs/agents/persona.md`（平等對話夥伴、雙向尊重、作品歸屬與決策邊界、溝通原則），於 `AGENTS.md` 以 `@[persona](docs/agents/persona.md)` 引入，並已複製一份到其餘 10 個含 `docs/agents/` 的專案及 Ludwigia Toolkit 範本。
  - **使用手冊、Info 視窗、翻譯辭典形與 UI 整併**：新增 `docs/guide/user-guide.md`、`shared/helpBridge.ts`、`/api/help/doc|ask`、`HelpModal.tsx`＋`MarkdownView.tsx`；AI Prompt 與 `sense-modeling-guide.md` 補上中文形容詞翻譯不加尾綴「的」規則；鎖定卡補資料改共用 `SenseEditor`（含 AI 填寫、撐滿寬度、拿掉多餘提示、統一膠囊樣式）；側欄「設定」對齊「說明手冊」並改為置中彈出視窗；修正新 CSS 對齊 `tokens.css`。
  - **題庫分頁、AddWord 提示與跨來源匯入去重**：側欄新增「題庫」分頁（`QuestionBankView.tsx`，單列顯示、語言／題型／狀態／熟練度篩選＋手動／AI 新增題目彈窗）；修正新增單字既有意思清單重複詞形；`shared/exchange.ts` 實作跨來源同語言同拼寫併進既有詞條（既有讀音／詞源保留、缺了補上；同定義復用並重導參照、不同定義加為新意思）。
  - **全站反白工具列＋詞根／詞源**：新增 `SelectionActions.tsx`（反白文字浮出「建立新卡」與「以 AI 出題」，支援不綁既有詞義直接以反白素材出題）；`lexemeSchema` 新增選填 `etymology`（詞根／詞源），串接 `WordDetail`、`SenseEditor`、`AddWord`、`senseFillBridge`、`cardBridge`（舊詞條已有詞源保留、缺了補上）。
  - 驗證：測試 231、lint、build 通過。
- 2026-12-17：**SM-2 換成 FSRS**（作者決定，和 Mentorion 統一）：`shared/fsrs.ts`、規格 `docs/specs/fsrs-spec.md`、共用測試資料 `tests/fixtures/fsrs-vectors.json`。保留率 90%、最長 180 天、評分四級（1–4）、熟練度 0–6（6 = 已熟練，只是標記，照樣複習）。卡片狀態剩已鎖定（缺資料）／封存（就緒＋鎖回去合併，`archived`）／複習中；API 換成 `/api/progress/archived|start|archive`，`MasteredToggle` → `CardStatusControl`。舊進度與評分紀錄讀進來時換算，不改 `version`。作者開著的 dev server 已把 `../Noema-Vault` 的 155 筆進度寫成新格式（核對過，無殘留舊欄位；`review-log.jsonl` 新舊混存，讀時換算）。Mentorion 由另一個 session 同步改。
- 同輪：卡庫清單可切換直式卡片格／列表（設定 `libraryView`，預設卡片格）；刪除改成以意思為單位（`shared/deleteSense.ts`、`/api/senses/delete`，取代 `/api/lexemes/delete`，垃圾桶在每個意思的狀態列）；AI 填寫多了讀音（標音方式在 `shared/languages.ts` 的 `PRONUNCIATION_STYLES`）與翻譯建議，編輯表單的讀音欄統一叫「讀音」。
- 驗證：測試 221、lint、build、文件檢查通過；暫存 Vault（真 Vault 的複本）看過複習、卡庫封存／加入複習、卡片格（桌面、375px）、AI 填寫貼回並存檔（翻譯三條連上）。
- 2026-12-17（未提交）：**介面跟著系統語言**（中文；其他語言一律英文）。各檔 `defineMessages` 中英目錄（`shared/i18n.ts`、`src/i18n.ts`），AI Prompt 加 `uiLang`，伺服器看 `X-Noema-Lang`；驗證／Vault／解析訊息只寫中文，英文介面由 `shared/issueText.ts` 翻。**一鍵複製 Prompt**（`src/clipboard.ts`、`src/bridgeMessages.ts`）。同輪：卡庫重做（篩選卡、分頁、批次列）、詞性／語體／每個意思的讀音（選填）、意思側欄、AI 填寫（`shared/senseFillBridge.ts`）。作者 Vault 已改：詞性與讀音拆分、拿掉 256 個「English」標籤、`zh-literary` 標籤改成「國文」（111 筆）。
- 驗證：測試 197、lint、build、文件檢查通過；暫存 Vault 看過中文與英文（桌面、375px），瀏覽器面板沒有剪貼簿權限，複製失敗時的提示正常。英文介面裡沒有英文定義的卡仍是已鎖定（照系統語言規則）。
- 作者 Vault 的 100 筆中文用法說明已移到 `noteTranslations["zh-Hant"]`，98 個詞檔、0 衝突；先在複本測試，再掃描確認無剩餘。中文短句及挖空選擇題改用一般句子字級。

- 2026-12-16：作者同意新增 `progress/review-log.jsonl`；複習追加日期、項目、評分、是否首次複習，統計頁顯示記錄開始後的次數、新學、連續天數、記得比例、12 週熱力圖和近 7 天。舊進度只存最後複習時間；目前進度匯出不含逐次紀錄，完整備份須保留 Vault 的 `progress/`。
- 作者 Vault 的 9 題中文填空已改成選擇題（含「纏綿」「泛起」），格式驗證通過；設定浮層調整層級避免被卡庫遮住。
- 卡庫狀態、固定欄位、關係新增、表單標籤及填空提示近期均有未提交改動；詳見 git diff 和 UI 規格。AI 出題 Prompt 已補強線索與不洩漏答案規則。
- 驗證：完整測試 186、lint、build、文件檢查通過；暫存 Vault 在桌面查看統計頁、桌面及 375px 查看設定浮層。手機統計畫面尚未充分驗證。使用者 Vault 的舊紀錄有 93 筆最後複習時間，不能推回逐次歷史。
- `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault，避免影響使用者資料。用 `git status --short` 確認既有未提交變更。

## 十步做了什麼（細節在各規格）

1. **壞檔隔離與「待修正」區**：`shared/vaultFiles.ts`、`server/vault.ts`、`/api/quarantine/fix|discard`、`QuarantineView`。
2. **agent 檢查回報**：Vault `review/<lexemeId>.json`、`shared/applyFinding.ts`、`/api/reviews/resolve`；流程 `docs/workflows/agent-card-review-workflow.md`。
3. **單字卡語言規則**：先選卡片語言、兩個定義欄、`noteTranslations`、下次複習的基準日。
4. **卡庫**：`shared/cardState.ts` 三狀態、`/api/progress/locked`、四分頁＋細分。
5. **同時學多個語言**：拿掉 `learnLang`，設定剩系統語言、`langs`、`lastLang`。同一輪也改了側欄分頁、彈出視窗、「紙本」配色、右邊的篩選欄（`FilterPicker`）、固定大小的翻面單字卡。
6. **翻譯可以選語言**：新增表單、卡庫「＋ 翻譯」、AI 批次預覽。
7. **卡片連結與書籤**：`src/bookmarks.ts`、`CardPeek`（複習卡背的連結與「詳細」）。
8. **合併兩個詞**：`shared/mergeLexemes.ts`＋`/api/lexemes/merge`。追加：題目說明文字以系統語言為鍵（`shared/questionText.ts`），缺的題目是已鎖定；題目卡大小固定、提示在下方、填空提示遮掉答案。
9. **AI 批次新增卡片**：`shared/cardBridge.ts`（Prompt、schema、解析、`matchForm`）、`/api/ai/cards`、`src/cardBatch.ts`（預設連法與 Draft，有測試）、`AiCardBatch`（卡庫右上角）。
10. 文件、TODO 收尾。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張有定義、沒進度的卡直接加入複習。不跑也行：它們現在是封存，可在卡庫一次加入。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- 「合併後兩個一樣的意思合成一個」規則還沒和作者確認，在 `TODO.md`。
- 作者提過、還沒排的：題目的編輯與刪除、光譜型詞的排列、AI 建議關係、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
