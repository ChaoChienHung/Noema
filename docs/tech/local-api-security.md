# 本機 API 安全（Local API Security）

Noema 的伺服器沒有登入，只聽 `127.0.0.1:5174`。「只聽本機」擋得住別台電腦，**擋不住你自己瀏覽器裡開的其他網站**：任何網頁都能叫瀏覽器對 `localhost` 送請求。這份文件說明 `server/localGuard.ts` 用到的技術，以及它擋下的兩種攻擊。行為契約只有一行，在 [architecture-spec.md](../specs/architecture-spec.md)；測試在 `tests/localGuard.test.ts`。

## 守門做的三件事

對 `/api/*` 的每個請求（Hono middleware，在 `createApp` 一開始掛上）：

1. **POST 一定要 `Content-Type: application/json`**，否則回 415。
2. **Host 與 Origin 只能是本機**：`localhost`、`*.localhost`、IPv4／IPv6 位址，或環境變數 `NOEMA_ALLOWED_HOSTS`（逗號分隔）列出的名稱，否則回 403。`Origin: null`（沙箱 iframe、本機檔案）也拒絕。
3. **瀏覽器標了 `Sec-Fetch-Site: cross-site` 的請求一律拒絕**，回 403。

本機的頁面（Vite 的 `localhost:5173`、`npm start` 的 `localhost:5174`、`dev:lan` 從手機用區網 IP 開）都符合這些條件，照常使用。

## 攻擊一：跨站寫入（CSRF）

**情境**：你開著 Noema，同時在別的分頁開了一個惡意網頁。那個網頁執行：

```js
fetch('http://localhost:5174/api/senses/delete-many', {
  method: 'POST',
  mode: 'no-cors',
  body: JSON.stringify({ senseIds: [...] }),
})
```

**為什麼以前會成功**：

- **CORS 只管「能不能讀回應」，不管「能不能送出」。** 瀏覽器為了相容舊網頁（表單本來就能跨站送出），把某些請求當成「簡單請求（simple request）」直接送出，不先問伺服器。條件是：方法為 GET、HEAD 或 POST，而且 `Content-Type` 只能是 `text/plain`、`application/x-www-form-urlencoded` 或 `multipart/form-data`。
- 上面的 `fetch` 沒指定 `Content-Type`，字串 body 預設是 `text/plain`，所以是簡單請求，直接送到伺服器。
- 伺服器用 Hono 的 `c.req.json()` 解析 body，**它不看 `Content-Type`**，照樣把 `text/plain` 的內容當 JSON 解析並執行。惡意網頁讀不到回應，但刪除已經發生；也可以叫 AI 端點用掉你的 API 額度。

**怎麼擋**：

- 要求 POST 的 `Content-Type` 是 `application/json`。跨站送這種請求就**不是**簡單請求，瀏覽器會先送一個 `OPTIONS` **預檢請求（CORS preflight）**問伺服器准不准。
- 伺服器不回任何 `Access-Control-Allow-*` 標頭，等於不准，瀏覽器就不送出真正的 POST。
- DELETE、PUT 本來就一定會預檢，所以只需要擋 POST。

## 攻擊二：DNS rebinding

**情境**：惡意網頁放在 `evil.example`。攻擊者讓這個網域的 DNS 先指向自己的伺服器（載入網頁），幾秒後再改成指向 `127.0.0.1`（DNS 紀錄的 TTL 設得很短）。

**為什麼危險**：

- 瀏覽器的**同源政策（same-origin policy）**看的是網址的「協定＋網域＋埠」，不是 IP。
- 網頁接著對 `http://evil.example:5174/api/vault` 發請求時，DNS 已經解析到 `127.0.0.1`，請求打到你的 Noema；但對瀏覽器來說這仍是 `evil.example` 的同源請求，**可以讀回應**。整份 Vault 就能被讀走。

**怎麼擋**：

- 這種請求的 `Host` 標頭是 `evil.example:5174`，不是 `localhost` 或 IP。守門只接受本機名稱與 IP 位址，其他一律 403。
- `Origin` 標頭同理：有帶時也必須是本機名稱或 IP。
- 這是本機開發伺服器防 DNS rebinding 的標準做法（Vite 的 `server.allowedHosts` 也是同一個原理）。

## `Sec-Fetch-Site`

現代瀏覽器會在請求上自動加 **Fetch Metadata** 標頭，網頁本身改不了。`Sec-Fetch-Site` 的值是 `same-origin`、`same-site`、`cross-site` 或 `none`（使用者直接在網址列輸入）。守門拒絕 `cross-site`，多一層保護；舊瀏覽器沒有這個標頭時，前兩項仍然有效。

## 額外允許的主機

用 Tailscale 等方式從外面連回來時，主機名稱是 MagicDNS 名稱（例：`laptop.tail1234.ts.net`），不是 IP。把它加進 `.env.local`：

```bash
NOEMA_ALLOWED_HOSTS=laptop.tail1234.ts.net
```

- `tailscale serve` 在本機把 `https://laptop.tail1234.ts.net` 轉到 `127.0.0.1:5174`，所以伺服器仍只聽本機。瀏覽器送來的 `Origin`（以及轉發時保留的 `Host`）是 ts.net 名稱，要在名單裡守門才放行。設定步驟見根目錄 `README.md`。
- 名單由 `allowedHostsFromEnv` 解析，API 守門與 Vite 的 `server.allowedHosts` 共用同一份。可以貼整個網址，只取主機名稱；`*`、`.ts.net` 這類萬用寫法一律忽略，每一台都要明確列出。
- 不要用 `tailscale funnel`：它會把沒有登入的 Noema 公開到網際網路。

## 守門擋不住的事

- **同一個 tailnet 裡的人**：開了 `tailscale serve` 後，tailnet 裡的其他裝置都能讀寫 Vault。
- **同一個網路裡的人**：`npm run dev:lan` 讓 Vite 對區網開放，區網裡的人用你的 IP 打開就能讀寫 Vault（IP 位址是允許的 Host）。只在自己的熱點或信任的網路使用，見根目錄 `README.md`。
- **本機上的其他程式**：任何能在你電腦上執行的程式都能直接呼叫 API 或讀 Vault 檔案。守門只防瀏覽器裡的網頁。
- **API Key**：只放 `.env.local`，不回傳給前端、不寫進 Vault 或匯出檔（AGENTS.md 的 Never）。
