/**
 * Mode B / Mode C：OpenAI 相容的 chat completions client（契約見 docs/specs/ai-provider-spec.md）。
 * 設定只從伺服器的環境變數讀（.env.local），前端拿不到 API Key。
 * 雲端 API 與本地 LLM 共用這一個 client，切換只改 baseUrl 與 model。
 */
export interface AiConfig {
  baseUrl: string
  model: string
  apiKey?: string
}

/** 端點在這台電腦上就是本機 LLM，不是就是雲端 API；兩者用同一個 client，只差 baseUrl */
export function aiTrack(config: AiConfig): 'local' | 'api' {
  const host = URL.canParse(config.baseUrl) ? new URL(config.baseUrl).hostname : ''
  return host === 'localhost' || host === '[::1]' || host.startsWith('127.') ? 'local' : 'api'
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>

/** NOEMA_AI_BASE_URL 與 NOEMA_AI_MODEL 都有才算設定好；本地 LLM 可以不給 API Key。 */
export function aiConfigFromEnv(env: Record<string, string | undefined> = process.env): AiConfig | undefined {
  const baseUrl = env.NOEMA_AI_BASE_URL?.trim()
  const model = env.NOEMA_AI_MODEL?.trim()
  if (!baseUrl || !model) return undefined
  return { baseUrl: baseUrl.replace(/\/+$/, ''), model, apiKey: env.NOEMA_AI_API_KEY?.trim() || undefined }
}

export class AiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** 送一段 user 訊息，回傳模型的文字回答。 */
export async function chatComplete(config: AiConfig, prompt: string, fetchImpl: FetchLike = fetch): Promise<string> {
  let res: Response
  try {
    res = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: config.model, messages: [{ role: 'user', content: prompt }] }),
    })
  } catch {
    throw new AiError('連不到 AI 端點，請確認 NOEMA_AI_BASE_URL', 502)
  }
  const body = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[]
    error?: { message?: string }
  }
  if (!res.ok) {
    const hint = res.status === 429 ? '（額度用完或請求太頻繁，可以改用「產生 Prompt」）' : ''
    throw new AiError(`AI 端點回傳 HTTP ${res.status}${hint}${body.error?.message ? `：${body.error.message}` : ''}`, 502)
  }
  const content = body.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) throw new AiError('AI 端點沒有回傳文字', 502)
  return content
}
