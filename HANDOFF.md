# Handoff

## Snapshot

- 2026-12-26：AI 新增單字與 AI 填寫的 Prompt 規定原文定義一定用卡片語言。`saveContent` 改成只寫有變的列（使用者卡庫的複本上由約 2 秒降到 0.2 秒），增刪關係改為樂觀更新。
- 2026-12-26：擴充包的卡片列表改用和卡庫共用的 `LibraryWordCard`（一列一個詞、可點開預覽、一頁 20 個詞）；桌面與 375px 看過。
- 2026-12-25：字卡品質第二輪：使用 Princeton WordNet 3.1 dry-run 後補入 1,533 張英文 definition、拆出有詞典依據的 33 張 sense（後續標點再整理）；繁中 definition 一律使用「。」。新增 `relations` CLI，補入 40 條內建字庫關係與 751 條單義英文詞的 WordNet 同義／反義，Vault 目前已註冊卡片有 2,662 條關係。以使用者指定詞逐張修正 `tarnish`、`sully`、`dejected`、`countenance`、`sanction`、`embargo`、`belabor`；`sanction` 新增批准義並連到 `assent`，制裁義連到 `embargo`。CLI 新增 `merge`、definition translation、example 編輯能力。54 檔、377 測試、lint、build、Vault validate 通過。仍有 304 張卡缺原文 definition，且自動拆分翻譯是否應分開仍需人工審閱，未 push。
- 2026-12-25：再修正 `courteous`、`cordial`、`virtue`、`fallacious`、`meretricious`、`malevolent`：補完整雙語 definition、詞性與例句；`cordial` 合併重複 sense，`virtue` 拆清一般優點／道德美德／by virtue of。測試仍為 377 項通過，未 push。
- 2026-12-25：作者要求先 push 後繼續補齊；已 push `1c12753` 與 Vault `0faae5f`。修正 WordNet offset，definition 缺漏從 304 降到 0，補入 1,903 張英文 definition／例句與唯一可推導詞性；關係補到 13,666 條。新增片語 definition、`elaborate` 形容詞拆成兩義，修正 `reprimand`、`cognizant`、`agonizing`。目前仍有 284 張缺自然例句、759 張缺詞性、2,609 張缺語域、2,665 張缺發音、2,934 張缺搭配詞；這些沒有可信來源，不能用模板冒充完成。測試 377 項、lint、build、Vault validate 通過；本輪尚待提交與 push。

- 2026-12-25：新增 `tools/cli.ts` 的 `audit`、`normalize`、`edit` 指令與 [card-content-quality.md](docs/agents/card-content-quality.md)。對 `../Noema-Vault` 做過備份 `/tmp/noema-before-card-quality.db`；已寫回 4,046 張已註冊 Sense card 的句點，並從內建字庫補齊 444 張可可靠對應的卡片欄位。`audit` 目前顯示 823 張仍缺原文 definition、1,347 張仍缺例句、2,165 張疑似多義候選；這些需要人工或可信字典來源，CLI 不會臆造。專案測試與 Vault 參照驗證待本次收尾完成。

- 2026-12-25：彈出視窗（編輯卡片等）開著時，⌘. 的隨手筆記會疊在上面並可操作（`src/modalLayer.ts`；Safari 裁掉的問題改用 popover 修好，標題列加筆記按鈕）；桌面與 375px 看過。刪關係不刪卡補了測試。複習頁在卡因換系統語言而鎖住時會說明張數與補定義入口。在書籤裡刪卡會回到前一張；書籤列不再被卡片蓋住、最多約兩排；音標與待確認編號不再斷行。刪除和擴充包原版不同的卡前會提醒。

- 2026-12-24：內建擴充包改成共用字庫加名單（`content/library/`、`content/packs/`，規則見 `docs/specs/data-model-spec.md`，由來見 `docs/design/content-pack-library-design.md`），GRE 已搬入、ID 不變；`pack` 工具改寫字庫（`docs/workflows/pack-enrichment-workflow.md`）。單字總表 `wordlists/單字總表.csv` 已重新標記：國中 2,000、高中 4,150、TOEFL 與 IELTS 各 4,500（合計 4,937）、GRE 1,000；要做的卡不變。標記依據是 NAWL、大考中心 4–6 級扣掉和考試主題無關的字，以及自選的常用學術字，作者還沒看過。試做 15 字 20 張高中卡（`content/packs/senior.json`，同時列入 toefl、ielts），**等作者看過品質再大量產生**。單字總表與 GRE 以外的名單由 `.gitignore` 擋住，只在本機；卡片在字庫，會進 repo。

- 2026-12-23：手機連電腦使用（不含離線）完成：手機版面、加入主畫面、Tailscale 主機名單；詳見 `REVIEW.md` 第一項與 `README.md`。真手機與真 Tailscale 尚未驗證。離線版見 `TODO.md`，要先寫設計頁。

- 2026-12-23：新增「待確認」關係：連到多義詞、不知道是哪個意思時先連上，點進那個詞逐條選（`ContentGraph.unsureWord` 推導，Vault 與交換格式不變；規則見 `docs/specs/vault-spec.md`）。推薦單字的做法寫進 `docs/tech/word-recommendation.md`。

- 2026-12-23：卡庫的「補充用法」改為「補充」：原本 `needsEnrichment` 排除沒有定義的卡，鎖定中的卡永遠不會列出；按鈕也只算上次選的語言。現在鎖定的卡都列、排最前面，AI 一併補定義、詞性、語體與讀音。內容包挑選頁：已加入的項目改為排最底下、標「已加入」、不能勾選。刪除整個詞時關係保留，改接到同拼法的未註冊詞（`shared/deleteSense.ts`）。

- 2026-12-23：GRE 包擴成 1,000 詞、1,074 詞義、322 條關係，補齊所有卡的中英定義、用法說明、音標、詞性、語域、搭配詞、詞源與例句翻譯；刪 5 張重複詞義、`ecletic` 改正為 `eclectic`。新增詞來自 Magoosh 詞表，只取詞，定義與例句為自行撰寫。665 個詞義沒有關係（卡庫「補充用法」會計入）。暫存 Vault 整包匯入成功，桌面與 375px 看過。內容包挑選頁的卡片格改為每頁 20 張（切換由 5.7 秒降到 1 秒內），分頁列抽成 `src/components/Pager.tsx`，卡庫與題庫共用。

- 2026-12-22：修正內容包列表的鎖定標籤被拉滿整列。

- 2026-12-22：內容包的列表、卡片格與唯讀詳情依系統語言標示缺定義的已鎖定卡，仍可挑選加入。四語切換已打通，主選單、設定、複習頁、擴充包、匯入／匯出、統計及部分共用元件已新增印尼文與韓文；卡庫、題庫主畫面、筆記、卡片狀態、說明視窗、匯入訊息及伺服器常見錯誤已補翻譯；印尼文與韓文手冊已接入 API，集中驗證錯誤表已翻譯；閱讀、實戰、卡片詳情等主要文案已補翻。部分編輯、AI 與其他動態介面仍回退英文，完整翻譯尚未完成。中文手冊已修正過時的 SQLite 描述。

- 2026-12-22：內容包挑選頁可切換列表與卡片格；卡片格與卡庫共用 `LibraryWordCard`，選取跨檢視保留，點詞或詞義可開唯讀詳情與關係。

- 2026-12-22：從個人 Vault 的 GRE 標籤整理 145 詞、181 卡至 GRE 包；食物範例移到測試素材。介面「內容」改為「擴充」（英文 Explore）；181 張未開始複習的 GRE 卡已移出個人 Vault，進度保留；移除一條跨卡關係，完整操作前備份在 `/tmp/noema-gre-before-removal.json`。

- 2026-12-22：卡庫與題庫統一顯示「已鎖定」，保留缺漏提示。

- 2026-12-22：複習改樂觀更新與背景佇列（docs/tech/optimistic-update.md），桌面與 375px 延遲 9 秒仍能立即換題。lint、build 通過，單 worker 331 項通過；並行時 vaultCache 快取啟用測試曾失敗。

- 2026-12-21：CLI 見 README。英文筆記新增 2,629 詞、3,515 卡，改接 81 詞，本批僅保留 GRE（181 卡）。

- 2026-12-21：題庫可以編輯、刪除、預覽題目（`QuestionForm`、`QuestionPreview`、`shared/questionEdit.ts`、`shared/deleteQuestion.ts`）。
- 2026-12-20：AI 出題素材欄與詞義卡狀態列調整；`vaultCache.test.ts` 並行時偶爾失敗，單 worker 通過。
- 2026-12-19：標籤、三軌實戰、閱讀模式、內容包挑選、詞義合併與題目解析等功能已實作；詳見現有程式與規格。

## 等作者決定（會寫真的 Vault，都只在複本上跑過）

- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張有定義、沒進度的卡直接加入複習。不跑也行：它們現在是封存，可在卡庫一次加入。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- `.env.local` 指向 `../Noema-Vault`；手動測試用暫存 Vault（`NOEMA_VAULT=<暫存路徑> npm run dev`），避免影響使用者資料。

- 作者提過、還沒排的：光譜型詞的排列、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
