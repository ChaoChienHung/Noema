# REVIEW

## Awaiting review

- [ ] Repo 文件骨架
  - **Delivered:** 根文件（`AGENTS.md`、`README.md`、`TODO.md`、`HANDOFF.md`、`REVIEW.md`）、`docs/`（README、specs、rules、workflows、design、tech、agents）、`skills/README.md`。架構參考 Ludwigia。
  - **Evidence:** `AGENTS.md` < 12 KiB、`HANDOFF.md` < 6 KiB；文件間的相對連結都指向存在的檔案。
  - **Review focus:** `AGENTS.md` 的不可退化條件是否符合你的想法。

- [ ] 本機伺服器 + Vault + 匯入/匯出 + 字卡 SRS（第一版可執行的 App）
  - **Delivered:**
    - 架構：TypeScript 全端（React + Hono + zod），資料存在 Vault 資料夾的 JSON 檔，一個概念一個檔案；`NOEMA_VAULT` 可指向獨立 Git repo。
    - `shared/`：資料模型 schema、交換格式驗證/合併/參照檢查/篩選、SM-2、語言註冊表。
    - `server/`：Vault 讀寫（只寫有變的檔案、原子寫入、ID 即檔名的安全檢查）與 API。
    - `src/`：複習、概念瀏覽（含概念拆分與同義/反義詞）、匯入/匯出（含衝突選擇）三個畫面。
    - `content/sample-food.json`：米/飯/稻 ↔ beras/nasi/padi 等範例內容包。
  - **Evidence:**
    - `npm test` 25 個測試通過（交換格式、SM-2、Vault round-trip、重複匯入不改檔、錯誤不寫入、手改壞檔回報檔名與欄位、內容包可匯入）。
    - `npm run lint`、`npm run build` 通過。
    - 用暫時的 Vault 在瀏覽器實際操作：載入範例、貼上有衝突的 JSON 並選「使用匯入」、複習一張字卡（進度檔正確寫入）、概念頁在 375px 寬度正常；主控台沒有錯誤。
  - **Review focus:**
    - 架構從純前端改成本機伺服器 + Vault，理由見 `docs/design/design-journal.md`。
    - Vault 檔案配置（`docs/specs/vault-spec.md`），特別是「詞、拆分、字卡放在概念檔裡」與進度檔是單一檔案。
    - 資料模型欄位（`shared/model.ts`、`docs/specs/data-model-spec.md`）。
    - 畫面只是最小可用版本，樣式與互動還沒細修。

- [ ] 知識圖譜模型 + 系統語言／學習語言
  - **Delivered:**
    - 資料模型改成「詞 —詞義→ 概念」多對多，概念之間有型別的關係（`is_a`、`part_of`、`opposite_of`、`contrasts_with`、`relates_to`）；拿掉 ConceptSplit、詞對詞的 Relation 與 Card（`shared/model.ts`）。
    - `shared/graph.ts`：從圖推導同義、反義、一詞多義、細分與相鄰概念（只算局部一層）。
    - Vault 改成 `concepts/<id>.json`（概念 + 往外的關係）與 `lexemes/<lang>/<id>.json`（詞 + 詞義）。
    - 系統語言／學習語言設定；相同時為單語模式，不顯示翻譯。字卡依「概念 × 學習語言」自動產生與記錄進度；例句翻譯改成依語言標記。
    - 概念頁：詞義說明、正式程度、例句、也表示（多義）、反義、細分表、相關概念，全部可點擊跳轉。
    - 範例內容包改寫：稻米細分成米/飯/稻，飯與 nasi 也連到「一餐」，英文 rice 三個詞義。
    - 新增 `docs/guide/concept-modeling-guide.md`（什麼時候開新概念）。
  - **Evidence:**
    - `npm test` 34 個測試通過（新增圖譜推導、is_a 循環、對稱關係去重、詞換語言時的檔案搬移、概念進度依語言分開）。
    - `npm run lint`、`npm run build` 通過。
    - 用暫時的 Vault 在瀏覽器實際操作：印尼文與英文的複習卡、稻米細分表、熟飯的「也表示」與相關概念跳轉、英文 rice 三個意思、單語模式（系統語言 = 學習語言 = 英文）不顯示翻譯、手機寬度；主控台沒有錯誤。
  - **Review focus:**
    - 概念關係的五種型別是否夠用。
    - 字卡改成自動產生：只要概念在學習語言裡有詞就會出現在複習裡，沒有「不想學這張」的開關。
    - 「只有至少一種語言用不同的詞區分時才開新概念」這條規則。

- [ ] 加入韓文
  - **Delivered:** 語言註冊表加上 `ko`；範例內容包加入 쌀 / 밥 / 벼、식사（食事）、물、크다 / 작다 與一題選擇題；`langData.hanja` 會顯示在詞旁邊（`LANG_DATA_LABELS`）。
  - **Evidence:** `npm test`、`npm run lint`、`npm run build` 通過；瀏覽器以「系統語言中文、學習語言韓文」載入範例，概念頁與複習卡正常顯示，主控台沒有錯誤。
  - **Review focus:** 韓文範例句與發音（Revised Romanization）的正確性；用言只存辭書形是否足夠起步。
