import { useEffect, useRef, useState } from 'react'
import { checkExercise, fillBlanks, type Exercise, type Response } from '../../shared/exercise.ts'
import { canSpeak, speak } from '../speech.ts'
import { Icon } from './Icon.tsx'

interface Props {
  exercise: Exercise
  /** 按下「檢查」或選了選項時呼叫一次 */
  onAnswered: (correct: boolean) => void
  /** 看完回饋，按「繼續」 */
  onNext: () => void
  busy?: boolean
}

/** 正在打字時不攔截快捷鍵。 */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName))
}

/**
 * 一題練習：選擇（點了就對答案，1–4 鍵可選）、填空與改寫（Enter 檢查）。
 * 對答案後顯示回饋與解析，再按 Enter 或「繼續」。
 */
export function ExerciseCard({ exercise, onAnswered, onNext, busy }: Props) {
  const [chosen, setChosen] = useState<string>()
  const [values, setValues] = useState<string[]>([])
  /** 多選題目前勾選的選項 */
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  const [result, setResult] = useState<boolean>()
  const firstInput = useRef<HTMLInputElement>(null)
  const nextButton = useRef<HTMLButtonElement>(null)
  const checked = result !== undefined

  useEffect(() => {
    firstInput.current?.focus()
  }, [])

  useEffect(() => {
    if (checked) nextButton.current?.focus()
  }, [checked])

  function submit(response: Response) {
    if (checked) return
    const correct = checkExercise(exercise, response)
    setResult(correct)
    onAnswered(correct)
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (exercise.kind === 'choice' && !checked && !isTyping(e.target)) {
        const option = exercise.options[Number(e.key) - 1]
        if (option !== undefined) {
          e.preventDefault()
          setChosen(option)
          const correct = checkExercise(exercise, { kind: 'choice', value: option })
          setResult(correct)
          onAnswered(correct)
        }
      }
      if (exercise.kind === 'multi' && !checked && !isTyping(e.target)) {
        const option = exercise.options[Number(e.key) - 1]
        if (option !== undefined) {
          e.preventDefault()
          setPicked((prev) => (prev.includes(option) ? prev.filter((o) => o !== option) : [...prev, option]))
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exercise, checked, onAnswered])

  const audio = exercise.kind === 'choice' ? exercise.audio : undefined
  let body: React.ReactNode
  let correctAnswer: string
  if (exercise.kind === 'choice') {
    correctAnswer = exercise.answer
    body = (
      <>
        <div className="exercise-prompt" lang={exercise.lang}>
          {exercise.prompt}
        </div>
        {exercise.cue && <p className="exercise-cue">{exercise.cue}</p>}
        <div className="options">
          {exercise.options.map((option, i) => {
            const state = !checked
              ? ''
              : option === exercise.answer
                ? 'correct'
                : option === chosen
                  ? 'wrong'
                  : 'dim'
            return (
              <button
                key={option}
                className={`option ${state}`}
                disabled={checked}
                lang={exercise.optionsInLang ? exercise.lang : undefined}
                onClick={() => {
                  setChosen(option)
                  submit({ kind: 'choice', value: option })
                }}
              >
                <kbd>{i + 1}</kbd>
                {option}
              </button>
            )
          })}
        </div>
      </>
    )
  } else if (exercise.kind === 'multi') {
    correctAnswer = exercise.answers.join('、')
    body = (
      <form
        className="exercise-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (picked.length) submit({ kind: 'multi', values: picked })
        }}
      >
        <div className="exercise-prompt" lang={exercise.lang}>
          {exercise.prompt}
        </div>
        <div className="options" role="group" aria-label="可複選">
          {exercise.options.map((option, i) => {
            const isPicked = picked.includes(option)
            const isAnswer = exercise.answers.includes(option)
            const state = !checked
              ? isPicked
                ? 'selected'
                : ''
              : isAnswer
                ? isPicked
                  ? 'correct'
                  : 'missed'
                : isPicked
                  ? 'wrong'
                  : 'dim'
            return (
              <button
                key={option}
                type="button"
                role="checkbox"
                aria-checked={isPicked}
                className={`option ${state}`}
                disabled={checked}
                lang={exercise.optionsInLang ? exercise.lang : undefined}
                onClick={() => setPicked((prev) => (prev.includes(option) ? prev.filter((o) => o !== option) : [...prev, option]))}
              >
                <kbd>{i + 1}</kbd>
                {option}
              </button>
            )
          })}
        </div>
        {!checked && (
          <button className="primary check" type="submit" disabled={!picked.length}>
            檢查 <kbd>Enter</kbd>
          </button>
        )}
      </form>
    )
  } else if (exercise.kind === 'blank') {
    correctAnswer = fillBlanks(exercise.segments, exercise.blanks)
    body = (
      <form
        className="exercise-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit({ kind: 'blank', values })
        }}
      >
        {exercise.cue && <p className="exercise-cue">{exercise.cue}</p>}
        <p className="exercise-sentence" lang={exercise.lang}>
          {exercise.segments.map((seg, i) =>
            typeof seg === 'string' ? (
              <span key={i}>{seg}</span>
            ) : (
              <input
                key={i}
                ref={seg.blank === 0 ? firstInput : undefined}
                className="blank-input"
                aria-label={`第 ${seg.blank + 1} 格`}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                readOnly={checked}
                size={Math.max(4, exercise.blanks[seg.blank][0].length + 1)}
                value={values[seg.blank] ?? ''}
                onChange={(e) => {
                  const next = [...values]
                  next[seg.blank] = e.target.value
                  setValues(next)
                }}
              />
            ),
          )}
        </p>
        {!checked && (
          <button className="primary check" type="submit">
            檢查 <kbd>Enter</kbd>
          </button>
        )}
      </form>
    )
  } else {
    correctAnswer = exercise.accepted[0]
    body = (
      <form
        className="exercise-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit({ kind: 'write', value: text })
        }}
      >
        <div className="exercise-prompt sentence" lang={exercise.lang}>
          {exercise.prompt}
        </div>
        <input
          ref={firstInput}
          className="write-input"
          lang={exercise.lang}
          placeholder="寫出改好的句子"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          readOnly={checked}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {!checked && (
          <button className="primary check" type="submit">
            檢查 <kbd>Enter</kbd>
          </button>
        )}
      </form>
    )
  }

  return (
    <article className={checked ? `exercise checked ${result ? 'is-correct' : 'is-wrong'}` : 'exercise'}>
      <div className="exercise-head">
        <p className="exercise-instruction">{exercise.instruction}</p>
        {canSpeak() && audio && (
          <button className="icon-button" aria-label={`播放 ${audio}`} title="播放" onClick={() => speak(audio, exercise.lang)}>
            <Icon name="volume" size={16} />
          </button>
        )}
      </div>
      {body}
      {checked && (
        <div className="feedback" role="status">
          <p className="feedback-title">
            <Icon name={result ? 'check' : 'close'} size={16} />
            {result ? '答對了' : '再想想'}
          </p>
          {!result && (
            <p>
              正確答案：
              <strong lang={exercise.lang}>{correctAnswer}</strong>
            </p>
          )}
          {exercise.explanation && <p className="muted">{exercise.explanation}</p>}
          <button ref={nextButton} className="primary next" disabled={busy} onClick={onNext}>
            繼續 <kbd>Enter</kbd>
          </button>
        </div>
      )}
    </article>
  )
}
