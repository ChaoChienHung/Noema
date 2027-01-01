/**
 * AI 三軌（Strategy Pattern；docs/specs/ai-provider-spec.md、docs/tech/design-patterns.md）。
 * 功能只描述要問什麼、回答怎麼檢查（`AiTask`）；怎麼送出去由軌道決定，功能不用知道是哪一軌。
 */
import type { ValidationIssue } from '../shared/exchange.ts'
import { copyText } from './clipboard.ts'

export type AiTrackId = 'prompt' | 'api' | 'local'

export type AiReply<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] }

/** 一個 AI 功能：三軌共用，T 是檢查過的結果 */
export interface AiTask<T> {
  /** 完整的 Prompt（shared/ 的同一份，伺服器也用它）；還組不出來時回傳 undefined */
  prompt: () => string | undefined
  /** 檢查貼回來的回答（shared/ 的同一個解析函式） */
  parse: (reply: string) => AiReply<T>
  /** 請本機伺服器用設定好的模型回答；伺服器已經檢查過 */
  ask: () => Promise<T>
}

export type AiOutcome<T> =
  /** 模型回答好了 */
  | { kind: 'answer'; value: T }
  /** Prompt 交給使用者，等他把回答貼回來 */
  | { kind: 'prompt'; prompt: string; copied: boolean }

interface AiTrack {
  run: <T>(task: AiTask<T>) => Promise<AiOutcome<T> | undefined>
}

const promptTrack: AiTrack = {
  // 複製要在使用者點擊的當下開始，所以前面不能有 await
  run: async (task) => {
    const prompt = task.prompt()
    return prompt ? { kind: 'prompt', prompt, copied: await copyText(prompt) } : undefined
  },
}

/** 雲端與本機只差伺服器連到哪個端點（.env.local），前端的做法一樣 */
const modelTrack: AiTrack = { run: async (task) => ({ kind: 'answer', value: await task.ask() }) }

export const AI_TRACKS: Readonly<Record<AiTrackId, AiTrack>> = { prompt: promptTrack, api: modelTrack, local: modelTrack }

/** 解析函式的結果欄位各不相同（cards、items、fill…），挑出 T */
export function parsedAs<R extends { ok: true } | { ok: false; issues: ValidationIssue[] }, T>(result: R, pick: (parsed: Extract<R, { ok: true }>) => T): AiReply<T> {
  return result.ok ? { ok: true, value: pick(result as Extract<R, { ok: true }>) } : { ok: false, issues: (result as Extract<R, { ok: false }>).issues }
}
