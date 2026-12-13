import { useState } from 'react'
import type { MergeReport, Resolution, ValidationIssue } from '../shared/exchange.ts'
import { ENTITY_KINDS } from '../shared/model.ts'
import { api, ApiError } from './api.ts'

export const KIND_LABELS: Record<(typeof ENTITY_KINDS)[number], string> = {
  concepts: '概念',
  relations: '概念關係',
  lexemes: '詞',
  senses: '詞義',
  symbols: '字母／音標',
  stories: '故事',
  passages: '文章',
  questions: '題目',
}

function summarize(report: MergeReport): string {
  const part = (counts: Record<string, number>) =>
    ENTITY_KINDS.filter((k) => counts[k])
      .map((k) => `${KIND_LABELS[k]} ${counts[k]}`)
      .join('、') || '無'
  return `新增：${part(report.added)}；未變更：${part(report.unchanged)}；衝突：${report.conflicts.length}`
}

/**
 * 內容匯入的共用流程（內容包分頁與匯入/匯出分頁都用）：
 * 先 dryRun 預覽，沒有衝突就直接匯入，有衝突就讓使用者逐筆選。
 */
export function useImporter(onChange: () => Promise<void>, onCommitted?: () => void) {
  const [pending, setPending] = useState<{ file: unknown; report: MergeReport }>()
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [message, setMessage] = useState<string>()

  function fail(err: unknown) {
    setPending(undefined)
    setMessage(err instanceof Error ? err.message : String(err))
    setIssues(err instanceof ApiError ? err.issues : [])
  }

  async function commit(file: unknown, chosen: Record<string, Resolution>) {
    try {
      const { report } = await api.importContent(file, { resolutions: chosen })
      setPending(undefined)
      setMessage(`已匯入 — ${summarize(report)}`)
      onCommitted?.()
      await onChange()
      return true
    } catch (err) {
      fail(err)
      return false
    }
  }

  /** 回傳 true 表示已經寫入 Vault */
  async function preview(file: unknown): Promise<boolean> {
    setIssues([])
    setMessage(undefined)
    setResolutions({})
    try {
      const { report } = await api.importContent(file, { dryRun: true })
      if (report.conflicts.length) {
        setPending({ file, report })
        setMessage(`預覽 — ${summarize(report)}`)
        return false
      }
      return await commit(file, {})
    } catch (err) {
      fail(err)
      return false
    }
  }

  return {
    pending,
    resolutions,
    setResolutions,
    issues,
    message,
    setMessage,
    fail,
    preview,
    commit,
    cancel: () => setPending(undefined),
  }
}

export type Importer = ReturnType<typeof useImporter>
