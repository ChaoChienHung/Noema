import { useMemo, useState } from 'react'
import { questionExercise, questionSupportsSystemLang } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { questionVerdict } from '../../shared/practiceFeedback.ts'
import { useMessages } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { Icon } from './Icon.tsx'
import { Modal } from './Modal.tsx'
import { PracticeSession } from './PracticeSession.tsx'
import { QuestionCoach } from './QuestionCoach.tsx'
import { senseIdsOf } from '../../shared/questionLinks.ts'

const M = defineMessages({
  'zh-Hant': {
    open: (n: number) => `練習相關題目（${n}）`,
    title: (form: string) => `「${form}」的相關題目`,
    hint: '答錯會把下次複習提前；還沒到期時答對不會更新熟練度。',
    done: '相關題目練完了',
    close: '完成',
  },
  en: {
    open: (n: number) => `Practise related questions (${n})`,
    title: (form: string) => `Questions for “${form}”`,
    hint: 'A wrong answer brings the next review forward; a correct one before it is due changes nothing.',
    done: 'Related questions complete',
    close: 'Done',
  },
  id: { open: (n: number) => `Latih soal terkait (${n})`, title: (form: string) => `Soal untuk “${form}”`, hint: 'Jawaban salah memajukan ulasan berikutnya; jawaban benar sebelum jatuh tempo tidak mengubah apa pun.', done: 'Soal terkait selesai', close: 'Selesai' },
  ko: { open: (n: number) => `관련 문제 연습 (${n})`, title: (form: string) => `“${form}” 관련 문제`, hint: '틀리면 다음 복습이 앞당겨지고, 복습일 전에 맞히면 바뀌지 않습니다.', done: '관련 문제 연습 완료', close: '완료' },
})

/**
 * 單字卡上的「練習相關題目」：連到這個意思的題目，不管到期沒有都可以練。
 * 掛在文章底下的題目要讀文章才能答，不放這裡（在「閱讀」練）。
 */
export function RelatedQuestions({ graph, senseId, form, settings, onChange }: { graph: ContentGraph; senseId: string; form: string; settings: Settings; onChange: () => Promise<void> }) {
  const m = useMessages(M)
  const [open, setOpen] = useState(false)
  const questions = useMemo(
    () =>
      graph.content.questions
        .filter((q) => !q.passageId && senseIdsOf(q).includes(senseId) && questionSupportsSystemLang(q, settings.systemLang))
        // 自己寫的先練，不會先從選項看到答案
        .sort((a, b) => Number(questionVerdict(a, true) !== 'mastered') - Number(questionVerdict(b, true) !== 'mastered')),
    [graph, senseId, settings.systemLang],
  )
  if (!questions.length) return null
  const close = () => {
    if (!open) return
    setOpen(false)
    // 中途關掉也要重新載入：已作答的題目已經寫進進度
    void onChange()
  }
  return (
    <div>
      <button type="button" className="small" onClick={() => setOpen(true)}>
        <Icon name="edit" size={14} /> {m.open(questions.length)}
      </button>
      <Modal open={open} onClose={close} title={m.title(form)} subtitle={m.hint}>
        {open && (
          <PracticeSession
            exercises={questions.map((q) => questionExercise(q, { graph, systemLang: settings.systemLang }))}
            anchor={settings.reviewAnchor}
            onFinish={onChange}
            doneTitle={m.done}
            finishActions={
              <button type="button" className="primary" onClick={close}>
                {m.close}
              </button>
            }
            onQuit={close}
            coach={(ex, outcome) => {
              const question = graph.content.questions.find((q) => q.id === ex.itemId)
              return question ? <QuestionCoach graph={graph} settings={settings} question={question} userAnswer={outcome.userAnswer} correct={outcome.correct} onSaved={onChange} /> : null
            }}
          />
        )}
      </Modal>
    </div>
  )
}
