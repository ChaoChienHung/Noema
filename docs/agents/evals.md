# Agent 驗收與評測標準（Agent Evals）

把內容產生或批次匯入交給 Agent 或自動化流程之前，先定義可驗證的驗收標準與回歸門檻。

## 全站基礎守門（Baseline Engineering Gates）

- **完整守門**：`npm test`、`npm run lint`、`npm run build`。
- 逐項的小範圍檢查命令以 [AGENTS.md](../../AGENTS.md) 的 `Commands` 為準，這裡不另列一份。

## 內容與資料工作流 Eval 指標（Workflow Eval Criteria）

1. **交換格式合規**：AI 或 Agent 產生的內容包能通過匯入驗證器，無錯誤（放進 `content/` 的會由 `tests/content.test.ts` 自動檢查）。
2. **參照完整性**：每個 Sense、SenseRelation、Passage、Question 參照的詞與詞義都存在；反義與容易混淆只連同語言。
3. **Round-trip 一致**：匯入後再匯出，內容與原檔相同（ID 與順序除外）。
4. **不洩漏進度與金鑰**：內容包不含 Review State 或 API Key。
