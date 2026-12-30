import { useMemo, useState } from 'react'
import { checkBlanks, checkExercise, fillBlanks, questionExercise, responseText, seededShuffle, type Exercise, type Response } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import type { Passage, Question } from '../../shared/model.ts'
import { isCloze } from '../../shared/readingBridge.ts'
import { blankSenseResults, questionChanges } from '../../shared/practiceFeedback.ts'
import { api, ApiError } from '../api.ts'
import { useMessages } from '../i18n.ts'
import type { Settings } from '../settings.ts'
import { ChoiceOptions } from './ChoiceOptions.tsx'
import { ChunkBuilder } from './ChunkBuilder.tsx'
import { CopyId } from './CopyId.tsx'
import { Icon } from './Icon.tsx'
import { QuestionCoach } from './QuestionCoach.tsx'
import { senseIdsOf } from '../../shared/questionLinks.ts'

/** 一組練習：閱讀測驗、克漏字有文章；句子重組與類似題沒有 */
export interface QuestionSet {
  passage?: Passage
  questions: Question[]
}

export interface SetScore {
  correct: number
  total: number
}

const M = defineMessages({
  'zh-Hant': {
    back: '返回',
    score: (c: number, t: number) => `本次成績：${c} / ${t}`,
    ephemeralTag: '即時練習（尚未儲存）',
    noQuestions: '這篇文章目前還沒有符合目前系統語言的題目。',
    nth: (n: number, instruction: string) => `第 ${n} 題 · ${instruction}`,
    multi: '可複選',
    hint: '額外提示',
    pool: '詞庫：點一個詞填進空格',
    blank: (q: number, b: number) => `第 ${q} 題第 ${b} 格`,
    write: '寫出答案',
    right: '答對了',
    wrong: '再看看題目細節',
    answer: '正確答案：',
    grading: '批改並記錄中…',
    submit: (n: number) => `交卷（共 ${n} 題）`,
    again: '再做一次',
    report: '練習報告',
    masteryUpdated: (n: number) => `已依作答結果更新 ${n} 張卡的熟練度（閱讀）`,
    masteryWaiting: '連到的單字還沒到下次複習日，答對不更新熟練度。',
    reportLine: (c: number, t: number) => `答對 ${c} 題，共 ${t} 題（${t ? Math.round((c / t) * 100) : 0}%）`,
    reportMissed: '答錯的題目：',
    saveHead: '要存哪些題目？',
    saveHint: '勾選要存進題庫的題目，之後可以在題庫再練；文章跟著題目一起存。不存就直接離開。',
    saveHintNoPassage: '勾選要存進題庫的題目，之後可以在題庫再練。不存就直接離開。',
    selectAll: '全選',
    selectNone: '全部清除',
    saveSelected: (n: number) => `存選取的 ${n} 題`,
    saving: '儲存中…',
    saved: '已存',
    savedCount: (n: number) => `已存 ${n} 題進題庫。`,
    discardBack: '不存，返回',
    done: '完成',
    correctMark: '答對',
    wrongMark: '答錯',
  },
  en: {
    back: 'Back',
    score: (c: number, t: number) => `Score: ${c} / ${t}`,
    ephemeralTag: 'Instant practice (unsaved)',
    noQuestions: 'This passage has no questions for the current system language yet.',
    nth: (n: number, instruction: string) => `Question ${n} · ${instruction}`,
    multi: 'Choose all that apply',
    hint: 'Extra hint',
    pool: 'Word bank: tap a word to fill a blank',
    blank: (q: number, b: number) => `Question ${q}, blank ${b}`,
    write: 'Write your answer',
    right: 'Correct',
    wrong: 'Look at the details again',
    answer: 'Answer: ',
    grading: 'Grading and saving…',
    submit: (n: number) => `Submit (${n} question${n === 1 ? '' : 's'})`,
    again: 'Try again',
    report: 'Report',
    masteryUpdated: (n: number) => `Updated reading mastery for ${n} card${n === 1 ? '' : 's'} from your answers`,
    masteryWaiting: 'The linked words are not due yet, so correct answers leave their mastery unchanged.',
    reportLine: (c: number, t: number) => `${c} of ${t} correct (${t ? Math.round((c / t) * 100) : 0}%)`,
    reportMissed: 'Missed: ',
    saveHead: 'Which questions to save?',
    saveHint: "Tick the questions to keep in your bank to practise again later; the passage is saved with them. To keep none, just leave.",
    saveHintNoPassage: "Tick the questions to keep in your bank to practise again later. To keep none, just leave.",
    selectAll: 'Select all',
    selectNone: 'Clear',
    saveSelected: (n: number) => `Save ${n} selected`,
    saving: 'Saving…',
    saved: 'Saved',
    savedCount: (n: number) => `Saved ${n} question${n === 1 ? '' : 's'} to the bank.`,
    discardBack: 'Discard & go back',
    done: 'Done',
    correctMark: 'Correct',
    wrongMark: 'Wrong',
  },
  id: { back: 'Kembali', score: (c: number, t: number) => `Nilai: ${c} / ${t}`, ephemeralTag: 'Latihan instan (belum disimpan)', noQuestions: 'Bacaan ini belum memiliki soal untuk bahasa sistem saat ini.', nth: (n: number, instruction: string) => `Soal ${n} · ${instruction}`, multi: 'Pilih semua jawaban yang sesuai', hint: 'Petunjuk tambahan', pool: 'Bank kata: ketuk kata untuk mengisi bagian kosong', blank: (q: number, b: number) => `Soal ${q}, bagian kosong ${b}`, write: 'Tulis jawaban', right: 'Benar', wrong: 'Periksa kembali soal', answer: 'Jawaban: ', grading: 'Menilai dan menyimpan…', submit: (n: number) => `Kumpulkan (${n} soal)`, again: 'Coba lagi', report: 'Laporan', masteryUpdated: (n: number) => `Penguasaan membaca ${n} kartu diperbarui berdasarkan jawaban`, masteryWaiting: 'Kata terkait belum jatuh tempo, jadi jawaban benar tidak mengubah penguasaannya.', reportLine: (c: number, t: number) => `${c} dari ${t} benar (${t ? Math.round((c / t) * 100) : 0}%)`, reportMissed: 'Jawaban salah: ', saveHead: 'Soal mana yang ingin disimpan?', saveHint: 'Pilih soal untuk disimpan; bacaan ikut disimpan. Untuk tidak menyimpan, kembali saja.', saveHintNoPassage: 'Pilih soal untuk disimpan. Untuk tidak menyimpan, kembali saja.', selectAll: 'Pilih semua', selectNone: 'Hapus pilihan', saveSelected: (n: number) => `Simpan ${n} soal terpilih`, saving: 'Menyimpan…', saved: 'Tersimpan', savedCount: (n: number) => `${n} soal disimpan.`, discardBack: 'Jangan simpan dan kembali', done: 'Selesai', correctMark: 'Benar', wrongMark: 'Salah' },
  ko: { back: '뒤로', score: (c: number, t: number) => `점수: ${c} / ${t}`, ephemeralTag: '즉시 연습 (저장 전)', noQuestions: '현재 시스템 언어에 맞는 문제가 없습니다.', nth: (n: number, instruction: string) => `${n}번 문제 · ${instruction}`, multi: '해당하는 답을 모두 선택하세요', hint: '추가 힌트', pool: '단어 목록: 단어를 눌러 빈칸을 채우세요', blank: (q: number, b: number) => `${q}번 문제 ${b}번째 빈칸`, write: '답을 입력하세요', right: '정답입니다', wrong: '문제의 세부 사항을 다시 확인하세요', answer: '정답: ', grading: '채점하고 기록하는 중…', submit: (n: number) => `제출 (${n}문제)`, again: '다시 풀기', report: '연습 결과', masteryUpdated: (n: number) => `답변에 따라 카드 ${n}장의 읽기 숙련도를 갱신했습니다`, masteryWaiting: '연결된 단어의 복습일이 아직 되지 않아 정답이어도 숙련도가 바뀌지 않습니다.', reportLine: (c: number, t: number) => `${t}문제 중 ${c}개 정답 (${t ? Math.round((c / t) * 100) : 0}%)`, reportMissed: '틀린 문제: ', saveHead: '어떤 문제를 저장할까요?', saveHint: '저장할 문제를 선택하세요. 지문도 함께 저장됩니다. 저장하지 않으려면 돌아가세요.', saveHintNoPassage: '저장할 문제를 선택하세요. 저장하지 않으려면 돌아가세요.', selectAll: '모두 선택', selectNone: '선택 지우기', saveSelected: (n: number) => `선택한 ${n}문제 저장`, saving: '저장 중…', saved: '저장됨', savedCount: (n: number) => `문제 ${n}개를 저장했습니다.`, discardBack: '저장하지 않고 돌아가기', done: '완료', correctMark: '정답', wrongMark: '오답' },
})

interface GradedQuestion {
  question: Question
  exercise: Exercise
  correct: boolean
  correctAnswer: string
  /** 作答寫成一行（給 AI 解析與類似題） */
  userAnswer: string
  /** 好幾格的填空：每個意思各自的對錯 */
  senses?: { senseId: string; correct: boolean }[]
}

/** 題目在選擇清單裡的一行：填空題把空格換成 ＿＿ */
const questionPreview = (q: Question) => q.prompt.replace(/\{\{[^{}]+\}\}/g, '＿＿')

interface Props {
  set: QuestionSet
  graph: ContentGraph
  settings: Settings
  /** 標題（沒有文章時用） */
  title: string
  /** 即時練習：題目還沒存。交卷後列出題目，讓使用者勾選要存哪些 */
  ephemeral?: boolean
  onBack: () => void
  /** 存選取的題目（有文章時連同文章）：一律走 /api/import */
  onSaveSelected: (set: QuestionSet) => Promise<void>
  /** 記錄這次的成績：題庫練習每次交卷時；即時練習在第一次存題之後（沒存就不記） */
  onRecord?: (score: SetScore) => Promise<void>
  /** 存了題目或類似題後重新載入內容 */
  onSaved: () => Promise<void>
}

/**
 * 一組題目一起作答、一起計分（閱讀測驗、克漏字、句子重組、類似題共用）。
 * 交卷後每題可以請 AI 解析或出類似題；即時練習交卷後列出題目，使用者勾選要存哪些進題庫。
 */
export function QuestionSetRunner({ set, graph, settings, title, ephemeral = false, onBack, onSaveSelected, onRecord, onSaved }: Props) {
  const m = useMessages(M)
  const { passage, questions } = set
  const exercises = useMemo(
    () => questions.map((q) => ({ question: q, exercise: questionExercise(q, { graph, systemLang: settings.systemLang }) })),
    [questions, graph, settings.systemLang],
  )
  const [shownHints, setShownHints] = useState<ReadonlySet<string>>(() => new Set())
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [blanks, setBlanks] = useState<Record<string, string[]>>({})
  const [multis, setMultis] = useState<Record<string, string[]>>({})
  const [writes, setWrites] = useState<Record<string, string>>({})
  const [graded, setGraded] = useState<GradedQuestion[]>()
  /** 即時練習：勾選要存的題目（預設全選）與已經存的題目 */
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(questions.map((q) => q.id)))
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(() => new Set(ephemeral ? [] : questions.map((q) => q.id)))
  const [recorded, setRecorded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** 克漏字：詞庫的詞填進哪一格（最後點到的格子，或下一個空格） */
  const [focusBlank, setFocusBlank] = useState<Record<string, number>>({})
  /** 重做時換 key，讓詞塊清空 */
  const [round, setRound] = useState(0)
  /** 這一組作答更新了幾張卡的熟練度（閱讀）；同一組重做不再算一次（作者 2026-12-19） */
  const [masteryUpdated, setMasteryUpdated] = useState<number>()

  const anySaved = savedIds.size > 0
  const allSaved = questions.every((q) => savedIds.has(q.id))
  const toSave = questions.filter((q) => selected.has(q.id) && !savedIds.has(q.id))
  const score = graded ? { correct: graded.filter((r) => r.correct).length, total: graded.length } : undefined

  const fail = (err: unknown) => setError(err instanceof ApiError ? err.message : String(err))

  async function submitSet() {
    if (busy || exercises.length === 0) return
    const results: GradedQuestion[] = exercises.map(({ question, exercise }) => {
      let response: Response
      let correctAnswer: string
      if (exercise.kind === 'choice') {
        response = { kind: 'choice', value: choices[question.id] ?? '' }
        correctAnswer = exercise.answer
      } else if (exercise.kind === 'multi') {
        response = { kind: 'multi', values: multis[question.id] ?? [] }
        correctAnswer = exercise.answers.join('、')
      } else if (exercise.kind === 'blank') {
        response = { kind: 'blank', values: blanks[question.id] ?? [] }
        correctAnswer = fillBlanks(exercise.segments, exercise.blanks)
      } else {
        response = { kind: 'write', value: writes[question.id] ?? '' }
        correctAnswer = exercise.accepted[0] ?? ''
      }
      const linked = senseIdsOf(question).flatMap((senseId) => {
        const word = graph.word(senseId)
        return word ? [{ senseId, form: word.lexeme.form }] : []
      })
      const correct = checkExercise(exercise, response)
      const senses =
        exercise.kind === 'blank' && response.kind === 'blank' && exercise.blanks.length > 1
          ? blankSenseResults(linked, exercise.blanks, checkBlanks(exercise.blanks, response.values))
          : linked.map(({ senseId }) => ({ senseId, correct }))
      return { question, exercise, correct, correctAnswer, userAnswer: responseText(exercise, response), senses }
    })
    setGraded(results)
    setRecorded(false)
    // 作答結果回饋到題目連到的卡（只算第一次作答；還沒存的即時練習題也算，因為卡是真的）
    if (masteryUpdated === undefined) {
      const changes = questionChanges(results)
      if (changes.length) {
        try {
          const { updated } = await api.applyPractice(changes)
          setMasteryUpdated(updated)
          await onSaved()
        } catch (err) {
          fail(err)
        }
      } else setMasteryUpdated(0)
    }
    // 即時練習還沒存的題目不記成績（存題時才記）
    if ((ephemeral && !allSaved) || !onRecord) return
    setBusy(true)
    setError(undefined)
    try {
      await onRecord({ correct: results.filter((r) => r.correct).length, total: results.length })
      setRecorded(true)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function saveSelected() {
    if (busy || !toSave.length) return
    setBusy(true)
    setError(undefined)
    try {
      // 文章跟著第一次存的題目一起存；之後再存的題目已經接得上它
      await onSaveSelected({ passage: anySaved ? undefined : passage, questions: toSave })
      setSavedIds((prev) => new Set([...prev, ...toSave.map((q) => q.id)]))
      if (score && onRecord && !recorded) {
        await onRecord(score)
        setRecorded(true)
      }
      await onSaved()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setShownHints(new Set())
    setChoices({})
    setBlanks({})
    setMultis({})
    setWrites({})
    setGraded(undefined)
    setError(undefined)
    setRound((r) => r + 1)
  }

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const lang = passage?.lang ?? questions[0]?.lang ?? ''

  return (
    <section className="reading-runner">
      <div className="row spread">
        <button onClick={onBack}>
          <Icon name="back" size={16} />
          {m.back}
        </button>
        {score && <span className="pill tabular">{m.score(score.correct, score.total)}</span>}
      </div>

      {passage && !isCloze(passage) ? (
        <article className="panel passage-article">
          <p className="card-kicker">
            {languageName(passage.lang)}
            {!allSaved ? ` · ${m.ephemeralTag}` : ''}
          </p>
          <h2 lang={passage.lang}>{passage.title}</h2>
          <div className="passage-body" lang={passage.lang}>
            {passage.body.split(/\n+/).map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
        </article>
      ) : (
        <div>
          <p className="card-kicker">
            {languageName(lang)}
            {!allSaved ? ` · ${m.ephemeralTag}` : ''}
          </p>
          <h2 lang={passage?.lang}>{passage?.title ?? title}</h2>
        </div>
      )}

      {graded && score && (
        <div className="panel reading-report" role="status">
          <h3>{m.report}</h3>
          <p className="reading-report-score tabular">{m.reportLine(score.correct, score.total)}</p>
          {!!masteryUpdated && <p className="muted small">{m.masteryUpdated(masteryUpdated)}</p>}
          {masteryUpdated === 0 && graded.some((g) => g.senses?.length) && <p className="muted small">{m.masteryWaiting}</p>}
          {score.correct < score.total && (
            <p className="muted small">
              {m.reportMissed}
              {graded.flatMap((g, i) => (g.correct ? [] : [`#${i + 1}`])).join('、')}
            </p>
          )}
        </div>
      )}

      {exercises.length === 0 ? (
        <div className="panel">
          <p className="muted">{m.noQuestions}</p>
        </div>
      ) : (
        <div className="passage-questions">
          {exercises.map(({ question, exercise }, idx) => {
            const outcome = graded?.[idx]
            return (
              <article key={question.id} className={outcome ? `panel exercise checked ${outcome.correct ? 'is-correct' : 'is-wrong'}` : 'panel exercise'}>
                <p className="exercise-instruction">{m.nth(idx + 1, exercise.instruction)}</p>
                {savedIds.has(question.id) && <CopyId id={question.id} hidden={!outcome} />}

                {exercise.kind === 'blank' && exercise.cue && !(passage && isCloze(passage)) && <p className="exercise-cue">{exercise.cue}</p>}
                {exercise.hint && !outcome && (
                  <div>
                    <button type="button" className="link small exercise-hint-toggle" aria-expanded={shownHints.has(question.id)} onClick={() => setShownHints((prev) => {
                      const next = new Set(prev)
                      if (next.has(question.id)) next.delete(question.id)
                      else next.add(question.id)
                      return next
                    })}>{m.hint}</button>
                    {shownHints.has(question.id) && <p className="exercise-hint">{exercise.hint}</p>}
                  </div>
                )}

                {(exercise.kind === 'choice' || exercise.kind === 'multi') && (
                  <>
                    <div className="exercise-prompt" lang={exercise.lang}>
                      {exercise.prompt}
                    </div>
                    <ChoiceOptions
                      options={exercise.options}
                      selected={exercise.kind === 'multi' ? (multis[question.id] ?? []) : choices[question.id] ? [choices[question.id]] : []}
                      answers={exercise.kind === 'multi' ? exercise.answers : [exercise.answer]}
                      checked={Boolean(outcome)}
                      multi={exercise.kind === 'multi'}
                      groupLabel={m.multi}
                      lang={exercise.optionsInLang ? exercise.lang : undefined}
                      onSelect={(opt) => {
                        if (exercise.kind === 'multi') {
                          setMultis((prev) => {
                            const cur = prev[question.id] ?? []
                            return { ...prev, [question.id]: cur.includes(opt) ? cur.filter((o) => o !== opt) : [...cur, opt] }
                          })
                        } else {
                          setChoices((prev) => ({ ...prev, [question.id]: opt }))
                        }
                      }}
                    />
                  </>
                )}

                {exercise.kind === 'blank' && question.options && question.options.length > 0 && (
                  <div className="cloze-pool" role="group" aria-label={m.pool}>
                    {seededShuffle(question.options, question.id).map((word, wi) => {
                      const values = blanks[question.id] ?? []
                      const used = values.includes(word)
                      return (
                        <button
                          key={`${word}-${wi}`}
                          type="button"
                          className={used ? 'chunk used' : 'chunk'}
                          disabled={Boolean(outcome)}
                          onClick={() => {
                            const total = exercise.blanks.length
                            const next = [...values]
                            const focused = focusBlank[question.id]
                            const target = focused !== undefined && !next[focused] ? focused : Array.from({ length: total }, (_, i) => i).find((i) => !next[i])
                            if (target === undefined) return
                            next[target] = word
                            setBlanks((prev) => ({ ...prev, [question.id]: next }))
                            setFocusBlank((prev) => ({ ...prev, [question.id]: target + 1 < total ? target + 1 : target }))
                          }}
                        >
                          {word}
                        </button>
                      )
                    })}
                  </div>
                )}

                {exercise.kind === 'blank' && (
                  <p className={passage && isCloze(passage) ? 'exercise-sentence cloze-text' : 'exercise-sentence'} lang={exercise.lang}>
                    {exercise.segments.map((seg, si) =>
                      typeof seg === 'string' ? (
                        <span key={si}>{seg}</span>
                      ) : (
                        <input
                          key={si}
                          className="blank-input"
                          aria-label={m.blank(idx + 1, seg.blank + 1)}
                          readOnly={Boolean(outcome)}
                          size={Math.max(4, exercise.blanks[seg.blank][0].length + 1)}
                          value={(blanks[question.id] ?? [])[seg.blank] ?? ''}
                          onFocus={() => setFocusBlank((prev) => ({ ...prev, [question.id]: seg.blank }))}
                          onChange={(e) => {
                            const next = [...(blanks[question.id] ?? [])]
                            next[seg.blank] = e.target.value
                            setBlanks((prev) => ({ ...prev, [question.id]: next }))
                          }}
                        />
                      ),
                    )}
                  </p>
                )}

                {exercise.kind === 'write' && exercise.chunks && (
                  <>
                    <div className="exercise-prompt sentence" lang={exercise.lang}>
                      {exercise.prompt}
                    </div>
                    <ChunkBuilder
                      key={`${question.id}-${round}`}
                      chunks={exercise.chunks}
                      lang={exercise.lang}
                      disabled={Boolean(outcome)}
                      onChange={(v) => setWrites((prev) => ({ ...prev, [question.id]: v }))}
                    />
                  </>
                )}

                {exercise.kind === 'write' && !exercise.chunks && (
                  <>
                    <div className="exercise-prompt sentence" lang={exercise.lang}>
                      {exercise.prompt}
                    </div>
                    <input
                      className="write-input"
                      lang={exercise.lang}
                      readOnly={Boolean(outcome)}
                      placeholder={m.write}
                      value={writes[question.id] ?? ''}
                      onChange={(e) => setWrites((prev) => ({ ...prev, [question.id]: e.target.value }))}
                    />
                  </>
                )}

                {outcome && (
                  <div className="feedback" role="status">
                    <p className="feedback-title">
                      <Icon name={outcome.correct ? 'check' : 'close'} size={16} />
                      {outcome.correct ? m.right : m.wrong}
                    </p>
                    {!outcome.correct && (
                      <p>
                        {m.answer}
                        <strong lang={exercise.lang}>{outcome.correctAnswer}</strong>
                      </p>
                    )}
                    {exercise.explanation && <p className="muted">{exercise.explanation}</p>}
                    <QuestionCoach
                      graph={graph}
                      settings={settings}
                      question={question}
                      passage={passage}
                      userAnswer={outcome.userAnswer}
                      correct={outcome.correct}
                      onSaved={onSaved}
                    />
                  </div>
                )}
              </article>
            )
          })}

          {graded && ephemeral && !allSaved && (
            <div className="panel save-picker">
              <h3>{m.saveHead}</h3>
              <p className="muted small">{passage ? m.saveHint : m.saveHintNoPassage}</p>
              <div className="row wrap">
                <button type="button" className="link small" onClick={() => setSelected(new Set(questions.map((q) => q.id)))}>
                  {m.selectAll}
                </button>
                <button type="button" className="link small" onClick={() => setSelected(new Set(savedIds))}>
                  {m.selectNone}
                </button>
              </div>
              <ul className="save-picker-list">
                {graded.map((g, i) => {
                  const isSaved = savedIds.has(g.question.id)
                  return (
                    <li key={g.question.id}>
                      <label className={isSaved ? 'save-picker-row saved' : 'save-picker-row'}>
                        <input type="checkbox" checked={isSaved || selected.has(g.question.id)} disabled={isSaved || busy} onChange={() => toggle(g.question.id)} />
                        <span className="tabular muted">#{i + 1}</span>
                        <span className={g.correct ? 'save-picker-mark ok' : 'save-picker-mark bad'} title={g.correct ? m.correctMark : m.wrongMark}>
                          <Icon name={g.correct ? 'check' : 'close'} size={14} />
                        </span>
                        <span className="save-picker-text" lang={g.question.lang}>
                          {questionPreview(g.question)}
                        </span>
                        {isSaved && <span className="pill">{m.saved}</span>}
                      </label>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <div className="row wrap">
            {!graded ? (
              <button className="primary" disabled={busy} onClick={() => void submitSet()}>
                {busy ? m.grading : m.submit(exercises.length)}
              </button>
            ) : ephemeral && !allSaved ? (
              <>
                <button className="primary" disabled={busy || !toSave.length} onClick={() => void saveSelected()}>
                  {busy ? m.saving : m.saveSelected(toSave.length)}
                </button>
                <button disabled={busy} onClick={onBack}>
                  {anySaved ? m.done : m.discardBack}
                </button>
                <button disabled={busy} onClick={reset}>
                  {m.again}
                </button>
                {anySaved && <span className="muted small">{m.savedCount(savedIds.size)}</span>}
              </>
            ) : (
              <>
                <button className="primary" onClick={reset}>
                  {m.again}
                </button>
                {ephemeral && <span className="muted small">{m.savedCount(savedIds.size)}</span>}
              </>
            )}
          </div>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}
