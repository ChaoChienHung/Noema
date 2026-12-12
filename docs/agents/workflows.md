# Agent 工作流與排程規範（Agent Workflows）

以平台無關的 `Scope → Build → Eval → Schedule` 四階段設計、驗證並迭代 Noema 的批次與自動化工作流。

## Scope → Build → Eval → Schedule

1. **Scope（收斂 v0 邊界）**：明定允許讀寫的位置（例：`content/` 的內容包），不直接寫入使用者的 Vault。
2. **Build（沿用資料層）**：產生的內容一律輸出成交換格式，由使用者匯入（或經 `/api/import`）；不直接寫 Vault 檔案。
3. **Eval（先通過守門檢查）**：通過 [evals.md](evals.md) 的指標。
4. **Schedule（穩定後才排程）**：人工與 Eval 穩定通過後，再考慮定期執行。

## 適用場景與迭代方向（Candidate Workflows & Next Directions）

- **批次產生內容包**：由 Agent 依主題產生 Concept、Lexeme、Concept Split 與題目，輸出到 `content/`。
- **內容包巡檢**：定期檢查 `content/` 內各內容包能否通過最新版本的匯入驗證器。
