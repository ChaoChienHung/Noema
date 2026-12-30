# Agent 字卡內容品質規則

這份規則適用於 Agent 審視或批次整理 Noema 的 Sense card。欄位定義以 [`data-model-spec.md`](../specs/data-model-spec.md) 為準；詞義判斷原則以 [`sense-modeling-guide.md`](../guide/sense-modeling-guide.md) 為準。

## 必須符合的條件

意思不重疊、定義、例句與關係的判斷標準見 [sense-modeling-guide.md](../guide/sense-modeling-guide.md)〈一張合格的卡〉；以下是 Agent 批次整理時另外要守的。

- 一張 Sense card 只表達一個可獨立定義的意思。若兩個意思在例句中不能互換，必須拆成兩張 Sense card；不要只用逗號、分號或斜線把多個義項塞在同一個 definition。拆卡前要保留原卡的複習進度、關係、題目與例句參照，並通過完整性檢查。
- `definition` 與每個 `definitionTranslations` 都使用完整、正式、可獨立理解的句子，結尾必須有句點（英文用 `.`, 中文可用 `。`）。不能只寫單一翻譯詞、同義詞清單或過度簡略的片語。
- definition 使用詞條本身的語言；其他語言只放在 `definitionTranslations`。翻譯不是 definition 的替代品。
- 每張可進複習的卡盡可能補上 `partOfSpeech`、`register`、`pronunciation`、`collocations`、`examples`、`note`、詞源與翻譯。只能從可信的內建字庫、現有內容或人工確認補入；不確定時保留空欄並列入審計，不得臆造。
- 每個 sense 至少要有一個能展示該義項的例句；一詞多義時，各 sense 的例句必須能區分該義項。

## 審視流程

1. 先確認 `NOEMA_VAULT` 指向正確 Vault，停止其他寫入者，並先做備份。
2. 執行 `npm run -s noema -- audit --vault PATH`，讀取 `missingDefinition`、`noPeriod`、`noExamples` 與 `multiMeaningCandidates`。
3. 先使用 `normalize --dry-run`（預設 dry-run）從 `content/library/` 補空欄位與句點；確認輸出後才加 `--write`。
4. 英文卡片可指定 Princeton WordNet 3.1 資料夾：`normalize --wordnet PATH --write`。它只在有詞典依據時改寫，且卡庫與 WordNet 都只有一個意思時才改；多義詞不自動改寫，也不自動拆卡。
5. 使用 `relations --wordnet PATH --write` 補入內建字庫關係與 WordNet 同義／反義關係（卡庫與 WordNet 都只有一個意思的詞才連）；多義詞不自動亂連。內建字庫的意思只在 ID 相同、定義相同或兩邊都只有一個意思時才對應，不照順序猜。
6. 改關係或例句前，先列出這個詞的**所有**意思與各自的關係，逐條判斷屬於哪一個；屬於別的意思就移過去，不要直接刪。
7. 需要人工決定的卡片用 `edit SENSE_ID --definition ... --write` 逐張修改；不要用腳本猜 definition。
8. 新卡用 `add FORM --lang CODE ... --write`；修改完成後重新執行 `validate` 與 `audit`。
9. 任何拆卡或合併都必須確認關係、題目、文章與 review state 的參照仍然有效。

## CLI 範例

```bash
npm run -s noema -- audit --vault ../Noema-Vault
npm run -s noema -- normalize --vault ../Noema-Vault
npm run -s noema -- normalize --vault ../Noema-Vault --write
npm run -s noema -- normalize --vault ../Noema-Vault --wordnet /path/to/wordnet/dict --write
npm run -s noema -- relations --vault ../Noema-Vault --wordnet /path/to/wordnet/dict --write
npm run -s noema -- edit "$SENSE_ID" --definition "A formal definition ending with a period." --definition-translation 'zh-Hant=以繁中完整說明該義項。' --example "A sentence that demonstrates this sense." --write
npm run -s noema -- edit "$SENSE_ID" --part-of-speech noun --register formal --write
```

`audit` 會把疑似多義列為候選；`normalize` 只在有內建字庫或 WordNet 可信依據時處理標點與英文 definition，`merge` 會在搬移關係、例句、題目與進度後合併兩張卡。`edit` 支援 `--definition-translation LANG=TEXT` 與追加 `--example`。語意拆分與新 definition 仍需要人工或明確的字典來源確認。
