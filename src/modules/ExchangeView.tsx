import { isUserTag } from '../../shared/tags.ts'
import { useState } from 'react'
import { LANGUAGES } from '../../shared/languages.ts'
import { api, type VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { Select } from '../components/Select.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { useImporter } from '../importer.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    badJson: (msg: string) => `不是合法的 JSON：${msg}`,
    progressImported: (n: number) => `已匯入進度，更新 ${n} 筆`,
    import: '匯入',
    importHint: 'Noema 交換格式（內容）或進度檔；AI 產生的內容也從這裡進來。有衝突時會先讓你選。',
    drop: '把 JSON 檔拖到這裡，或',
    choose: '選擇檔案',
    paste: '貼上 JSON',
    importPasted: '匯入貼上的內容',
    export: '匯出',
    exportHint: '內容與進度分開匯出；分享內容包時不會帶到你的複習紀錄。',
    tag: '標籤',
    allTags: '全部標籤',
    lang: '語言',
    allLangs: '全部語言',
    exportContent: '匯出內容',
    exportProgress: '匯出進度',
  },
  en: {
    badJson: (msg: string) => `Not valid JSON: ${msg}`,
    progressImported: (n: number) => `Progress imported, ${n} record${n === 1 ? '' : 's'} updated`,
    import: 'Import',
    importHint: 'Noema exchange files (content) or progress files; AI-made content comes in here too. You choose what to do about conflicts first.',
    drop: 'Drop a JSON file here, or ',
    choose: 'choose a file',
    paste: 'Paste JSON',
    importPasted: 'Import pasted content',
    export: 'Export',
    exportHint: "Content and progress export separately, so sharing a content pack never includes your review history.",
    tag: 'Tag',
    allTags: 'All tags',
    lang: 'Language',
    allLangs: 'All languages',
    exportContent: 'Export content',
    exportProgress: 'Export progress',
  },
  id: { badJson: (msg: string) => `JSON tidak valid: ${msg}`, progressImported: (n: number) => `Progres diimpor, ${n} catatan diperbarui`, import: 'Impor', importHint: 'Impor berkas konten atau progres Noema, termasuk konten buatan AI. Jika ada konflik, pilih cara menanganinya.', drop: 'Letakkan berkas JSON di sini, atau', choose: 'pilih berkas', paste: 'Tempel JSON', importPasted: 'Impor konten yang ditempel', export: 'Ekspor', exportHint: 'Konten dan progres diekspor terpisah; riwayat ulasan tidak disertakan dalam paket konten.', tag: 'Tag', allTags: 'Semua tag', lang: 'Bahasa', allLangs: 'Semua bahasa', exportContent: 'Ekspor konten', exportProgress: 'Ekspor progres' },
  ko: { badJson: (msg: string) => `올바른 JSON이 아닙니다: ${msg}`, progressImported: (n: number) => `진도를 가져와 ${n}개 기록을 업데이트했습니다`, import: '가져오기', importHint: 'Noema 콘텐츠 또는 진도 파일과 AI 생성 콘텐츠를 가져옵니다. 충돌이 있으면 처리 방법을 선택합니다.', drop: 'JSON 파일을 여기에 놓거나', choose: '파일 선택', paste: 'JSON 붙여넣기', importPasted: '붙여넣은 내용 가져오기', export: '내보내기', exportHint: '콘텐츠와 진도는 별도로 내보내므로 콘텐츠 팩에 복습 기록이 포함되지 않습니다.', tag: '태그', allTags: '모든 태그', lang: '언어', allLangs: '모든 언어', exportContent: '콘텐츠 내보내기', exportProgress: '진도 내보내기' },
})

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

  const tags = [...new Set(snapshot.content.senses.flatMap((s) => s.tags))].filter(isUserTag).sort()
  const m = useMessages(M)

  async function preview(file: unknown) {
    if (await importer.preview(file)) setText('')
  }

  function parseText(raw: string) {
    try {
      return JSON.parse(raw)
    } catch (err) {
      fail(new Error(m.badJson((err as Error).message)))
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
        setMessage(m.progressImported(updated))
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
            <h2>{m.import}</h2>
            <p className="muted small">{m.importHint}</p>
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
            {m.drop}
            <span className="link-text">{m.choose}</span>
          </span>
          <input type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>

        <details className="paste">
          <summary>{m.paste}</summary>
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
            {m.importPasted}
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
            <h2>{m.export}</h2>
            <p className="muted small">{m.exportHint}</p>
          </div>
        </div>
        <div className="row exchange-filters">
          <Select
            value={tag}
            onChange={setTag}
            ariaLabel={m.tag}
            options={[{ value: '', label: m.allTags }, ...tags.map((t) => ({ value: t, label: t }))]}
          />
          <Select
            value={lang}
            onChange={setLang}
            ariaLabel={m.lang}
            options={[{ value: '', label: m.allLangs }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.name }))]}
          />
        </div>
        <div className="row">
          <button className="primary" onClick={() => void exportContent().catch(fail)}>
            {m.exportContent}
          </button>
          <button onClick={() => void api.exportProgress().then((f) => download(f, 'noema-progress.json'), fail)}>
            {m.exportProgress}
          </button>
        </div>
      </section>
    </div>
  )
}
