import type { MiddlewareHandler } from 'hono'

/**
 * 本機 API 的守門（2026-12-19 加）：本機伺服器沒有登入，任何網頁都可能對 localhost 送請求。
 * - **跨站寫入（CSRF）**：網頁可以不經預檢（preflight）送出 `text/plain` 的 POST；伺服器若照樣當 JSON 解析，
 *   別的網站就能刪改 Vault 或用掉使用者的 API Key。所以 POST 一律要 `Content-Type: application/json`
 *   （跨站送這種請求一定會先預檢，而伺服器不回 CORS 標頭，瀏覽器就不會送出）。
 * - **DNS rebinding**：惡意網域把自己解析到 127.0.0.1 後，就能以「同源」讀取 API。所以 Host 必須是
 *   localhost、`*.localhost`、IP 位址，或 `NOEMA_ALLOWED_HOSTS` 列出的名稱（例：Tailscale 的 MagicDNS）。
 * - 有 Origin 時也要是上面這些主機；瀏覽器標了 `Sec-Fetch-Site: cross-site` 的一律拒絕。
 */
export function localGuard(allowedHosts: readonly string[] = []): MiddlewareHandler {
  const extra = new Set(allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean))
  const allowed = (hostname: string) => {
    const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return (
      h === 'localhost' ||
      h.endsWith('.localhost') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(h) ||
      h.includes(':') || // IPv6 位址
      extra.has(h)
    )
  }
  return async (c, next) => {
    if (!allowed(new URL(c.req.url).hostname)) return c.json({ error: 'Host not allowed' }, 403)
    const origin = c.req.header('origin')
    if (origin && origin !== 'null') {
      let host: string
      try {
        host = new URL(origin).hostname
      } catch {
        return c.json({ error: 'Origin not allowed' }, 403)
      }
      if (!allowed(host)) return c.json({ error: 'Origin not allowed' }, 403)
    } else if (origin === 'null') {
      return c.json({ error: 'Origin not allowed' }, 403)
    }
    if (c.req.header('sec-fetch-site') === 'cross-site') return c.json({ error: 'Cross-site request' }, 403)
    // 跨站能免預檢送出的只有 GET／HEAD／POST；DELETE、PUT 一定會先預檢，所以只擋 POST
    if (c.req.method === 'POST') {
      const type = c.req.header('content-type') ?? ''
      if (!type.toLowerCase().startsWith('application/json')) return c.json({ error: 'Content-Type must be application/json' }, 415)
    }
    await next()
  }
}

/**
 * 環境變數 `NOEMA_ALLOWED_HOSTS`（逗號分隔）裡額外允許的主機名稱；API 守門與 Vite 開發伺服器（vite.config.ts）共用。
 * 貼整個網址也可以，只取主機名稱。每一項只允許那一台：萬用寫法（`*`、`.ts.net`）與不像主機名稱的內容一律忽略，
 * 因為 Vite 會把開頭的 `.` 當成「所有子網域」。
 */
export function allowedHostsFromEnv(env: Record<string, string | undefined> = process.env): string[] {
  return (env.NOEMA_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/[/:].*$/, '')
        .replace(/\.$/, ''),
    )
    .filter((h) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(h))
}
