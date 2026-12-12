import { useState } from 'react'
import type { MergeReport, Resolution, ValidationIssue } from '../../shared/exchange.ts'
import { ENTITY_KINDS } from '../../shared/model.ts'
import { LANGUAGES } from '../../shared/languages.ts'
import { api, ApiError, type VaultSnapshot } from '../api.ts'
import { IssueList } from '../components/IssueList.tsx'
import sampleFood from '../../content/sample-food.json'

const KIND_LABELS: Record<(typeof ENTITY_KINDS)[number], string> = {
  concepts: '概念',
  lexemes: '詞',
  splits: '概念拆分',
  relations: '關係',
  cards: '字卡',
  passages: '文章',
  questions: '題目',
}

function download(data: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function summarize(report: MergeReport): string {
  const part = (counts: Record<string, number>) =>
    ENTITY_KINDS.filter((k) => counts[k])
      .map((k) => `${KIND_LABELS[k]} ${counts[k]}`)
      .join('、') || '無'
  return `新增：${part(report.added)}；未變更：${part(report.unchanged)}；衝突：${report.conflicts.length}`
}

export function ExchangeView({ snapshot, onChange }: { snapshot: VaultSnapshot; onChange: () => Promise<void> }) {
  const [text, setText] = useState('')
  const [pending, setPending] = useState<{ file: unknown; report: MergeReport }>()
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [message, setMessage] = useState<string>()
  const [tag, setTag] = useState('')
  const [lang, setLang] = useState('')

  const tags = [...new Set(snapshot.content.concepts.flatMap((c) => c.tags))].sort()

  function fail(err: unknown) {
    setPending(undefined)
    setMessage(err instanceof Error ? err.message : String(err))
    setIssues(err instanceof ApiError ? err.issues : [])
  }

  /** 先 dryRun 預覽：沒有衝突就直接匯入，有衝突就讓使用者選。 */
  async function preview(file: unknown) {
    setIssues([])
    setMessage(undefined)
    setResolutions({})
    try {
      const { report } = await api.importContent(file, { dryRun: true })
      if (report.conflicts.length) {
        setPending({ file, report })
        setMessage(`預覽 — ${summarize(report)}`)
      } else {
        await commit(file, {})
      }
    } catch (err) {
      fail(err)
    }
  }

  async function commit(file: unknown, chosen: Record<string, Resolution>) {
    try {
      const { report } = await api.importContent(file, { resolutions: chosen })
      setPending(undefined)
      setText('')
      setMessage(`已匯入 — ${summarize(report)}`)
      await onChange()
    } catch (err) {
      fail(err)
    }
  }

  function parseText(raw: string) {
    try {
      return JSON.parse(raw)
    } catch (err) {
      fail(new Error(`不是合法的 JSON：${(err as Error).message}`))
      return undefined
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return
    const data = parseText(await file.text())
    if (data === undefined) return
    if (data?.format === 'noema-progress') {
      try {
        const { updated } = await api.importProgress(data)
        setMessage(`已匯入進度，更新 ${updated} 筆`)
        await onChange()
      } catch (err) {
        fail(err)
      }
    } else {
      await preview(data)
    }
  }

  async function exportContent() {
    const file = await api.exportContent({ tag: tag || undefined, lang: lang || undefined })
    download(file, `noema-content${tag ? `-${tag}` : ''}${lang ? `-${lang}` : ''}.json`)
  }

  return (
    <div className="exchange">
      <section className="panel">
        <h2>匯入</h2>
        <p className="muted">
          支援 Noema 交換格式（內容）與進度檔。AI 產生的內容也貼在這裡。有衝突時會先讓你選擇保留哪一邊。
        </p>
        <div className="row">
          <label className="button">
            選擇檔案
            <input type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          <button onClick={() => void preview(sampleFood)}>載入範例內容包</button>
        </div>
        <textarea
          rows={8}
          placeholder='或貼上 JSON，例如 {"format": "noema", "version": 1, "concepts": [...]}'
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className="primary"
          disabled={!text.trim()}
          onClick={() => {
            const data = parseText(text)
            if (data !== undefined) void preview(data)
          }}
        >
          匯入貼上的內容
        </button>

        {message && <p className="message">{message}</p>}
        <IssueList issues={issues} />

        {pending && (
          <div className="conflicts">
            <h3>衝突（{pending.report.conflicts.length}）</h3>
            <ul>
              {pending.report.conflicts.map((c) => {
                const key = `${c.kind}:${c.key}`
                const choice = resolutions[key] ?? 'existing'
                return (
                  <li key={key} className="conflict">
                    <p>
                      {KIND_LABELS[c.kind]} <code>{c.key}</code>
                    </p>
                    <div className="conflict-sides">
                      {(['existing', 'incoming'] as const).map((side) => (
                        <label key={side} className={choice === side ? 'side chosen' : 'side'}>
                          <input
                            type="radio"
                            name={key}
                            checked={choice === side}
                            onChange={() => setResolutions({ ...resolutions, [key]: side })}
                          />
                          {side === 'existing' ? '保留現有' : '使用匯入'}
                          <pre>{JSON.stringify(side === 'existing' ? c.existing : c.incoming, null, 2)}</pre>
                        </label>
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>
            <div className="row">
              <button className="primary" onClick={() => void commit(pending.file, resolutions)}>
                確認匯入
              </button>
              <button onClick={() => setPending(undefined)}>取消</button>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>匯出</h2>
        <p className="muted">內容與進度分開匯出；分享內容包時不會帶到你的複習紀錄。</p>
        <div className="row">
          <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="標籤">
            <option value="">全部標籤</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="語言">
            <option value="">全部語言</option>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          <button className="primary" onClick={() => void exportContent().catch(fail)}>
            匯出內容
          </button>
          <button onClick={() => void api.exportProgress().then((f) => download(f, 'noema-progress.json'), fail)}>
            匯出進度
          </button>
        </div>
      </section>
    </div>
  )
}
