import { useState } from 'react'
import { LANGUAGES } from '../../shared/languages.ts'
import { api, type VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { Select } from '../components/Select.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { useImporter } from '../importer.ts'

function download(data: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function ExchangeView({ snapshot, onChange }: { snapshot: VaultSnapshot; onChange: () => Promise<void> }) {
  const importer = useImporter(onChange)
  const { fail, setMessage } = importer
  const [text, setText] = useState('')
  const [tag, setTag] = useState('')
  const [lang, setLang] = useState('')
  const [dragging, setDragging] = useState(false)

  const tags = [...new Set(snapshot.content.lexemes.flatMap((l) => l.tags))].sort()

  async function preview(file: unknown) {
    if (await importer.preview(file)) setText('')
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
        const { updated, migration } = await api.importProgress(data)
        const dropped = migration?.droppedReviewStates
          ? `；舊版（version 1）的單字卡進度記在概念上，對不到詞義，略過 ${migration.droppedReviewStates} 筆`
          : ''
        setMessage(`已匯入進度，更新 ${updated} 筆${dropped}`)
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
        <div className="panel-head">
          <span className="panel-icon">
            <Icon name="upload" />
          </span>
          <div>
            <h2>匯入</h2>
            <p className="muted small">Noema 交換格式（內容）或進度檔；AI 產生的內容也從這裡進來。有衝突時會先讓你選。</p>
          </div>
        </div>

        <label
          className={dragging ? 'dropzone dragging' : 'dropzone'}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            void onFile(e.dataTransfer.files[0])
          }}
        >
          <Icon name="upload" size={22} />
          <span>
            把 JSON 檔拖到這裡，或<span className="link-text">選擇檔案</span>
          </span>
          <input type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>

        <details className="paste">
          <summary>貼上 JSON</summary>
          <textarea
            rows={8}
            placeholder='{"format": "noema", "version": 2, "lexemes": [...], "senses": [...]}'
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
        </details>

        <ImportResult importer={importer} />
      </section>

      <section className="panel">
        <div className="panel-head">
          <span className="panel-icon">
            <Icon name="download" />
          </span>
          <div>
            <h2>匯出</h2>
            <p className="muted small">內容與進度分開匯出；分享內容包時不會帶到你的複習紀錄。</p>
          </div>
        </div>
        <div className="row">
          <Select
            value={tag}
            onChange={setTag}
            ariaLabel="標籤"
            options={[{ value: '', label: '全部標籤' }, ...tags.map((t) => ({ value: t, label: t }))]}
          />
          <Select
            value={lang}
            onChange={setLang}
            ariaLabel="語言"
            options={[{ value: '', label: '全部語言' }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.name }))]}
          />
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
