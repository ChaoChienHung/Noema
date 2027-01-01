import { useEffect, useState } from 'react'
import type { ValidationIssue } from '../shared/exchange.ts'
import { AI_TRACKS, type AiTask, type AiTrackId } from './aiTracks.ts'
import { api, ApiError, type AiStatus } from './api.ts'
import { BRIDGE } from './bridgeMessages.ts'
import { copyText } from './clipboard.ts'
import { useMessages } from './i18n.ts'

interface Options<T> {
  /** 拿到檢查過的結果：模型回答的或貼回來的都一樣。要顯示的訊息自己用 `report` 寫。 */
  onResult: (value: T) => void
  /** 面板打開時才查模型設定好了沒 */
  active?: boolean
  /** 複製之後的說明；預設請使用者把回答貼回來 */
  copied?: string
}

/** 一個 AI 功能在畫面上的狀態：選軌道、送出、貼回、檢查、訊息。畫面用 AiTaskPanel。 */
export function useAiTask<T>(task: AiTask<T>, { onResult, active = true, copied }: Options<T>) {
  const b = useMessages(BRIDGE)
  const [ai, setAi] = useState<AiStatus>()
  const [prompt, setPrompt] = useState<string>()
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  /** 模型的回答沒通過檢查時的原文 */
  const [rawReply, setRawReply] = useState<string>()

  useEffect(() => {
    if (active && !ai) api.aiStatus().then(setAi, () => setAi({ available: false }))
  }, [active, ai])

  const report = (text?: string, list: ValidationIssue[] = [], raw?: string) => {
    setMessage(text)
    setIssues(list)
    setRawReply(raw)
  }
  const fail = (err: unknown) => report(err instanceof Error ? err.message : String(err), err instanceof ApiError ? err.issues : [], err instanceof ApiError ? err.reply : undefined)
  const showCopied = (ok: boolean) => report(ok ? (copied ?? b.copied) : b.noClipboard)

  const run = async (track: AiTrackId) => {
    if (track !== 'prompt') {
      setBusy(true)
      report(b.working)
    }
    try {
      const outcome = await AI_TRACKS[track].run(task)
      if (outcome?.kind === 'prompt') {
        setPrompt(outcome.prompt)
        showCopied(outcome.copied)
      } else if (outcome) {
        report()
        onResult(outcome.value)
      }
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  return {
    ai,
    prompt,
    reply,
    setReply,
    busy,
    setBusy,
    message,
    issues,
    rawReply,
    report,
    fail,
    run,
    /** 用設定好的模型（雲端或本機） */
    runModel: () => run(ai?.track ?? 'api'),
    /** 同一份 Prompt 再複製一次；內容不重組 */
    copyAgain: async (): Promise<boolean> => {
      if (!prompt) return false
      const ok = await copyText(prompt)
      showCopied(ok)
      return ok
    },
    /** 檢查貼回的回答；沒通過時留著原文讓使用者改 */
    parse: (then: (value: T) => void = onResult) => {
      const result = task.parse(reply)
      if (!result.ok) return report(b.parseFailed, result.issues)
      setReply('')
      report()
      then(result.value)
    },
    /** 收起 Prompt 與貼回的欄位 */
    clear: () => {
      setPrompt(undefined)
      setReply('')
    },
  }
}

export type AiTaskState = Omit<ReturnType<typeof useAiTask>, 'parse'>
