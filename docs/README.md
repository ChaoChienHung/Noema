# Docs（功能與文件導覽）

這裡按功能指出「先讀什麼」與「實作大致在哪裡」。術語、資料夾責任與各份根文件負責什麼，見根目錄 `README.md` 的 Terminology、Repository Map 與 Documentation ownership。本頁只管 `docs/` 內部的分類與功能導覽，不是逐檔清單。

## 依任務查找（Find by task）

- 修改專案文件前：讀 [rules/documentation-rules.md](rules/documentation-rules.md)，並閱讀受影響文件的上下文。
- 完成涉及行為、介面、資料、工作流程或文件的變更時：依 [workflows/documentation-sync-workflow.md](workflows/documentation-sync-workflow.md) 檢查需要同步的文件。
- 交付前：依 [rules/verification-rules.md](rules/verification-rules.md) 驗證。
- 修改功能或子系統前：依下方功能導覽閱讀對應契約。
- 批次充實內容包（GRE、IELTS、TOEFL、國高中單字的卡片與題目）：依 [workflows/pack-enrichment-workflow.md](workflows/pack-enrichment-workflow.md)。
- 尋找本 repo 的操作流程：查 `docs/workflows/`；尋找可攜的 skill：查 [skills/README.md](../skills/README.md)。

## 功能導覽（Feature navigation）

先依功能找到相關資料夾與起始文件，再沿文件中的引用讀精確契約。

| 功能／工作範圍 | 主要資料夾 | 從這裡開始讀 |
| --- | --- | --- |
| 使用手冊與操作規則（In-App Info 視窗與 Help AI 唯一來源） | `shared/helpBridge.ts`、`src/components/HelpModal.tsx` | [guide/user-guide.md](guide/user-guide.md) |
| 整體架構、API 與模組狀態 | `src/`、`server/`、`shared/` | [specs/architecture-spec.md](specs/architecture-spec.md) |
| 資料模型、知識圖譜、交換格式、匯入/匯出、內容包 | `shared/model.ts`、`shared/graph.ts`、`shared/exchange.ts`、`content/` | [specs/data-model-spec.md](specs/data-model-spec.md)；新增或整理詞義與關係前讀 [guide/sense-modeling-guide.md](guide/sense-modeling-guide.md) |
| 推薦單字（從關係圖算出） | `shared/graph.ts`、`src/components/WordDetail.tsx` | [tech/word-recommendation.md](tech/word-recommendation.md) |
| Vault 檔案配置與 Git 同步 | `server/vault.ts` | [specs/vault-spec.md](specs/vault-spec.md) |
| 文法點（說明、練習、複習） | `shared/grammar.ts`、`src/modules/GrammarView.tsx`、`content/languages/` | [specs/data-model-spec.md](specs/data-model-spec.md) 的「文法點」；複習見 [specs/sense-review-spec.md](specs/sense-review-spec.md) |
| 篇章（故事、章、集）與練習題 | `shared/roadmap.ts`、`shared/exercise.ts`、`src/modules/RoadmapView.tsx`、`content/stories/`、`content/languages/` | [specs/data-model-spec.md](specs/data-model-spec.md) 的「篇章（故事）」；畫面見 [specs/ui-design-spec.md](specs/ui-design-spec.md) |
| 複習進度樂觀更新、背景寫入與重試 | `src/reviewWrites.ts`、`src/App.tsx`、`server/app.ts` | [tech/optimistic-update.md](tech/optimistic-update.md) |
| 字卡、複習排程（FSRS）、複習紀錄與統計、封存與熟練度、語言設定 | `shared/fsrs.ts`、`shared/srs.ts`、`shared/cardState.ts`、`src/modules/ReviewView.tsx`、`src/modules/StatsView.tsx`、`src/testedStats.ts`、`src/modules/WordsView.tsx`、`src/cardStatus.ts`、`src/reviewQueue.ts`、`src/settings.ts` | [specs/fsrs-spec.md](specs/fsrs-spec.md)（公式、參數、熟練度、舊 SM-2 換算，和 Mentorion 共用）、[specs/data-model-spec.md](specs/data-model-spec.md) 的「字卡與複習排程」「使用者設定」與 [specs/vault-spec.md](specs/vault-spec.md) |
| AI 模式（Prompt Bridge、Cloud API、Local LLM）、新增題目（手動與 AI 出題）、補充用法與例句、作答後的題目解析與類似題 | `server/ai.ts`、`shared/questionBridge.ts`、`shared/testedWords.ts`、`shared/enrichBridge.ts`、`shared/questionCoach.ts`、`src/modules/QuestionsView.tsx`、`src/components/EnrichPanel.tsx`、`src/components/QuestionCoach.tsx`、`src/components/QuestionSetRunner.tsx` | [specs/ai-provider-spec.md](specs/ai-provider-spec.md) 的〈AI 出題〉〈補充用法與例句〉〈題目解析與類似題〉 |
| 新增語言、語言特有的處理 | `shared/languages.ts` | [specs/data-model-spec.md](specs/data-model-spec.md) 的共通規則 |
| 畫面與樣式、介面語言（中文／英文） | `src/modules/`、`src/components/`、`src/styles/`、`shared/i18n.ts`、`src/i18n.ts`、`shared/issueText.ts` | [specs/ui-design-spec.md](specs/ui-design-spec.md)（tokens、版面、介面語言、複習互動）；驗收見 [rules/verification-rules.md](rules/verification-rules.md) 的 UI 項目 |
| 手機離線使用與同步（下載、合併規則、重送） | `src/offline.ts`、`shared/offlineSync.ts`、`src/sw.js`、`src/components/OfflineSettings.tsx` | [specs/offline-sync-spec.md](specs/offline-sync-spec.md)（規則）、[tech/offline-sync.md](tech/offline-sync.md)（怎麼實作） |
| 手機 App 與裝置同步（第 1 階段的程式完成；其他是提案） | `src/appClient.ts`、`src/offline.ts`、`android/`、`shared/offlineSync.ts` | [specs/device-sync-spec.md](specs/device-sync-spec.md)（規則與待決定）、[tech/device-sync.md](tech/device-sync.md)（技術原理） |
| 程式裡用到的設計模式、新增 AI 功能或重構前 | `src/aiTracks.ts`、`server/aiRoutes.ts` | [tech/design-patterns.md](tech/design-patterns.md) |
| 和人練的情境卡、你演我猜、填字遊戲 | `shared/wordGames.ts`、`shared/crossword.ts`、`shared/scenes.ts`、`src/components/CharadesGame.tsx`、`src/components/ScenePractice.tsx`、`src/components/CrosswordGame.tsx` | [specs/word-games-spec.md](specs/word-games-spec.md) |
| 本機 API 安全（擋跨站寫入、DNS rebinding） | `server/localGuard.ts` | [tech/local-api-security.md](tech/local-api-security.md) |
| 建置、測試與交付 | `tests/`、`package.json` | [tech/tech-stack.md](tech/tech-stack.md)、[rules/verification-rules.md](rules/verification-rules.md) |
| 設計理由與決策紀錄 | — | [design/design-journal.md](design/design-journal.md) |
| 為什麼移除 Concept、改以詞義為核心（v1 → v2 轉換規則只留作紀錄，程式已移除） | `shared/model.ts`、`shared/graph.ts`、`server/vault.ts` | [design/sense-centric-model-design.md](design/sense-centric-model-design.md)（背景與決定）；現行規則以 [specs/data-model-spec.md](specs/data-model-spec.md) 為準 |
| 單字卡的語言規則（系統語言定義必填、原文定義與例句選填、新增卡片表單；提案，未實作） | `shared/graph.ts`、`src/settings.ts`、`src/components/AddWord.tsx` | [design/card-language-design.md](design/card-language-design.md) |
| 卡庫（卡片三個狀態（已鎖定、封存、複習中）、五個分頁、卡片連結與書籤、同時學多個語言、相近詞推薦、AI 新增單字、翻譯選語言、合併詞已實作；其餘提案未實作） | `src/modules/WordsView.tsx`、`src/components/WordDetail.tsx`、`src/components/AiAddCards.tsx`、`shared/cardBridge.ts`、`src/cardBatch.ts`、`src/reviewQueue.ts`、`src/settings.ts` | [design/card-library-design.md](design/card-library-design.md) |
| 卡片範本與自訂欄位（提案，未實作） | `shared/model.ts`、`server/vault.ts`、`src/components/SenseEditor.tsx` | [design/card-template-design.md](design/card-template-design.md) |
| 內建擴充包共用字庫、自訂擴充包維持獨立、重疊的字怎麼去重（已實作；其他四包的內容未做） | `content/library/`、`content/packs/`、`shared/packLibrary.ts`、`server/contentLibrary.ts`、`shared/packSelect.ts`、`tools/packEdit.ts` | [design/content-pack-library-design.md](design/content-pack-library-design.md) |
| 題目連到意思、文法點與文章（`links`；文章連結的畫面未實作） | `shared/model.ts`、`shared/questionLinks.ts`、`shared/exchange.ts`、`server/vault.ts` | [specs/question-link-spec.md](specs/question-link-spec.md) |
| 以意思為單位的複習：單字卡與題目一天只考一次 | `src/reviewQueue.ts`、`shared/senseReview.ts`、`shared/practiceFeedback.ts`、`src/modules/ReviewView.tsx` | [specs/sense-review-spec.md](specs/sense-review-spec.md) |
| 題目與卡片互連、卡庫的相關題目、練習模式裡的題目（造句、對話、情境；提案，未實作） | `src/modules/QuestionsView.tsx`、`src/modules/PracticeView.tsx`、`shared/model.ts` | [design/question-link-design.md](design/question-link-design.md) |
| 已註冊與未註冊的詞：新增別的詞時順帶出現的詞（翻譯、AI 帶出來的關係詞）不放卡庫、不另存詞檔，新增同拼法的詞時自動接上（已實作） | `shared/placeholders.ts`、`server/vault.ts`、`shared/model.ts`、`shared/vaultFiles.ts` | [design/placeholder-card-storage-design.md](design/placeholder-card-storage-design.md)；規則在 [specs/vault-spec.md](specs/vault-spec.md) |
| 壞檔隔離與「待修正」區、agent 檢查卡片的由來（資料繼續用 JSON 的理由） | `server/vault.ts`、`shared/vaultFiles.ts`、`src/modules/QuarantineView.tsx` | [design/vault-quarantine-design.md](design/vault-quarantine-design.md)；規則在 [specs/vault-spec.md](specs/vault-spec.md) |
| 讓 agent 檢查卡片內容、寫建議到 `review/` | `shared/model.ts`（`reviewReportSchema`）、`shared/applyFinding.ts` | [workflows/agent-card-review-workflow.md](workflows/agent-card-review-workflow.md)（寫入入口在改用 SQLite 後停用；現在依 [agents/card-content-quality.md](agents/card-content-quality.md)） |
| Agent 交接、任務追蹤與自動化規範 | repo root、`docs/agents/` | 根文件分工見 `README.md`；`docs/agents/`（[guardrails.md](agents/guardrails.md)、[provenance.md](agents/provenance.md)、[evals.md](agents/evals.md)、[workflows.md](agents/workflows.md)） |
| Agent 字卡內容品質與批次整理 | `tools/cli.ts`、`shared/model.ts`、`content/library/` | [agents/card-content-quality.md](agents/card-content-quality.md) |

## 文件分類與放置規則（Classification & placement rules）

`docs/` 依「這份文件回答什麼問題」與「讀者是否必須遵守」分類。新增、移動或拆分文件前，先用下表定位。

| 資料夾 | 回答的問題 | 約束力 |
| --- | --- | --- |
| `docs/specs/` | 系統精確怎麼運作：架構、schema、資料流與行為 | 描述，以它為準 |
| `docs/rules/` | 什麼不能退化、交付前要檢查什麼 | 必須遵守 |
| `docs/workflows/` | 本 repo 的一件事從頭到尾依序怎麼做 | 照步驟執行 |
| `docs/guide/` | 做判斷需要的知識：原則、影響範圍、排查要點 | 照原則判斷 |
| `docs/templates/` | 本專案起稿時套用的填寫範本 | 選用，結果仍須符合契約 |
| `docs/design/` | 為什麼這樣設計：理念、取捨、決策與演進 | 解釋，不直接約束 |
| `docs/tech/` | 用了什麼技術、目前怎麼實作 | 描述現況 |
| `docs/agents/` | 跨專案可攜的 Agent 護欄、驗收、工作流與踩坑紀錄 | 依各檔用途 |
| `docs/local/` | 只留在這台電腦的私人筆記與草稿 | 不約束；不進 Git，正式文件不連到這裡 |

放置判斷：

- **流程 vs 知識 vs 條件**：
  - 從開始到驗收的固定順序（例：新增一門語言）→ `workflows/`。
  - 判斷原則或影響範圍，步驟只是其中一部分 → `guide/`。
  - 結果必須符合的條件（schema、格式）→ `specs/` 或 `rules/`。workflow 和 guide 連到 spec，不抄寫 schema。

- **spec vs rules**：定義只寫在 `specs/`；`rules/` 每條寫「什麼不能退化」，需要細節時連到 spec 的章節。
- **workflow vs skill**：能帶到其他 repo 用、可單獨觸發 → `skills/`；只在本 repo 有意義 → `docs/workflows/`。同一個流程只有一個家。
- **要求 vs 由來**：要求本身留在 `rules/` 或 `guide/`；由來與思考演進放 `design/`，以連結互指。
- **`docs/agents/` 例外**：內容跨專案通用、要能整包帶到其他 repo，所以保留為獨立目錄；與 `AGENTS.md`、`rules/` 重複的內容以連結代替。

## 維護方式（Maintenance）

- 只更新實際受影響的文件；不維護完整逐檔索引，也不為了補齊目錄建立空文件。
- 文件責任或功能歸屬改變時，更新本頁導覽；資料夾責任改變時，同步更新根目錄 `README.md` 的 Repository Map。
- `docs/` 內文件使用 kebab-case，檔名後綴標明類別（`README.md` 除外）：`specs/` 用 `-spec.md`、`rules/` 用 `-rules.md`、`workflows/` 用 `-workflow.md`、`guide/` 用 `-guide.md`、`templates/` 用 `-templates.md`、`design/` 用 `-design.md`（跨主題的日誌與原則以 `design-` 開頭）。`tech/` 不設後綴；`agents/` 的檔名固定。
