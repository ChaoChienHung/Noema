import { useMemo, useState } from 'react'
import { toExchangeFile } from '../../shared/exchange.ts'
import {
  checkExercise,
  fillBlanks,
  questionExercise,
  questionSupportsSystemLang,
  type Exercise,
  type Response,
} from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import { emptyContent, type Passage, type PracticeSession, type Question } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import type { Settings, UpdateSettings } from '../settings.ts'
import { LangPicker } from '../components/LangPicker.tsx'

interface Props {
  graph: ContentGraph
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenPacks: () => void
}

interface GradedQuestion {
  question: Question
  exercise: Exercise
  correct: boolean
  correctAnswer: string
}

/**
 * 閱讀測驗（題組模式，零 AI 依賴）：
 * 以「文章（Passage）+ 題組」為單位一次作答與計分，紀錄存於 practiceSessions（不進 SM-2）。
 */
export function ReadingView({ graph, practiceSessions, settings, updateSettings, onChange, onOpenPacks }: Props) {
  const { langs, systemLang } = settings
  const [activeId, setActiveId] = useState<string>()
  const [creating, setCreating] = useState(false)

  const passages = useMemo(
    () => graph.content.passages.filter((p) => langs.includes(p.lang)),
    [graph, langs],
  )
  const questionsByPassage = useMemo(() => {
    const map = new Map<string, Question[]>()
    for (const q of graph.content.questions) {
      if (!q.passageId || !langs.includes(q.lang) || !questionSupportsSystemLang(q, systemLang)) continue
      const list = map.get(q.passageId) ?? []
      list.push(q)
      map.set(q.passageId, list)
    }
    return map
  }, [graph, langs, systemLang])

  const readingHistory = useMemo(
    () => practiceSessions.filter((s) => s.mode === 'reading' && langs.includes(s.lang)),
    [practiceSessions, langs],
  )

  const activePassage = passages.find((p) => p.id === activeId)
  if (activePassage) {
    return (
      <PassageRunner
        passage={activePassage}
        questions={questionsByPassage.get(activePassage.id) ?? []}
        graph={graph}
        settings={settings}
        onBack={() => setActiveId(undefined)}
        onSaved={onChange}
      />
    )
  }

  return (
    <section className="reading">
      <div className="row spread">
        <div>
          <p className="muted small">
            閱讀測驗：以文章題組為單位作答與記分，不拆進 SM-2 單題流。
          </p>
        </div>
        <button className={creating ? '' : 'primary'} onClick={() => setCreating((v) => !v)}>
          {creating ? '收起表單' : '新增文章題組'}
        </button>
      </div>

      {creating && (
        <QuickPassageForm
          initialLang={settings.lastLang}
          onLang={(lastLang) => updateSettings({ lastLang })}
          systemLang={systemLang}
          onCreated={async (passageId) => {
            setCreating(false)
            await onChange()
            setActiveId(passageId)
          }}
        />
      )}

      {passages.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="package" size={28} />
          </span>
          <h2>還沒有{langs.length === 1 ? ` ${languageName(langs[0])} ` : ''}的閱讀文章</h2>
          <p className="muted">點上方「新增文章題組」自己建立，或到「內容」匯入帶 Passage 的內容包。</p>
          <div className="row">
            {!creating && (
              <button className="primary" onClick={() => setCreating(true)}>
                新增文章題組
              </button>
            )}
            <button onClick={onOpenPacks}>前往內容頁</button>
          </div>
        </div>
      ) : (
        <div className="passage-list">
          {passages.map((p) => {
            const qs = questionsByPassage.get(p.id) ?? []
            const runs = readingHistory.filter((s) => s.passageId === p.id)
            const latest = runs[0]
            return (
              <article key={p.id} className="panel passage-card">
                <div className="row spread">
                  <div>
                    <h3>{p.title}</h3>
                    <p className="muted small">
                      {qs.length} 題 · 已練習 {runs.length} 次
                      {latest?.score ? ` · 最近成績 ${latest.score.correct}/${latest.score.total}` : ''}
                    </p>
                  </div>
                  <button className="primary" onClick={() => setActiveId(p.id)}>
                    開始閱讀測驗
                  </button>
                </div>
                <p className="passage-snippet" lang={p.lang}>
                  {p.body.length > 140 ? `${p.body.slice(0, 140)}…` : p.body}
                </p>
              </article>
            )
          })}
        </div>
      )}

      {readingHistory.length > 0 && (
        <div className="panel">
          <h3>最近閱讀紀錄</h3>
          <ul className="session-list">
            {readingHistory.slice(0, 8).map((s) => (
              <li key={s.id} className="session-row">
                <div>
                  <strong>{s.title}</strong>
                  <span className="muted small"> · {s.createdAt.slice(0, 10)}</span>
                </div>
                {s.score && (
                  <span className="pill tabular">
                    {s.score.correct} / {s.score.total}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function PassageRunner({
  passage,
  questions,
  graph,
  settings,
  onBack,
  onSaved,
}: {
  passage: Passage
  questions: Question[]
  graph: ContentGraph
  settings: Settings
  onBack: () => void
  onSaved: () => Promise<void>
}) {
  const exercises = useMemo(
    () => questions.map((q) => ({ question: q, exercise: questionExercise(q, { graph, systemLang: settings.systemLang }) })),
    [questions, graph, settings.systemLang],
  )
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [blanks, setBlanks] = useState<Record<string, string[]>>({})
  const [multis, setMultis] = useState<Record<string, string[]>>({})
  const [writes, setWrites] = useState<Record<string, string>>({})
  const [graded, setGraded] = useState<GradedQuestion[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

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
      return {
        question,
        exercise,
        correct: checkExercise(exercise, response),
        correctAnswer,
      }
    })
    const correctCount = results.filter((r) => r.correct).length
    setGraded(results)
    setBusy(true)
    setError(undefined)
    try {
      await api.savePracticeSession({
        mode: 'reading',
        lang: passage.lang,
        systemLang: settings.systemLang,
        title: passage.title,
        passageId: passage.id,
        senseIds: passage.senseIds,
        score: { correct: correctCount, total: results.length },
        reviewSource: 'static',
      })
      await onSaved()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setChoices({})
    setBlanks({})
    setMultis({})
    setWrites({})
    setGraded(undefined)
    setError(undefined)
  }

  const score = graded ? { correct: graded.filter((r) => r.correct).length, total: graded.length } : undefined

  return (
    <section className="reading-runner">
      <div className="row spread">
        <button onClick={onBack}>
          <Icon name="back" size={16} />
          返回文章列表
        </button>
        {score && (
          <span className="pill tabular">
            本次成績：{score.correct} / {score.total}
          </span>
        )}
      </div>

      <article className="panel passage-article">
        <p className="card-kicker">{languageName(passage.lang)} · 閱讀文章</p>
        <h2 lang={passage.lang}>{passage.title}</h2>
        <div className="passage-body" lang={passage.lang}>
          {passage.body.split(/\n+/).map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </div>
      </article>

      {exercises.length === 0 ? (
        <div className="panel">
          <p className="muted">這篇文章目前還沒有符合目前系統語言的題目。</p>
        </div>
      ) : (
        <div className="passage-questions">
          {exercises.map(({ question, exercise }, idx) => {
            const outcome = graded?.[idx]
            return (
              <article
                key={question.id}
                className={
                  outcome
                    ? `panel exercise checked ${outcome.correct ? 'is-correct' : 'is-wrong'}`
                    : 'panel exercise'
                }
              >
                <p className="exercise-instruction">
                  第 {idx + 1} 題 · {exercise.instruction}
                </p>

                {exercise.kind === 'choice' && (
                  <>
                    <div className="exercise-prompt" lang={exercise.lang}>
                      {exercise.prompt}
                    </div>
                    <div className="options">
                      {exercise.options.map((opt, oi) => {
                        const selected = choices[question.id] === opt
                        const state = !outcome
                          ? selected
                            ? 'selected'
                            : ''
                          : opt === exercise.answer
                            ? 'correct'
                            : selected
                              ? 'wrong'
                              : 'dim'
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={Boolean(outcome)}
                            className={`option ${state}`}
                            lang={exercise.optionsInLang ? exercise.lang : undefined}
                            onClick={() => setChoices((prev) => ({ ...prev, [question.id]: opt }))}
                          >
                            <kbd>{oi + 1}</kbd>
                            {opt}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}

                {exercise.kind === 'multi' && (
                  <>
                    <div className="exercise-prompt" lang={exercise.lang}>
                      {exercise.prompt}
                    </div>
                    <div className="options" role="group" aria-label="可複選">
                      {exercise.options.map((opt, oi) => {
                        const selected = (multis[question.id] ?? []).includes(opt)
                        const isAnswer = exercise.answers.includes(opt)
                        const state = !outcome
                          ? selected
                            ? 'selected'
                            : ''
                          : isAnswer
                            ? selected
                              ? 'correct'
                              : 'missed'
                            : selected
                              ? 'wrong'
                              : 'dim'
                        return (
                          <button
                            key={opt}
                            type="button"
                            role="checkbox"
                            aria-checked={selected}
                            disabled={Boolean(outcome)}
                            className={`option ${state}`}
                            lang={exercise.optionsInLang ? exercise.lang : undefined}
                            onClick={() =>
                              setMultis((prev) => {
                                const cur = prev[question.id] ?? []
                                return { ...prev, [question.id]: cur.includes(opt) ? cur.filter((o) => o !== opt) : [...cur, opt] }
                              })
                            }
                          >
                            <kbd>{oi + 1}</kbd>
                            {opt}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}

                {exercise.kind === 'blank' && (
                  <p className="exercise-sentence" lang={exercise.lang}>
                    {exercise.segments.map((seg, si) =>
                      typeof seg === 'string' ? (
                        <span key={si}>{seg}</span>
                      ) : (
                        <input
                          key={si}
                          className="blank-input"
                          aria-label={`第 ${idx + 1} 題第 ${seg.blank + 1} 格`}
                          readOnly={Boolean(outcome)}
                          size={Math.max(4, exercise.blanks[seg.blank][0].length + 1)}
                          value={(blanks[question.id] ?? [])[seg.blank] ?? ''}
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

                {exercise.kind === 'write' && (
                  <>
                    <div className="exercise-prompt sentence" lang={exercise.lang}>
                      {exercise.prompt}
                    </div>
                    <input
                      className="write-input"
                      lang={exercise.lang}
                      readOnly={Boolean(outcome)}
                      placeholder="寫出答案"
                      value={writes[question.id] ?? ''}
                      onChange={(e) => setWrites((prev) => ({ ...prev, [question.id]: e.target.value }))}
                    />
                  </>
                )}

                {outcome && (
                  <div className="feedback" role="status">
                    <p className="feedback-title">
                      <Icon name={outcome.correct ? 'check' : 'close'} size={16} />
                      {outcome.correct ? '答對了' : '再看看文章細節'}
                    </p>
                    {!outcome.correct && (
                      <p>
                        正確答案：<strong lang={exercise.lang}>{outcome.correctAnswer}</strong>
                      </p>
                    )}
                    {exercise.explanation && <p className="muted">{exercise.explanation}</p>}
                  </div>
                )}
              </article>
            )
          })}

          <div className="row">
            {!graded ? (
              <button className="primary" disabled={busy} onClick={() => void submitSet()}>
                {busy ? '批改並記錄中…' : `提交題組（共 ${exercises.length} 題）`}
              </button>
            ) : (
              <button className="primary" onClick={reset}>
                重新練習這篇文章
              </button>
            )}
          </div>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}

function QuickPassageForm({
  initialLang,
  onLang,
  systemLang,
  onCreated,
}: {
  initialLang: string
  onLang: (lang: string) => void
  systemLang: string
  onCreated: (passageId: string) => Promise<void>
}) {
  const [learnLang, setLearnLang] = useState(initialLang)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [prompt, setPrompt] = useState('')
  const [optionsText, setOptionsText] = useState('')
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    const options = optionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (!title.trim() || !body.trim() || !prompt.trim() || options.length < 2 || !options.includes(answer.trim())) {
      setError('請填寫標題、文章、第一題題幹與至少兩個選項，且正解必須完全符合其中一個選項。')
      return
    }
    const slug = `${Date.now().toString(36)}`
    const passageId = `pas.${learnLang}.${slug}`
    const questionId = `q.${learnLang}.manual.${slug}`
    setBusy(true)
    setError(undefined)
    try {
      await api.importContent(
        toExchangeFile({
          ...emptyContent(),
          passages: [{ id: passageId, lang: learnLang, title: title.trim(), body: body.trim(), senseIds: [], tags: [] }],
          questions: [
            {
              id: questionId,
              type: 'mcq',
              lang: learnLang,
              systemLang,
              prompt: prompt.trim(),
              options,
              answer: answer.trim(),
              passageId,
              senseIds: [],
              source: 'manual',
              tags: [],
            },
          ],
        }),
      )
      await onCreated(passageId)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="panel" onSubmit={(e) => void submit(e)}>
      <h3>建立閱讀文章與第一題（MCQ）</h3>
      <LangPicker
        label="文章的語言"
        value={learnLang}
        onChange={(lang) => {
          setLearnLang(lang)
          onLang(lang)
        }}
      />
      <label className="field">
        <span>文章標題</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例：At the Café" />
      </label>
      <label className="field">
        <span>文章內容</span>
        <textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`貼上${languageName(learnLang)}短文…`} />
      </label>
      <label className="field">
        <span>第 1 題題目</span>
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="根據文章，主角點了什麼？" />
      </label>
      <label className="field">
        <span>選項（每行一個，至少 2 個）</span>
        <textarea rows={3} value={optionsText} onChange={(e) => setOptionsText(e.target.value)} placeholder={'Coffee\nTea\nJuice'} />
      </label>
      <label className="field">
        <span>正確答案（須與上方某一行完全相同）</span>
        <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Coffee" />
      </label>
      {error && <p className="error-text">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? '儲存中…' : '建立並開始閱讀測驗'}
        </button>
      </div>
    </form>
  )
}
