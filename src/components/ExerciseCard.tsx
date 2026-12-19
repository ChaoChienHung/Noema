import { useEffect, useId, useRef, useState } from 'react'
import { blankSpellingHint, checkExercise, fillBlanks, isSentencePrompt, responseText, type Exercise, type Response } from '../../shared/exercise.ts'
import { canSpeak, speak } from '../speech.ts'
import { ChunkBuilder } from './ChunkBuilder.tsx'
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    multi: '可複選',
    blank: (n: number) => `第 ${n} 格`,
    rewrite: '寫出改好的句子',
    right: '答對了',
    wrong: '再想想',
    answer: '正確答案：',
    next: '繼續',
    hint: '提示',
    play: (text: string) => `播放 ${text}`,
    playTitle: '播放',
    check: '檢查',
  },
  en: {
    multi: 'Choose all that apply',
    blank: (n: number) => `Blank ${n}`,
    rewrite: 'Write the corrected sentence',
    right: 'Correct',
    wrong: 'Not quite',
    answer: 'Answer: ',
    next: 'Continue',
    hint: 'Hint',
    play: (text: string) => `Play ${text}`,
    playTitle: 'Play',
    check: 'Check',
  },
})

interface Props {
  exercise: Exercise
  /** 按下「檢查」或選了選項時呼叫一次 */
  onAnswered: (correct: boolean) => void
  /** 看完回饋，按「繼續」 */
  onNext: () => void
  busy?: boolean
  /** 對完答案後放在回饋裡的東西（例：AI 解析、出類似題的按鈕）；userAnswer 是作答寫成一行 */
  coach?: (outcome: { correct: boolean; userAnswer: string }) => React.ReactNode
}

/** 正在打字時不攔截快捷鍵。 */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName))
}

/**
 * 一題練習：選擇（點了就對答案，1–4 鍵可選）、填空與改寫（Enter 檢查）。
 * 對答案後顯示回饋與解析，再按 Enter 或「繼續」。
 */
export function ExerciseCard({ exercise, onAnswered, onNext, busy, coach }: Props) {
  const m = useMessages(M)
  const [chosen, setChosen] = useState<string>()
  const [values, setValues] = useState<string[]>([])
  /** 多選題目前勾選的選項 */
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  /** 提示：作答前按了才顯示；對完答案不再補上 */
  const [showHint, setShowHint] = useState(false)
  const formId = useId()
  /** 要按「檢查」的題型（填空、改寫、多選）；選擇題點選項就對答案 */
  let needsCheck = false
  const [result, setResult] = useState<boolean>()
  const [userAnswer, setUserAnswer] = useState('')
  const firstInput = useRef<HTMLInputElement>(null)
  const nextButton = useRef<HTMLButtonElement>(null)
  const checked = result !== undefined

  useEffect(() => {
    firstInput.current?.focus()
  }, [])

  useEffect(() => {
    if (checked && !busy) nextButton.current?.focus()
  }, [checked, busy])

  function submit(response: Response) {
    if (checked) return
    const correct = checkExercise(exercise, response)
    setUserAnswer(responseText(exercise, response))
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
          setUserAnswer(option)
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
        <div className={promptClass(exercise.prompt)} lang={exercise.lang}>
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
    needsCheck = true
    body = (
      <form
        id={formId}
        className="exercise-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (picked.length) submit({ kind: 'multi', values: picked })
        }}
      >
        <div className={promptClass(exercise.prompt)} lang={exercise.lang}>
          {exercise.prompt}
        </div>
        <div className="options" role="group" aria-label={m.multi}>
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
      </form>
    )
  } else if (exercise.kind === 'blank') {
    correctAnswer = fillBlanks(exercise.segments, exercise.blanks)
    needsCheck = true
    body = (
      <form
        id={formId}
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
                aria-label={m.blank(seg.blank + 1)}
                placeholder={blankSpellingHint(exercise.blanks[seg.blank])}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                readOnly={checked}
                size={Math.max(4, exercise.blanks[seg.blank][0].length + 1, (blankSpellingHint(exercise.blanks[seg.blank])?.length ?? 0) + 1)}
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
      </form>
    )
  } else {
    correctAnswer = exercise.accepted[0]
    needsCheck = true
    body = (
      <form
        id={formId}
        className="exercise-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit({ kind: 'write', value: text })
        }}
      >
        <div className="exercise-prompt sentence" lang={exercise.lang}>
          {exercise.prompt}
        </div>
        {exercise.chunks ? (
          <ChunkBuilder key={exercise.itemId} chunks={exercise.chunks} lang={exercise.lang} disabled={checked} onChange={setText} />
        ) : (
          <input
            ref={firstInput}
            className="write-input"
            lang={exercise.lang}
            placeholder={m.rewrite}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            readOnly={checked}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </form>
    )
  }

  /** 回饋的內容（對完答案就不再顯示提示） */
  function feedbackBody(correct: boolean, live: boolean) {
    return (
      <>
        <p className="feedback-title">
          <Icon name={correct ? 'check' : 'close'} size={16} />
          {correct ? m.right : m.wrong}
        </p>
        {!correct && (
          <p>
            {m.answer}
            <strong lang={exercise.lang}>{correctAnswer}</strong>
          </p>
        )}
        {exercise.explanation && <p className="muted">{exercise.explanation}</p>}
        {coach &&
          (live ? (
            coach({ correct, userAnswer })
          ) : (
            // 佔位：和真的按鈕列一樣高，對完答案時卡片不會變大
            <div className="coach-actions">
              <button type="button" className="small" tabIndex={-1}>
                &nbsp;
              </button>
            </div>
          ))}
        <button ref={live ? nextButton : undefined} className="primary next" disabled={busy || !live} onClick={onNext} tabIndex={live ? 0 : -1}>
          {m.next} <kbd>Enter</kbd>
        </button>
      </>
    )
  }

  return (
    <article className={checked ? `exercise checked ${result ? 'is-correct' : 'is-wrong'}` : 'exercise'}>
      <div className="exercise-head">
        <p className="exercise-instruction">{exercise.instruction}</p>
        {exercise.hint && !checked && (
          <button type="button" className="link small exercise-hint-toggle" aria-expanded={showHint} onClick={() => setShowHint((shown) => !shown)}>
            {m.hint}
          </button>
        )}
        {canSpeak() && audio && (
          <button className="icon-button" aria-label={m.play(audio)} title={m.playTitle} onClick={() => speak(audio, exercise.lang)}>
            <Icon name="volume" size={16} />
          </button>
        )}
      </div>
      {body}
      {/*
        卡片一開始就是對完答案的大小：看不見的「答錯」版回饋（最長的那種）佔住位置，
        「檢查」和對完的回饋疊在同一格，所以按下檢查時卡片不會變大。
      */}
      <div className="exercise-foot">
        <div className="feedback reserve" aria-hidden inert>
          {feedbackBody(false, false)}
        </div>
        {!checked && (needsCheck || (exercise.hint && showHint)) && (
          // 作答前提示在「檢查」上方；對完答案時回饋蓋在同一個位置。
          <div className="exercise-foot-live">
            {exercise.hint && (needsCheck || showHint) && (
              <p className={`exercise-hint${showHint ? '' : ' hint-reserve'}`} aria-hidden={!showHint || undefined}>
                {exercise.hint}
              </p>
            )}
            {needsCheck && (
              <button className="primary check" type="submit" form={formId} disabled={exercise.kind === 'multi' && !picked.length}>
                {m.check} <kbd>Enter</kbd>
              </button>
            )}
          </div>
        )}
        {checked && (
          <div className="feedback" role="status">
            {feedbackBody(!!result, true)}
          </div>
        )}
      </div>
    </article>
  )
}

/** 單一字母或短詞用大字；句子（有空白或較長）用句子的字級，和上面的說明比例才不會差太多。 */
function promptClass(prompt: string): string {
  return isSentencePrompt(prompt) ? 'exercise-prompt sentence' : 'exercise-prompt'
}
