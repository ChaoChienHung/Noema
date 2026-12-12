# Agent 護欄規範（Agent Guardrails）

本文件補充根目錄 [AGENTS.md](../../AGENTS.md)，說明跨工具通用（Claude Code、Codex、Cursor 等）的軟硬護欄分層。

## 軟規則 vs. 硬護欄（Soft Rules vs. Hard Guardrails）

能可靠判定的要求寫成確定性檢查；只有需要判斷的偏好才留在文字規範。

| 層級 | 適用內容 | 在 Noema 的落點 |
| --- | --- | --- |
| **軟規則（文字規範）** | 模組邊界的取捨、UI 細節、文件寫法 | `AGENTS.md`、`docs/rules/` |
| **硬護欄（確定性檢查）** | zod schema 驗證、參照完整性檢查、Vault round-trip 與不寫入測試、內容包可匯入檢查、型別檢查 | `npm test`、`npm run lint` |

## 不可退化邊界（Non-Negotiable Boundaries）

本節不另寫一份清單，以免與根文件分歧：

- 全 repo 不可退化條件與工程紀律：見 [AGENTS.md](../../AGENTS.md) 的 `Repo-wide non-regression invariants` 與 `Engineering discipline & tracking`。
- 交付前檢查：見 [docs/rules/verification-rules.md](../rules/verification-rules.md)。
- 子系統契約：見 [docs/README.md](../README.md) 的功能導覽。
