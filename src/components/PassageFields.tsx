import { useState } from 'react'
import { EXCHANGE_VERSION } from '../../shared/model.ts'
import { defineMessages } from '../../shared/i18n.ts'
import type { Passage } from '../../shared/model.ts'
import { newPassage } from '../../shared/readingBridge.ts'
import { api, ApiError } from '../api.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { title: '文章標題', body: '文章內容', save: '儲存文章', saving: '儲存中…', cancel: '取消' },
  en: { title: 'Article title', body: 'Article text', save: 'Save article', saving: 'Saving…', cancel: 'Cancel' },
  id: { title: 'Judul artikel', body: 'Isi artikel', save: 'Simpan artikel', saving: 'Menyimpan…', cancel: 'Batal' },
  ko: { title: '글 제목', body: '글 내용', save: '글 저장', saving: '저장 중…', cancel: '취소' },
})

/** 新增或編輯一篇文章。會放在題目表單裡，所以不是 <form>，按 Enter 也不送出外層表單。 */
export function PassageFields({ lang, passage, onSaved, onCancel }: {
  lang: string
  /** 沒給就是新增 */
  passage?: Passage
  onSaved: (passage: Passage) => Promise<void>
  onCancel: () => void
}) {
  const m = useMessages(M)
  const [title, setTitle] = useState(passage?.title ?? '')
  const [body, setBody] = useState(passage?.body ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function save() {
    const next = passage ? { ...passage, title: title.trim(), body: body.trim() } : newPassage(lang, title, body)
    setBusy(true)
    setError(undefined)
    try {
      await api.importContent({ format: 'noema', version: EXCHANGE_VERSION, passages: [next] }, passage ? { resolutions: { [`passages:${next.id}`]: 'incoming' } } : {})
      await onSaved(next)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="passage-fields">
      <label className="field">
        <span className="field-label">{m.title}</span>
        <input lang={lang} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      </label>
      <label className="field">
        <span className="field-label">{m.body}</span>
        <textarea lang={lang} rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      {error && <p className="error-text">{error}</p>}
      <div className="row">
        <button type="button" className="primary" disabled={busy || !title.trim() || !body.trim()} onClick={() => void save()}>
          {busy ? m.saving : m.save}
        </button>
        <button type="button" className="ghost-button" disabled={busy} onClick={onCancel}>
          {m.cancel}
        </button>
      </div>
    </div>
  )
}
