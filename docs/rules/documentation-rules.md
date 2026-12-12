# 文件撰寫與維護規則

適用於新增或修改專案文件。新增或移動文件前，先依 [docs/README.md](../README.md) 的「文件分類與放置規則」定位。

- 先閱讀受影響文件的上下文，避免矛盾或重複；以文件的主要維護位置為準，其他入口使用簡短說明與連結。
- 分類、步驟、條件與並列資訊盡量使用有層次的條列，方便掃讀與逐項驗證；設計理由與需要連續推理的內容可保留段落。
- Markdown 從巢狀項目切回父層項目時，兩者之間保留空行，避免不同 renderer 誤判層級。
- `docs/` 內文件使用 kebab-case，並依所屬資料夾加後綴；完整命名規則見 [docs/README.md](../README.md) 的「維護方式」。
- 調整檔名或移動文件時，檢查並更新受影響的引用；依 [文件同步流程](../workflows/documentation-sync-workflow.md) 檢查其他需要同步的文件。
- 根目錄 `AGENTS.md` 不超過 12 KiB、`HANDOFF.md` 不超過 6 KiB；細則分流到 `docs/rules/` 或巢狀 `AGENTS.md`。
