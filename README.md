# Noema

以「詞義（Sense）」為核心的多語言學習工具，給 `git pull` 下來的人在自己電腦上使用。目前支援中文、英文、印尼文、韓文，之後會加入西班牙文、法文等語言。架構是 TypeScript 全端：React 前端加上一個小的 Node 本機伺服器，學習內容與進度存成 Vault 資料夾裡的 JSON 檔，可以放進另一個 private Git repo 同步。靜態學習模組不需要 AI，動態模組透過 Prompt Bridge、雲端 API 或本地 LLM 三種模式執行。

## Quick start

1. 安裝 Node.js 22.12+。
2. 執行 `npm install && npm run dev`。
3. 開啟 <http://localhost:5173>，到「擴充」加入想學的單字。

資料預設存在 repo 內的 `./vault/`（已在 `.gitignore`，不會被提交）。

### 用獨立的 private repo 當 Vault

1. 在 GitHub 建立 private repo（例如 `Noema-Vault`），clone 到 Noema 旁邊：`git clone <url> ../Noema-Vault`。真實的交接紀錄放 Vault 的 `HANDOFF.md`，可從這個 repo 的範本複製一份開始。
2. 複製 `.env.example` 成 `.env.local`，設定 `NOEMA_VAULT=../Noema-Vault`。伺服器預設把 Vault 快取在記憶體並監看檔案變動（git pull、手動編輯後重新整理就看得到）；`NOEMA_CACHE=0` 可關閉。
3. 重新啟動 `npm run dev`。之後在 `../Noema-Vault` 裡自己 `git add`、`commit`、`push` 即可同步。

## Terminology

共同術語（精確 schema 見 [docs/specs/data-model-spec.md](docs/specs/data-model-spec.md)）：

- **Lexeme（詞）**：某個語言裡的一個詞或詞組，含詞形、發音與標籤。
- **Sense（詞義）**：詞的一個義項，附定義、語感說明與例句。一個詞可以有多個詞義（一詞多義）。
- **Sense Relation（詞義關係）**：詞義之間雙向、不遞移的關係：`synonym`（同語言是同義，跨語言就是翻譯）、`antonym`（反義）、`contrast`（容易混淆）、`family`（同詞族）；後三種只能同語言。
- **Knowledge Graph / Local Graph（知識圖譜 / 局部圖）**：詞義與詞義關係構成的圖。畫面只顯示以某個詞義為中心、往外一層的局部圖；「推薦單字」從這一層再往外走一步。
- **Card（字卡）**：每個詞義就是一張卡，進度依詞義記錄；不另外存。字母也是一種卡。卡有三個狀態：已鎖定（缺系統語言的定義）、封存（還沒加入複習，或手動封存）、複習中；另有熟練度 0–6，6 是已熟練（只是標記，照樣複習）。
- **Grammar Point（文法點）**：一個語言的一個文法，有說明和練習題，放在「篇章」分頁（2026-12-31 前叫「學習路線」；程式裡仍叫 `roadmap`）。第一版先不開放，分頁藏起來（`src/features.ts`）。開始練習後和單字一樣有熟練度、會進複習。
- **Story / Chapter / Episode（故事 / 章 / 集）**：「篇章」的故事，正在重寫，目前鎖住。故事語言無關，換語言就成立；每一集是一段劇本，並帶著各語言這一集要學的文法與練習。
- **Symbol（字母與音標）**：每個語言獨有、不進圖譜的發音單位，例如韓文字母、注音符號、英文 KK 音標，是故事第一章的內容，也能單獨加入複習。
- **System Language（系統語言）**：定義、翻譯與介面用的語言（介面目前有中文與英文，其他系統語言用英文介面）。可以同時學好幾個語言，用語言篩選切換；卡片語言和系統語言相同時那張卡是單語，不顯示翻譯。
- **Question（題目）**：選擇題、填空題、句子改寫，或掛在 Passage 下的閱讀測驗題。
- **Passage（文章）**：閱讀測驗的文章。
- **Review State（複習狀態）**：個人的複習進度（FSRS 排程，見 [docs/specs/fsrs-spec.md](docs/specs/fsrs-spec.md)），和內容分開儲存、分開匯出；封存的項目不進複習。
- **Vault**：存放內容與進度的資料夾，一個詞一個 JSON 檔（詞義與關係跟著詞）；預設 `./vault/`，可指到獨立的 Git repo。
- **Exchange Format（交換格式）**：匯入/匯出用的 JSON 格式，帶 `version` 欄位；也是 Prompt Bridge 貼回的格式。
- **Content Pack（內容包）**：可以加入卡庫的一組內容。內建擴充包共用一份字庫（`content/library/`），每包是一張名單（`content/packs/`）；自訂的是獨立的交換格式檔案，從「匯入」加入。
- **Static Module / Dynamic Module**：靜態模組由資料驅動、不需要 AI；動態模組需要 AI。
- **LearningTaskRequest**：動態模組送給 AI Provider 層的統一請求格式。
- **Mode A / B / C**：Prompt Bridge（複製到 Web App）、Cloud API（OpenAI 相容端點）、Local LLM（Ollama、LM Studio）。

## Repository Map

資料夾層級的地圖；只描述責任，不列每個檔案。

```text
noema/
├── src/                       # React 前端
│   ├── api.ts                 # 前端唯一的資料入口（呼叫本機 API）
│   ├── modules/               # 各學習模組的畫面（篇章、複習、字卡、卡庫、內容包、匯入/匯出…）
│   ├── components/            # 共用元件
│   └── styles/                # design tokens 與樣式
├── android/                   # 手機 App 的外殼（Capacitor）；畫面由 `npm run build:app` 產生
├── server/                    # 本機 API 伺服器（Hono）與 Vault 檔案存取
├── shared/                    # 前後端共用：schema、交換格式、SRS、語言註冊表
├── content/                   # 內容包：library/ 是字庫，packs/ 是內建包名單，stories/ 是故事，languages/<lang>/ 是各語言的課程
├── tools/                     # Noema CLI 與資料遷移工具
├── tests/                     # 自動化測試（`npm test`）
├── vault/                     # 預設 Vault（個人資料，不提交；首次執行時建立）
│
├── docs/                      # specs/、rules/、workflows/、guide/、templates/、design/、tech/、agents/
│   ├── agents/                # 可攜的 Agent 套組：護欄、踩坑紀錄、Eval、工作流
│   └── README.md              # docs/ 分類、放置規則與功能導覽
├── skills/                    # 可攜的 Agent skill（本 repo 專屬流程放 docs/workflows/）
│
├── AGENTS.md                  # 根目錄 Agent 指示與全 repo 不可退化條件
├── HANDOFF.md                 # 交接用的空白範本
├── TODO.md                    # 未完成與長期任務
├── REVIEW.md                  # 已完成、等待人工審查的工作
└── README.md                  # 專案入口與日常流程
```

## Everyday workflow

1. 修改 `src/`、`server/`、`shared/` 或 `content/`。
2. 執行 `npm test`。
3. 執行 `npm run lint`。
4. 用 `npm run dev` 在瀏覽器檢查受影響的頁面或互動。

### Common commands

```bash
npm run dev       # 本機開發：API 伺服器（:5174）+ Vite（:5173）
npm run dev:lan   # 同上，但 Vite 對區網開放，手機用印出的 Network 網址開啟
npm test          # 完整測試
npm run lint      # oxlint + 型別檢查
npm run build     # 產生 dist/
npm run build:app # 建置手機 App 的畫面並放進 android/（做成安裝檔另外需要 JDK 21 與 Android SDK）
npm start         # 用本機伺服器提供 dist/ 與 API（:5174）
```

用手機連（同一個網路，例如手機開熱點、電腦連上）：跑 `npm run dev:lan`，手機瀏覽器開 Vite 印出的 `Network: http://<電腦區網 IP>:5173/`。API 伺服器仍只聽 `127.0.0.1`，手機的 `/api` 由 Vite 轉發，不需要 CORS。沒有登入機制，同一網路上的人都能讀寫 Vault，只在自己的熱點或信任的網路使用；在外面用手機連，改用下面的 Tailscale。

### 用手機連回電腦（Tailscale）

電腦開著時手機才連得到；在手機上打開〈離線使用〉後，電腦關著也能複習和新增單字，下次連上自動同步（[規則](docs/specs/offline-sync-spec.md)）。Tailscale 把你自己的裝置連成私人網路，並提供 HTTPS 網址；外人連不到。

第一次設定：

1. 電腦和手機都安裝 [Tailscale](https://tailscale.com/download)，登入同一個帳號。在 [管理頁的 DNS](https://login.tailscale.com/admin/dns) 啟用 MagicDNS 與 HTTPS Certificates。啟用 HTTPS 後，機器名稱與 tailnet 名稱會出現在公開的憑證紀錄裡（只有名稱，別人仍連不進來），不想公開真名就先改機器名稱。
2. 在電腦查出自己的主機名稱（`<機器>.<tailnet>.ts.net`）：`tailscale status --json` 裡 `Self` 的 `DNSName`，或在 Tailscale App 裡看。
3. 在 `.env.local` 加一行，只放行這一台：`NOEMA_ALLOWED_HOSTS=<機器>.<tailnet>.ts.net`。
4. 建置並啟動：`npm run build && npm start`。Noema 已經在跑的話，先按 Ctrl+C 停掉再啟動，新的 `.env.local` 才會生效。
5. 讓 Tailscale 轉到本機的 5174：`tailscale serve --bg 5174`，它會印出手機要開的網址。設定會保留，重開機後不用再下一次；停用是 `tailscale serve reset`。
6. 手機打開 `https://<機器>.<tailnet>.ts.net`。iPhone 用 Safari 的「分享 → 加入主畫面」，Android 用 Chrome 選單的「加到主畫面」，之後從圖示開就是全螢幕。
7. 從主畫面的圖示打開 Noema，到「設定 → 離線使用」按「在這台裝置打開」。iPhone 一定要從主畫面打開再設定：Safari 分頁和主畫面的資料是分開的。

設定好之後，平常這樣用：

1. 電腦：Tailscale 保持連線，跑 `npm start`（或 `npm run dev`），不要讓電腦睡眠。
2. 手機：Tailscale 保持連線，從主畫面的圖示打開 Noema。
3. 出門不帶電腦或電腦關著：打開過「離線使用」的手機照常複習，下次連上會自動同步。

連不上時，依序檢查：

1. `tailscale status`：電腦和手機都要在清單裡，而且不是 `offline`。
2. `tailscale serve status`：要看到網址轉到 `http://127.0.0.1:5174`；沒有就重做第 5 步。
3. 電腦上開 `http://localhost:5174`：打不開表示 Noema 沒在跑。
4. 連 tailscale.com 都打不開：可能是目前的網路擋掉了，換一個網路試試（例如手機關掉 Wi-Fi 改用行動網路）。

注意：

- 給手機用的是建置好的版本（:5174），不是 Vite 開發伺服器：檔案少、有壓縮，改程式時也不會一直重新整理。`npm run dev` 時 5174 也會提供上次 build 的畫面，所以平常開發不用另外切換，改完要給手機用時再跑一次 `npm run build`。
- 只用 `tailscale serve`，不要用 `tailscale funnel`：funnel 會公開到網際網路，而 Noema 沒有登入。你的 tailnet 裡其他裝置（包含你邀請的人）也能讀寫 Vault。
- 手機出現「Host not allowed」：`NOEMA_ALLOWED_HOSTS` 和網址的主機名稱不同，或改了 `.env.local` 之後沒有重新啟動。

### Noema CLI

在專案根目錄執行。CLI 讀取已初始化的 Vault，依序採用 `--vault PATH`、`NOEMA_VAULT`（含 `.env.local`、`.env`）、`./vault`。結果為 JSON，錯誤寫入 stderr 並以非零狀態結束。寫入前先停止其他寫入操作，CLI 與伺服器不共用寫入佇列。

```bash
npm run -s noema -- help
npm run -s noema -- stats
npm run -s noema -- validate
npm run -s noema -- search calm --lang en
npm run -s noema -- add calm --lang en --definition peaceful --example "Stay calm."
npm run -s noema -- import notes.json --dry-run
npm run -s noema -- import notes.json --write
npm run -s noema -- enrich --missing translation --lang en --system zh-Hant --limit 10
npm run -s noema -- enrich --sense "$SENSE_ID" --system zh-Hant
npm run -s noema -- enrich --sense "$SENSE_ID" --system zh-Hant --definition 平靜的 --write
npm run -s noema -- audit --vault ../Noema-Vault
npm run -s noema -- normalize --vault ../Noema-Vault --dry-run
npm run -s noema -- normalize --vault ../Noema-Vault --write
npm run -s noema -- edit "$SENSE_ID" --definition "A formal definition ending with a period." --definition-translation 'zh-Hant=以繁中完整說明該義項。' --example "A sentence that demonstrates this sense." --write
npm run -s noema -- relations --vault ../Noema-Vault --wordnet /path/to/wordnet/dict --write
```

- `add`、`import`、補定義預設只預覽，加 `--write` 才儲存。`add` 的定義用學習語言，省略會建立待補卡。已有同名詞時可用交換檔新增詞義。
- `import` 接受 Noema 交換格式 JSON。預覽檢查 `report.conflicts` 和 `adoptedForms`（會改接關係的佔位詞）。同 ID 有衝突會拒絕整批寫入。
- `enrich` 預設系統語言為繁中。從查詢結果取詞義 ID 作為 `SENSE_ID`，只給 ID 可取得填寫提示詞，提供定義可補缺，不會覆蓋已有定義。CLI 不會呼叫外部 AI。
- `audit` 檢查缺 definition、缺句點、缺例句與疑似多義；`normalize` 預覽或寫入句點及內建字庫能可靠補上的欄位。`edit` 可直接修改單一 Sense card 的 definition、翻譯、例句、note、詞性、register、發音與搭配詞；`merge` 會在保留參照的情況下合併兩張同詞卡片。
- `normalize --wordnet PATH` 可依 Princeton WordNet 3.1 的 gloss 補正式英文 definition；`relations --wordnet PATH` 可補內建字庫關係與單義英文詞的同義／反義關係。多義詞不會被自動改寫、拆卡或猜測連接。

### 內容包工具

`npm run -s pack -- help`：批次替內建擴充包補卡片、出題、新增詞或整理名單，也能把一包匯出成獨立的檔案（產生 Prompt、解析回答、預覽後寫入）。流程見 [docs/workflows/pack-enrichment-workflow.md](docs/workflows/pack-enrichment-workflow.md)。

## AI 模式

| 模式 | 說明 | 適用 |
| :--- | :--- | :--- |
| A — Prompt Bridge | 一鍵複製 Prompt，貼到 Gemini、ChatGPT、Claude 等 Web App 使用，結果再貼回匯入 | AI 出題、對話練習、故事產生 |
| B — Cloud API | OpenAI 相容端點（Gemini API、OpenRouter、Groq 等），在 `.env.local` 設定 `NOEMA_AI_BASE_URL`、`NOEMA_AI_MODEL`、`NOEMA_AI_API_KEY` | AI 出題、造句批改等短文字任務 |
| C — Local LLM | Ollama / LM Studio 等本地 OpenAI 相容端點 | 離線備援 |

目前只有「AI 出題」（「擴充」頁 →「新增題目」）用到 Mode A 與 Mode B；沒設定 LLM API 時，API 選項會鎖住，改用 Prompt Bridge。完整契約見 [docs/specs/ai-provider-spec.md](docs/specs/ai-provider-spec.md)。

## Future Direction

如果之後要發展成上市產品，有以下方向：

- **鎖定垂直市場**：例如在台灣的印尼看護與移工學中文，或台灣人學印尼文。這個市場需求明確，現有產品又做得不好。
- **拿掉 Prompt Bridge 與 BYOK**：一般學習者不會自己申請 API Key，也不會一直複製貼上。改由後端統一呼叫 Flash-Lite 等級的便宜模型，成本自行吸收或放進訂閱費。短文批改每次只要幾百個 token，一個重度使用者一天大約只要幾美分。
- **對話與故事做成 App 內功能**：Prompt Bridge 的切換流程會傷留存，上市版本要讓這些最吸引人的模組在 App 內完成，練習資料才能回饋到 SRS。
- **雲端儲存取代 Vault**：一般使用者不會用 Git，需要帳號與雲端同步。
- **內容品質審核**：各語言的閱讀文章、同義/反義詞關係、題目，即使由 AI 預先產生，也需要母語者審過。這會是主要成本。
- **官方內容包**：提供經過審核的詞彙與題庫內容包，使用者自建內容則作為補充。

## License

Noema 的專案程式碼採用 [PolyForm Noncommercial License 1.0.0](LICENSE)，允許授權條款所列的非商業用途；商業用途請另洽權利人。這是 source-available（原始碼公開）授權，不符合開源授權定義。第三方套件及其他第三方素材仍適用各自的授權；內容包與其他非程式碼內容的授權範圍待確認。

## Documentation ownership

這是唯一完整的檔案責任表；其他檔案用一行連結過來，不複製。`docs/` 內部分類見 [docs/README.md](docs/README.md)。

- **專案與文件入口**
  - `README.md`：共同入口（快速開始、術語、Repository Map、日常流程、Future Direction、本表）。
  - `docs/README.md`：`docs/` 分類、放置規則與功能導覽。
  - `skills/README.md`：可攜 skill 索引；各 `SKILL.md` 自己負責流程。

- **Agent 指引與細部文件**
  - `AGENTS.md`：Agent 必讀、全 repo 不可退化條件與入口。
  - 子系統契約：`docs/rules/*-rules.md` 與巢狀 `AGENTS.md`。
  - `docs/agents/`：可攜的 Agent 套組（護欄、踩坑紀錄、Eval、工作流）。
  - `docs/specs/`、`docs/rules/`、`docs/workflows/`、`docs/guide/`、`docs/templates/`、`docs/design/`、`docs/tech/`：精確規格、必須遵守的規則、逐步流程、判斷指南、填寫範本、設計理由與實作現況。

- **工作追蹤**
  - `HANDOFF.md`：交接用的空白範本；有掛載 Vault 時，真實進度在 Vault。
  - `TODO.md`：未完成與長期任務。
  - `REVIEW.md`：已完成、等待人工審查的工作。
