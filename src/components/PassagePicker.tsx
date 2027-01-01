import { useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { FilterPicker } from './FilterPicker.tsx'
import { Icon } from './Icon.tsx'
import { PassageFields } from './PassageFields.tsx'

const M = defineMessages({
  'zh-Hant': { label: '考的文章（選填）', hint: '這一題在考整篇文章（主旨、作者用意）時才選。只連到文章的題目，用題目自己的熟練度。', empty: '這個語言還沒有文章。', add: '新增文章' },
  en: { label: 'Article tested (optional)', hint: 'Choose one only when the question tests the whole article, such as its main idea. A question linked only to articles keeps its own mastery.', empty: 'No articles in this language yet.', add: 'Add article' },
  id: { label: 'Artikel yang diuji (opsional)', hint: 'Pilih hanya jika soal menguji seluruh artikel, misalnya gagasan utamanya. Soal yang hanya tertaut ke artikel memakai penguasaannya sendiri.', empty: 'Belum ada artikel dalam bahasa ini.', add: 'Tambah artikel' },
  ko: { label: '출제 글 (선택)', hint: '주제처럼 글 전체를 묻는 문제일 때만 선택하세요. 글에만 연결된 문제는 문제 자체의 숙련도를 씁니다.', empty: '이 언어의 글이 아직 없습니다.', add: '글 추가' },
})

/** 題目考哪些文章；也可以在這裡直接新增一篇，存好就選上 */
export function PassagePicker({ graph, lang, selected, onChange, onContentChange }: {
  graph: ContentGraph
  lang: string
  selected: string[]
  onChange: (ids: string[]) => void
  /** 新增文章後重新讀取內容 */
  onContentChange: () => Promise<void>
}) {
  const m = useMessages(M)
  const [adding, setAdding] = useState(false)
  const passages = useMemo(() => graph.content.passages.filter((p) => p.lang === lang), [graph, lang])
  return (
    <div className="field">
      {passages.length > 0 ? (
        <FilterPicker label={m.label} options={passages.map((p) => ({ value: p.id, label: p.title }))} selected={selected} onChange={onChange} />
      ) : (
        <span className="field-label">{m.label}</span>
      )}
      <p className="muted small">{passages.length ? m.hint : m.empty}</p>
      {adding ? (
        <PassageFields
          lang={lang}
          onCancel={() => setAdding(false)}
          onSaved={async (p) => {
            await onContentChange()
            onChange([...selected, p.id])
            setAdding(false)
          }}
        />
      ) : (
        <button type="button" className="link small passage-add" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} /> {m.add}
        </button>
      )}
    </div>
  )
}
