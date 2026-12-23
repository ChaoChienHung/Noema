# 推薦單字（Word Recommendation）

詞的詳情頁在同義、翻譯、反義每一列後面用虛線標籤列出「推薦」。它從已經有的關係往外多走一步算出來，不用 AI、不連網、不另外存；點了才寫入一條真正的關係。

規則以 [data-model-spec.md](../specs/data-model-spec.md) 的「推薦單字」為準，畫面見 [ui-design-spec.md](../specs/ui-design-spec.md)，由來見 [sense-centric-model-design.md](../design/sense-centric-model-design.md)〈推薦相關詞〉。本頁說明目前怎麼算。

## 怎麼找候選

`ContentGraph.recommend(senseId, kind, lang?)`（`shared/graph.ts`）從一個詞義出發，走兩條邊：

| 推薦哪一列 | 走的路 |
| --- | --- |
| 同義 | 同義 → 同義 |
| 反義 | 反義 → 同義；同義 → 反義 |
| 翻譯 | 同義 → 翻譯；翻譯 → 同義（畫面只取系統語言） |
| 容易混淆、同詞族 | 不推薦 |

自己與這一列已經連上的詞義會先排除。

## 怎麼排序

1. **分數是經過幾個不同的中間詞**。同一個中間詞走兩條路只算一次。
2. **門檻**：走得到的中間詞有兩個以上時，候選至少要有兩個中間詞支持；只有一個中間詞時，一個就列。
3. 分數高的在前，同分照寫法排，每列最多 5 個（`RECOMMEND_LIMIT`）。

例：big 的同義詞有 large 和 huge，兩者都連到 enormous，只有 large 連到 ample。enormous 有 2 分，會推薦；ample 只有 1 分，不列。

## 限制

- 只看關係，不看定義或拼法：沒有任何關係的詞不會有推薦，也不會被推薦。
- 未註冊的詞（「未新增」）也在圖裡，可以是中間詞或候選；「待確認」的詞不知道是哪個意思，兩者都不是。
- 每次顯示時即時計算，關係一改，推薦就跟著變。
- 用 embedding 找意思相近的詞還沒做，在 `TODO.md`。

## 容易弄混的另一件事

新增單字時列出的「卡庫裡相近的詞」是另一套：`shared/similarForms.ts` 的 `searchForms` 比對**寫法**，用來避免重複新增，不看關係。

驗證：`npx vitest run tests/graph.test.ts`。
