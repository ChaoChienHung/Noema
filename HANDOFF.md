# Handoff

## Snapshot

- 十步之後（未提交）：卡片多了「就緒」（已鎖定 → 就緒 → 學習中 → 已熟練；資料齊、沒進度＝就緒，「加入複習」才排程，就緒分頁可一次全部加入，`/api/progress/start`）；已鎖定的卡模糊＋鎖頭，點了才補必填欄位或解鎖；狀態列移到每個意思最上面。AI 新增搬進新增單字視窗右上角（`AiAddCards`），補充用法改成頁首按鈕＋彈出視窗，所有勾選框都用紙本樣式。作者 Vault 不用轉檔（192 張自動是就緒）。測試、lint 通過，卡庫在桌面與手機看過（複本）。

- 填空拼字線索支援拉丁字母片語與連字號（如 `d__n-to-e__h`）；題目的「提示」可再次點擊收合。相關測試、完整測試（183）、lint、build 通過；尚未實際檢查桌面與手機畫面。

- 依作者要求，Vault 現有詞與題目的標籤 `my-words` → `manual`、`en-vocab` → `english`（566 檔）；手動新增用 `manual`，AI 新增詞用 `ai-made`。`english` 是原有分類，包含部分中文翻譯詞。

- Updated: 2026-12-16. Branch: `main`。作者要求「全部一起做」的十步（2026-12-16）都做完，一次提交並推上 `origin/main`；用 `git log -1` 與 `git status --short` 確認。
- 本機 `.env.local` 指向 `../Noema-Vault`（作者的 Vault）。作者自己開著 `npm run dev` 時，改伺服器會熱重載並對真的 Vault 動作；手動測試用暫時 Vault（`noema-ui` 預覽設定指向 scratchpad 的複本）。
- 驗證（2026-12-16）：vitest 182、lint、build、`tools/check_docs.py` 通過；UI 在桌面、手機寬度與深淺色看過（AI 批次視窗用 Prompt Bridge 貼回的路徑在複本上寫入過；Mode B／C 只有伺服器測試，沒接真的模型）。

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

- `npx tsx tools/migrate-notes.ts ../Noema-Vault --write`：100 個中文 note 搬到 `noteTranslations["zh-Hant"]`。沒搬之前，這些卡的用法說明不顯示。
- `npx tsx tools/activate-cards.ts ../Noema-Vault --write`：141 張以前「還沒學」的卡轉成學習中。沒轉之前它們是已鎖定，不進複習。
- `npx tsx tools/migrate-question-text.ts ../Noema-Vault --write`：91 題的說明文字改成以語言為鍵。不跑也能用（舊字串照常讀）。

## 注意

- 「合併後兩個一樣的意思合成一個」規則還沒和作者確認，在 `TODO.md`。
- 作者提過、還沒排的：題目的編輯與刪除、光譜型詞的排列、AI 建議關係、對話裡的單字一鍵加成字卡、中韓印的台詞與文法課程、第二個故事。
