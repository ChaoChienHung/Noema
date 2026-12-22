import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { questionExercise } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import type { Question } from '../../shared/model.ts'
import { useMessages } from '../i18n.ts'
import { ExerciseCard } from './ExerciseCard.tsx'
import { Icon } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': {
    title: '預覽題目',
    note: '和練習、複習時看到的一樣，可以試著作答；不會記錄成績或進度。',
    close: '關閉',
    again: '再試一次',
  },
  en: {
    title: 'Preview question',
    note: 'Exactly as it appears in practice and review. Try answering; nothing is recorded.',
    close: 'Close',
    again: 'Try again',
  },
  id: { title: 'Pratinjau soal', note: 'Tampil seperti dalam latihan dan ulasan. Jawaban tidak disimpan.', close: 'Tutup', again: 'Coba lagi' },
  ko: { title: '문제 미리보기', note: '연습과 복습에서 보이는 모습입니다. 답변은 기록되지 않습니다.', close: '닫기', again: '다시 시도' },
})

interface Props {
  question: Question
  graph: ContentGraph
  systemLang: string
  onClose: () => void
}

/** 題目預覽：用練習時的 ExerciseCard 呈現完整的卡（作答說明、線索、提示、回饋與解析），不寫入任何東西。 */
export function QuestionPreview({ question, graph, systemLang, onClose }: Props) {
  const m = useMessages(M)
  const [round, setRound] = useState(0)
  const exercise = useMemo(() => questionExercise(question, { graph, systemLang }), [question, graph, systemLang])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    // 預覽可能開在其他視窗或表單裡：用 portal 避開巢狀 <form>；React 事件仍會沿元件樹冒泡，
    // 所以點擊與送出都不往外傳（不然會關掉外層視窗、或觸發外層表單的「加入清單」）
    <div
      className="modal-backdrop help-backdrop question-preview-backdrop"
      onSubmit={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="modal qbank-add-modal" role="dialog" aria-modal="true" aria-label={m.title} onClick={(e) => e.stopPropagation()}>
        <header className="settings-modal-head">
          <div className="settings-modal-title">
            <span className="help-head-icon">
              <Icon name="eye" size={18} />
            </span>
            <h2>{m.title}</h2>
          </div>
          <div className="row">
            <button type="button" className="ghost-button small" onClick={() => setRound((r) => r + 1)}>
              {m.again}
            </button>
            <button type="button" className="icon-button" aria-label={m.close} onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>
        <div className="qbank-add-body">
          <p className="muted small question-preview-note">{m.note}</p>
          <ExerciseCard key={round} exercise={exercise} onAnswered={() => {}} onNext={() => setRound((r) => r + 1)} />
        </div>
      </div>
    </div>,
    document.body,
  )
}
