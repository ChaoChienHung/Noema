import { useState } from 'react'
import { CORRECT_GRADE, WRONG_GRADE, type Exercise } from '../../shared/exercise.ts'
import type { ReviewAnchor } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { ExerciseCard } from './ExerciseCard.tsx'
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    done: '這一集練完了',
    score: (right: number, total: number) => `第一次就答對 ${right} / ${total} 題。練過的內容會依記憶排程出現在「複習」。`,
    quit: '離開練習',
  },
  en: {
    done: 'Episode complete',
    score: (right: number, total: number) => `${right} / ${total} right on the first try. What you practiced comes back in Review on its memory schedule.`,
    quit: 'Leave practice',
  },
  id: { done: 'Episode selesai', score: (right: number, total: number) => `${right} / ${total} benar pada percobaan pertama. Latihan akan muncul kembali sesuai jadwal ulasan.`, quit: 'Keluar dari latihan' },
  ko: { done: '에피소드 완료', score: (right: number, total: number) => `첫 시도 정답 ${right} / ${total}개. 연습한 항목은 복습 일정에 따라 다시 나타납니다.`, quit: '연습 나가기' },
})

interface Props {
  exercises: Exercise[]
  /** 下次複習的基準日（使用者設定） */
  anchor: ReviewAnchor
  /** 練完（每題都答對過一次）時呼叫；用來重新載入進度 */
  onFinish: () => Promise<void>
  /** 結束畫面的按鈕 */
  finishActions: React.ReactNode
  /** 結束畫面的標題；沒給就是「這一集練完了」 */
  doneTitle?: string
  onQuit: () => void
  /** 題目對完答案後的 AI 解析／類似題按鈕（字母題不給） */
  coach?: (exercise: Exercise, outcome: { correct: boolean; userAnswer: string }) => React.ReactNode
}

/**
 * 每集的練習與單字的相關題目：每題第一次作答的結果寫進 SRS（對 = 記得、錯 = 忘了；還沒到期又答對的不更新），
 * 答錯的題目排到最後再出一次，直到全部答對。
 */
export function PracticeSession({ exercises, anchor, onFinish, finishActions, doneTitle, onQuit, coach }: Props) {
  const m = useMessages(M)
  const [queue, setQueue] = useState(exercises)
  const [attempt, setAttempt] = useState(0)
  const [firstTry, setFirstTry] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string>()
  const [finished, setFinished] = useState(false)
  const current = queue[0]
  const cleared = exercises.length - new Set(queue.map((e) => e.itemId)).size

  async function answered(ex: Exercise, correct: boolean) {
    if (ex.itemId in firstTry) return
    setFirstTry((prev) => ({ ...prev, [ex.itemId]: correct }))
    try {
      await api.review(ex.itemType, ex.itemId, correct ? CORRECT_GRADE : WRONG_GRADE, anchor)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    }
  }

  async function next(ex: Exercise, correct: boolean) {
    const rest = queue.slice(1)
    const nextQueue = correct ? rest : [...rest, ex]
    setQueue(nextQueue)
    setAttempt((a) => a + 1)
    if (!nextQueue.length) {
      setFinished(true)
      await onFinish()
    }
  }

  if (finished || !current) {
    const right = Object.values(firstTry).filter(Boolean).length
    return (
      <div className="practice-done">
        <span className="empty-icon">
          <Icon name="check" size={28} />
        </span>
        <h3>{doneTitle ?? m.done}</h3>
        <p className="muted">
          {m.score(right, exercises.length)}
        </p>
        <div className="row">{finishActions}</div>
      </div>
    )
  }

  return (
    <div className="practice">
      <div className="practice-bar">
        <button className="icon-button" aria-label={m.quit} title={m.quit} onClick={onQuit}>
          <Icon name="close" size={16} />
        </button>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${Math.round((cleared / exercises.length) * 100)}%` }} />
        </div>
        <span className="muted small tabular">
          {cleared} / {exercises.length}
        </span>
      </div>
      <PracticeItem key={`${current.itemId}:${attempt}`} exercise={current} onAnswered={answered} onNext={next} coach={coach} />
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}

function PracticeItem({
  exercise,
  onAnswered,
  onNext,
  coach,
}: {
  exercise: Exercise
  onAnswered: (ex: Exercise, correct: boolean) => void
  onNext: (ex: Exercise, correct: boolean) => void
  coach?: Props['coach']
}) {
  const [correct, setCorrect] = useState(false)
  return (
    <ExerciseCard
      showId
      exercise={exercise}
      onAnswered={(c) => {
        setCorrect(c)
        onAnswered(exercise, c)
      }}
      onNext={() => onNext(exercise, correct)}
      coach={coach && exercise.itemType === 'question' ? (outcome) => coach(exercise, outcome) : undefined}
    />
  )
}
