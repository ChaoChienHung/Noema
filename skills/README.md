# Skills

這個資料夾放「給人或 AI 助手使用的操作手冊（Skill）」，每一份描述一個可重複的工作流。**只收可攜的 skill**：能帶到其他 repo 使用、可單獨觸發執行；只在 Noema 有意義的流程放 `docs/workflows/`（分界見 [docs/README.md](../docs/README.md) 的放置規則）。

## 目錄結構標準

每個 Skill 為獨立資料夾，遵守 Agent Skills 標準約定：

- 主入口：固定命名為大寫 `SKILL.md`，開頭是 YAML frontmatter：
    - `name`：與資料夾名稱相同的 kebab-case 名稱。
    - `description`：一段英文，先說做什麼，再以 `Use when ...` 說明觸發時機。
- 正文：frontmatter 後接一個 `# Title`，再接一段說明目標的開場；其餘章節依工作流需要組織。
- 附帶資源（可選）：`scripts/`、`references/`、`assets/`、`examples/`。

## Skills

目前沒有。
