import { useEffect, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { EXCHANGE_VERSION, type Question } from '../../shared/model.ts'
import { applyQuestionEdit, draftFromQuestion } from '../../shared/questionEdit.ts'
import { api } from '../api.ts'
import { useMessages } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { Icon } from './Icon.tsx'
import { QuestionForm } from './QuestionForm.tsx'

const M = defineMessages({
  'zh-Hant': {
    title: '編輯題目',
    close: '關閉',
    save: '儲存變更',
    saving: '儲存中…',
  },
  en: {
    title: 'Edit question',
    close: 'Close',
    save: 'Save changes',
    saving: 'Saving…',
  },
  id: { title: 'Edit soal', close: 'Tutup', save: 'Simpan perubahan', saving: 'Menyimpan…' },
  ko: { title: '문제 편집', close: '닫기', save: '변경 사항 저장', saving: '저장 중…' },
})

interface Props {
  question: Question
  graph: ContentGraph
  settings: Settings
  onClose: () => void
  onSaved: () => Promise<void>
}

/** 題庫編輯題目視窗：共用 QuestionForm，修改後透過 /api/import（單一寫入入口）覆蓋原題目。 */
export function QuestionEditor({ question, graph, settings, onClose, onSaved }: Props) {
  const m = useMessages(M)
  const [formState, setFormState] = useState({ busy: false, previewOpen: false })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !formState.busy && !formState.previewOpen) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [formState, onClose])

  async function save(updated: Question) {
    await api.importContent(
      { format: 'noema', version: EXCHANGE_VERSION, questions: [updated] },
      { resolutions: { [`questions:${updated.id}`]: 'incoming' } },
    )
    await onSaved()
    onClose()
  }

  return (
    <div className="modal-backdrop help-backdrop" onClick={() => !formState.busy && onClose()}>
      <div className="modal qbank-add-modal" role="dialog" aria-modal="true" aria-label={m.title} onClick={(e) => e.stopPropagation()}>
        <header className="settings-modal-head">
          <div className="settings-modal-title">
            <span className="help-head-icon">
              <Icon name="edit" size={18} />
            </span>
            <h2>{m.title}</h2>
            <span className="badge">{languageName(question.lang)}</span>
          </div>
          <button type="button" className="icon-button" aria-label={m.close} disabled={formState.busy} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="qbank-add-body">
          <QuestionForm
            lang={question.lang}
            graph={graph}
            settings={settings}
            initialDraft={draftFromQuestion(question, settings.systemLang)}
            build={(draft) => applyQuestionEdit(question, draft, settings.systemLang)}
            onSubmit={save}
            submitLabel={m.save}
            submittingLabel={m.saving}
            onCancel={onClose}
            onStateChange={setFormState}
            onContentChange={onSaved}
          />
        </div>
      </div>
    </div>
  )
}
