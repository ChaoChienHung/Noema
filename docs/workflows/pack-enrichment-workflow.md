# 內容包批次充實流程

替內建擴充包（GRE、IELTS、TOEFL、國中與高中核心單字）批次補卡片內容、出題或新增詞。各包共用一份字庫（`content/library/`），每包是一張名單（`content/packs/<代號>.json`），規則見 [data-model-spec.md](../specs/data-model-spec.md)。這是內容整理期用的暫時工具：`tools/pack.ts`（指令）與 `tools/packEdit.ts`（邏輯）。

- 只改 `content/library/` 與 `content/packs/`，不碰 Vault、不呼叫外部 AI。
- Prompt 與回答解析沿用 App 的三套 bridge（規則見 [ai-provider-spec.md](../specs/ai-provider-spec.md)）；寫入前走 `shared/exchange.ts` 的驗證、合併與參照檢查，有一筆不對就整份不寫。
- 內容包代號：`gre`、`ielts`、`toefl`、`junior`、`senior`。名單不存在時，第一次 `apply` 或 `add` 加上 `--write` 就會建立，名稱、標籤與語言取自 `PACKS`（`tools/packEdit.ts`）；建立後以名單檔為準。
- 每個指令只處理名單上的卡，但卡是共用的：改了一張，有這張卡的包都會變。
- 除了 `gre.json`，名單由 `.gitignore` 擋住，只留在本機；字庫的卡會進 repo。

## 步驟

1. 看缺什麼：`npm run -s pack -- stats`。
2. 產生一批 Prompt，貼給 AI（macOS 可接 `| pbcopy`）：

   ```bash
   npm run -s pack -- prompt gre questions --limit 10 | pbcopy
   npm run -s pack -- prompt gre cards --min-examples 2 | pbcopy
   npm run -s pack -- prompt junior words --words "ability, abroad" | pbcopy
   ```

   字庫已有的詞不必重做，直接加進名單（預設只預覽）；`prompt … words` 遇到這種詞會提醒。有好幾個意思時用 `--senses` 指定詞義 ID：

   ```bash
   npm run -s pack -- add toefl --words "abate, candid" --write
   ```

3. 複製 AI 的回答，先預覽再寫入：

   ```bash
   pbpaste | npm run -s pack -- apply gre -
   pbpaste | npm run -s pack -- apply gre - --write
   ```

4. 看預覽裡的 `outsideLinks`（連到字庫沒有的詞，見下方〈字庫外的連結〉）、`skippedRelations`（另一端在字庫裡有好幾個意思，沒有接）、`listed`（字庫已有同樣的卡，只加進名單）、`newMeanings`（已有的詞多了一個意思，確認不是同義改寫）、`duplicateQuestions`（同題幹，已略過）。
5. 用 `git diff content/` 檢查內容，跑 `npx vitest run tests/content.test.ts`。

`prompt … questions` 會自動跳過已有題目的卡，寫入後重跑同一個指令就是下一批。`prompt … cards` 不加 `--min-examples` 時列出缺欄位或沒有關係的卡；有些詞沒有適合連的對象，會一直留在清單，用 `--skip` 往後翻。

## 字庫外的連結

另一端在字庫裡時直接接，不管在哪一包。字庫還沒有那個詞時（例：enormous 連到 big），連結照樣保留，讓難字有比較簡單的字可以依靠：

- 字庫只多一筆 big 的拼法（未註冊的詞，`shared/placeholders.ts`），不是卡：挑選頁不列、不計數，`stats` 算在 `outsideWords`。
- 匯入後，卡庫有同拼法、只有一個意思的詞就自動接上；有好幾個意思時是「待確認」；沒有時在卡片上顯示「未新增」。
- 之後把 big 加進字庫時，連到它的關係自動接過去。
- 補卡片與新增詞的 Prompt 都要求優先連到比較簡單、意思單純的詞；沒有真的同義或反義就不硬寫。寫入前看 `outsideLinks`，太難或太冷僻的詞從回答裡刪掉。

## 直接批次修改

```bash
npm run -s pack -- dump gre --words "jargon, apex" > edits.json
npm run -s pack -- apply gre edits.json --write
```

檔案格式（`edits` 與 `questions` 可以只寫一種）：

```json
{
  "edits": [
    { "word": "jargon", "noteTranslations": { "zh-Hant": "常帶貶義。" }, "collocations": ["legal jargon"] }
  ],
  "questions": []
}
```

- 只寫要改的欄位，寫了就覆蓋；`null` 清掉。`definitionTranslations`、`noteTranslations` 依語言合併，`examples`、`collocations`、`tags` 整欄取代。
- 一個詞有好幾個意思時要加 `senseId`（`dump` 會帶上）。
- `questions` 帶原本的 `id` 是修改，不帶是新增。

## 匯出成獨立的檔案

```bash
npm run -s pack -- export gre > gre.json
```

格式和自訂的擴充包相同，可以從「匯入」加入。

## 邊界

- 已經加進 Vault 的卡不會跟著內容包更新：App 不覆蓋使用者的卡，只補沒有定義的卡的空欄位。
- AI 補充只補缺的欄位、加例句與關係；要改掉已有的文字用 `edits`。
