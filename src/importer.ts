import { useState } from 'react'
import type { MergeReport, Resolution, ValidationIssue } from '../shared/exchange.ts'
import { ENTITY_KINDS } from '../shared/model.ts'
import { api, ApiError } from './api.ts'
import { defineMessages, messagesFor, type UiLang } from '../shared/i18n.ts'
import { useUiLang } from './i18n.ts'

export const KIND_LABELS = defineMessages<Record<(typeof ENTITY_KINDS)[number], string>>({
  'zh-Hant': { lexemes: '詞', senses: '詞義', relations: '詞義關係', symbols: '字母／音標', grammar: '文法', stories: '故事', passages: '文章', questions: '題目' },
  en: { lexemes: 'words', senses: 'meanings', relations: 'relations', symbols: 'letters/sounds', grammar: 'grammar', stories: 'stories', passages: 'passages', questions: 'questions' },
  id: { lexemes: 'kata', senses: 'makna', relations: 'hubungan', symbols: 'huruf/bunyi', grammar: 'tata bahasa', stories: 'cerita', passages: 'bacaan', questions: 'soal' },
  ko: { lexemes: '단어', senses: '뜻', relations: '관계', symbols: '문자/발음', grammar: '문법', stories: '이야기', passages: '지문', questions: '문제' },
})

const M = defineMessages({
  'zh-Hant': {
    sep: '、',
    none: '無',
    summary: (added: string, unchanged: string, replaced: string, conflicts: number) => `新增：${added}；未變更：${unchanged}${replaced ? `；更新：${replaced}` : ''}；衝突：${conflicts}`,
    imported: (s: string) => `已匯入 — ${s}`,
    preview: (s: string) => `預覽 — ${s}`,
  },
  en: {
    sep: ', ',
    none: 'none',
    summary: (added: string, unchanged: string, replaced: string, conflicts: number) => `Added: ${added}; unchanged: ${unchanged}${replaced ? `; updated: ${replaced}` : ''}; conflicts: ${conflicts}`,
    imported: (s: string) => `Imported — ${s}`,
    preview: (s: string) => `Preview — ${s}`,
  },
  id: { sep: ', ', none: 'tidak ada', summary: (added: string, unchanged: string, replaced: string, conflicts: number) => `Ditambahkan: ${added}; tidak berubah: ${unchanged}${replaced ? `; diperbarui: ${replaced}` : ''}; konflik: ${conflicts}`, imported: (s: string) => `Diimpor — ${s}`, preview: (s: string) => `Pratinjau — ${s}` },
  ko: { sep: ', ', none: '없음', summary: (added: string, unchanged: string, replaced: string, conflicts: number) => `추가: ${added}; 변경 없음: ${unchanged}${replaced ? `; 업데이트: ${replaced}` : ''}; 충돌: ${conflicts}`, imported: (s: string) => `가져옴 — ${s}`, preview: (s: string) => `미리보기 — ${s}` },
})

function summarize(report: MergeReport, lang: UiLang): string {
  const m = messagesFor(M, lang)
  const kinds = messagesFor(KIND_LABELS, lang)
  const part = (counts: Record<string, number>) =>
    ENTITY_KINDS.filter((k) => counts[k])
      .map((k) => `${kinds[k]} ${counts[k]}`)
      .join(m.sep)
  // 已經選用新內容的算更新，不算還沒處理的衝突
  const replaced = ENTITY_KINDS.reduce((n, k) => n + report.replaced[k], 0)
  return m.summary(part(report.added) || m.none, part(report.unchanged) || m.none, part(report.replaced), report.conflicts.length - replaced)
}

/**
 * 內容匯入的共用流程（內容包分頁與匯入/匯出分頁都用）：
 * 先 dryRun 預覽，沒有衝突就直接匯入，有衝突就讓使用者逐筆選。
 */
export function useImporter(onChange: () => Promise<void>, onCommitted?: () => void) {
  const lang = useUiLang()
  const m = messagesFor(M, lang)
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
      setMessage(m.imported(summarize(report, lang)))
      onCommitted?.()
      await onChange()
      return true
    } catch (err) {
      fail(err)
      return false
    }
  }

  /** 回傳 true 表示已經寫入 Vault；resolved 是已經知道怎麼處理的衝突，不再問 */
  async function preview(file: unknown, resolved: Record<string, Resolution> = {}): Promise<boolean> {
    setIssues([])
    setMessage(undefined)
    setResolutions(resolved)
    try {
      const { report } = await api.importContent(file, { dryRun: true, resolutions: resolved })
      if (report.conflicts.some((c) => !resolved[`${c.kind}:${c.key}`])) {
        setPending({ file, report })
        setMessage(m.preview(summarize(report, lang)))
        return false
      }
      return await commit(file, resolved)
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
