# Handoff

## Snapshot

- Updated: 2026-12-12. Branch: `main`。
- Stopping point: 學習路線改成多語言故事（Story → Chapter → Episode，`stories/<storyId>.json`），第一個故事「Mia 的交換學期」英文版完整；版面改成左側欄、學習路線當首頁、小說式閱讀與每集的練習；複習分練習題／單字卡；已熟練（365 天後詢問、字卡頁手動勾選）；新的字卡頁可新增單字。交換格式加了 `stories`、`episodeId`、`transform`、`instruction`、`mastered`（作者同意，版本維持 1）。`npm test`（65）、`npm run lint`、`npm run build` 通過，瀏覽器用暫時 Vault 操作過。之後把 Unit 改名為 Episode（集），`units`→`episodes`、`unitId`→`episodeId`。等待作者審查，見 `REVIEW.md`。再之後做了單字卡待補的 MVP：Concept 的 `gloss` 改選填、Sense 加 `definition`；單字卡缺學習語言的詞、或缺**用系統語言寫的定義**時鎖住（`definitionIn`：同語言看 `definition`，否則看 Sense 新加的選填 `definitionTranslations`；作者同意，版本維持 1）；翻譯只在雙語模式出現、選填、缺了只標待填可「補翻譯」。字卡頁與概念頁可以補上；新增單字可接到現有概念、加多條關係。`npm test`（68）、lint、build 通過。這批改動還沒 commit。本機 `.env.local` 指向 `../Noema-Vault`。
- Working tree: 用 `git status --short` 確認是否已 commit。

## In-progress work

None。作者提過、還沒做：光譜型詞的排列；AI 建議關係；對話裡的單字一鍵加成字卡；字卡頁編輯與刪除；中韓印的台詞與文法課程；第二個故事。
