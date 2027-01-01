import { useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { BLANK_PATTERN, type Question } from '../../shared/model.ts'
import { shownPassageIds } from '../../shared/questionLinks.ts'
import { useMessages } from '../i18n.ts'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'
import { PassageFields } from './PassageFields.tsx'

const M = defineMessages({
  'zh-Hant': { edit: '編輯文章', questions: (n: number) => `這篇文章的題目（${n}）` },
  en: { edit: 'Edit article', questions: (n: number) => `Questions on this article (${n})` },
  id: { edit: 'Edit artikel', questions: (n: number) => `Soal untuk artikel ini (${n})` },
  ko: { edit: '글 편집', questions: (n: number) => `이 글의 문제 (${n})` },
})

/** 從題庫打開一篇文章：讀全文、改內容，並列出連到它或掛在它下面的題目。 */
export function PassageDialog({ graph, passageId, onClose, onChange, onOpenQuestion }: {
  graph: ContentGraph
  passageId: string
  onClose: () => void
  onChange: () => Promise<void>
  onOpenQuestion: (question: Question) => void
}) {
  const m = useMessages(M)
  const [editing, setEditing] = useState(false)
  const passage = graph.content.passages.find((p) => p.id === passageId)
  if (!passage) return null
  const questions = graph.content.questions.filter((q) => shownPassageIds(q).includes(passageId))
  return (
    <Modal open onClose={onClose} title={passage.title} subtitle={languageName(passage.lang)}>
      {editing ? (
        <PassageFields
          lang={passage.lang}
          passage={passage}
          onCancel={() => setEditing(false)}
          onSaved={async () => {
            await onChange()
            setEditing(false)
          }}
        />
      ) : (
        <>
          <p className="passage-text" lang={passage.lang}>
            {passage.body}
          </p>
          <button type="button" className="ghost-button small passage-edit" onClick={() => setEditing(true)}>
            <Icon name="edit" size={14} /> {m.edit}
          </button>
        </>
      )}
      <h3>{m.questions(questions.length)}</h3>
      <ul className="passage-links">
        {questions.map((q) => (
          <li key={q.id}>
            <button type="button" className="link" lang={q.lang} onClick={() => onOpenQuestion(q)}>
              {q.prompt.replace(BLANK_PATTERN, '＿＿')}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
