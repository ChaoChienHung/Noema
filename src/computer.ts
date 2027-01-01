/** 手機 App 要同步的電腦（docs/specs/device-sync-spec.md）；只存在這台手機 */
const KEY = 'noema.computer'

/** 只收 HTTPS 的網址，只留主機；看不懂時回傳 undefined */
export function parseComputer(input: string): string | undefined {
  const text = input.trim()
  if (!text) return undefined
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.') ? url.origin : undefined
  } catch {
    return undefined
  }
}

export const loadComputer = () => localStorage.getItem(KEY) ?? ''
export function saveComputer(origin: string): void {
  if (origin) localStorage.setItem(KEY, origin)
  else localStorage.removeItem(KEY)
}
