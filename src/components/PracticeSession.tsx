import { useState } from 'react'
import { CORRECT_RATING, WRONG_RATING, type Exercise } from '../../shared/exercise.ts'
import type { ReviewAnchor } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { ExerciseCard } from './ExerciseCard.tsx'
import { Icon } from './Icon.tsx'

interface Props {
  exercises: Exercise[]
  /** 下次複習的基準日（使用者設定） */
  anchor: ReviewAnchor
  /** 練完（每題都答對過一次）時呼叫；用來重新載入進度 */
  onFinish: () => Promise<void>
  /** 結束畫面的按鈕 */
  finishActions: React.ReactNode
  onQuit: () => void
}

/**
 * 每集的練習：每題第一次作答的結果寫進 SRS（對 = 記得、錯 = 忘了），
 * 答錯的題目排到最後再出一次，直到全部答對。
 */
export function PracticeSession({ exercises, anchor, onFinish, finishActions, onQuit }: Props) {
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
      await api.review(ex.itemType, ex.itemId, correct ? CORRECT_RATING : WRONG_RATING, anchor)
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
        <h3>這一集練完了</h3>
        <p className="muted">
          第一次就答對 {right} / {exercises.length} 題。練過的內容會依記憶排程出現在「複習」。
        </p>
        <div className="row">{finishActions}</div>
      </div>
    )
  }

  return (
    <div className="practice">
      <div className="practice-bar">
        <button className="icon-button" aria-label="離開練習" title="離開練習" onClick={onQuit}>
          <Icon name="close" size={16} />
        </button>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${Math.round((cleared / exercises.length) * 100)}%` }} />
        </div>
        <span className="muted small tabular">
          {cleared} / {exercises.length}
        </span>
      </div>
      <PracticeItem key={`${current.itemId}:${attempt}`} exercise={current} onAnswered={answered} onNext={next} />
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}

function PracticeItem({
  exercise,
  onAnswered,
  onNext,
}: {
  exercise: Exercise
  onAnswered: (ex: Exercise, correct: boolean) => void
  onNext: (ex: Exercise, correct: boolean) => void
}) {
  const [correct, setCorrect] = useState(false)
  return (
    <ExerciseCard
      exercise={exercise}
      onAnswered={(c) => {
        setCorrect(c)
        onAnswered(exercise, c)
      }}
      onNext={() => onNext(exercise, correct)}
    />
  )
}
