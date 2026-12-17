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
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    intro: '閱讀測驗：以文章題組為單位作答與記分，不拆進單題複習。',
    hideForm: '收起表單',
    add: '新增練習題',
    empty: (lang?: string) => `還沒有${lang ? ` ${lang} ` : ''}的閱讀文章`,
    emptyHint: '點上方「新增練習題」開始快閃閱讀（做完再決定要不要儲存），或到「內容」匯入帶 Passage 的內容包。',
    goPacks: '前往內容頁',
    stats: (q: number, runs: number) => `${q} 題 · 已練習 ${runs} 次`,
    latest: (c: number, t: number) => ` · 最近成績 ${c}/${t}`,
    start: '開始閱讀測驗',
    recent: '最近閱讀紀錄',
    back: '返回文章列表',
    score: (c: number, t: number) => `本次成績：${c} / ${t}`,
    passage: '閱讀文章',
    ephemeralTag: '快閃練習（尚未儲存）',
    noQuestions: '這篇文章目前還沒有符合目前系統語言的題目。',
    nth: (n: number, instruction: string) => `第 ${n} 題 · ${instruction}`,
    multi: '可複選',
    blank: (q: number, b: number) => `第 ${q} 題第 ${b} 格`,
    write: '寫出答案',
    right: '答對了',
    wrong: '再看看文章細節',
    answer: '正確答案：',
    grading: '批改並記錄中…',
    submit: (n: number) => `提交題組（共 ${n} 題）`,
    again: '重新練習這篇文章',
    savePractice: '儲存素材與題目',
    discardBack: '不儲存，返回',
    savedNotice: '已儲存這篇閱讀素材與題目。',
    invalid: '請填寫標題、文章、第一題題幹與至少兩個選項，且正解必須完全符合其中一個選項。',
    formTitle: '新增閱讀練習題（MCQ）',
    formHint: '先直接作答，交卷後再決定要不要連同閱讀素材與題目一起儲存。',
    lang: '文章的語言',
    title: '文章標題',
    titleHint: '例：At the Café',
    body: '文章內容',
    bodyHint: (lang: string) => `貼上${lang}短文…`,
    q1: '第 1 題題目',
    q1Hint: '根據文章，主角點了什麼？',
    options: '選項（每行一個，至少 2 個）',
    correct: '正確答案（須與上方某一行完全相同）',
    saving: '儲存中…',
    create: '開始快閃練習',
  },
  en: {
    intro: 'Reading tests are answered and scored per passage, not split into the review queue.',
    hideForm: 'Hide form',
    add: 'New practice',
    empty: (lang?: string) => `No ${lang ? `${lang} ` : ''}reading passages yet`,
    emptyHint: 'Click “New practice” above for a quick reading test (save it afterwards if you want to keep it), or import a content pack in Content.',
    goPacks: 'Go to Content',
    stats: (q: number, runs: number) => `${q} question${q === 1 ? '' : 's'} · practiced ${runs} time${runs === 1 ? '' : 's'}`,
    latest: (c: number, t: number) => ` · last score ${c}/${t}`,
    start: 'Start reading test',
    recent: 'Recent reading',
    back: 'Back to passages',
    score: (c: number, t: number) => `Score: ${c} / ${t}`,
    passage: 'Passage',
    ephemeralTag: 'Quick practice (unsaved)',
    noQuestions: 'This passage has no questions for the current system language yet.',
    nth: (n: number, instruction: string) => `Question ${n} · ${instruction}`,
    multi: 'Choose all that apply',
    blank: (q: number, b: number) => `Question ${q}, blank ${b}`,
    write: 'Write your answer',
    right: 'Correct',
    wrong: 'Check the passage again',
    answer: 'Answer: ',
    grading: 'Grading and saving…',
    submit: (n: number) => `Submit (${n} question${n === 1 ? '' : 's'})`,
    again: 'Practice this passage again',
    savePractice: 'Save passage & questions',
    discardBack: 'Discard & go back',
    savedNotice: 'Saved passage and questions to Vault.',
    invalid: 'Fill in the title, passage, first question and at least two options; the answer must match one option exactly.',
    formTitle: 'New reading practice (multiple choice)',
    formHint: 'Take the quiz first, then decide whether to save the passage and questions.',
    lang: 'Passage language',
    title: 'Title',
    titleHint: 'e.g. At the Café',
    body: 'Passage',
    bodyHint: (lang: string) => `Paste a short text in ${lang}…`,
    q1: 'Question 1',
    q1Hint: 'According to the passage, what did they order?',
    options: 'Options (one per line, at least 2)',
    correct: 'Answer (must match one line above exactly)',
    saving: 'Saving…',
    create: 'Start quick practice',
  },
})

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
 * 以「文章（Passage）+ 題組」為單位一次作答與計分，紀錄存於 practiceSessions（不進複習排程）。
 */
export function ReadingView({ graph, practiceSessions, settings, updateSettings, onChange, onOpenPacks }: Props) {
  const m = useMessages(M)
  const { langs, systemLang } = settings
  const [activeId, setActiveId] = useState<string>()
  const [ephemeral, setEphemeral] = useState<{ passage: Passage; questions: Question[] }>()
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
  if (ephemeral) {
    return (
      <PassageRunner
        passage={ephemeral.passage}
        questions={ephemeral.questions}
        graph={graph}
        settings={settings}
        ephemeral
        onBack={() => setEphemeral(undefined)}
        onSaved={async () => {
          await onChange()
        }}
      />
    )
  }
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
            {m.intro}
          </p>
        </div>
        <button className={creating ? '' : 'primary'} onClick={() => setCreating((v) => !v)}>
          {creating ? m.hideForm : m.add}
        </button>
      </div>

      {creating && (
        <QuickPassageForm
          initialLang={settings.lastLang}
          onLang={(lastLang) => updateSettings({ lastLang })}
          systemLang={systemLang}
          onStart={(draft) => {
            setCreating(false)
            setEphemeral(draft)
          }}
        />
      )}

      {passages.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="package" size={28} />
          </span>
          <h2>{m.empty(langs.length === 1 ? languageName(langs[0]) : undefined)}</h2>
          <p className="muted">{m.emptyHint}</p>
          <div className="row">
            {!creating && (
              <button className="primary" onClick={() => setCreating(true)}>
                {m.add}
              </button>
            )}
            <button onClick={onOpenPacks}>{m.goPacks}</button>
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
                      {m.stats(qs.length, runs.length)}
                      {latest?.score ? m.latest(latest.score.correct, latest.score.total) : ''}
                    </p>
                  </div>
                  <button className="primary" onClick={() => setActiveId(p.id)}>
                    {m.start}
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
          <h3>{m.recent}</h3>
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
  ephemeral = false,
  onBack,
  onSaved,
}: {
  passage: Passage
  questions: Question[]
  graph: ContentGraph
  settings: Settings
  /** 快閃練習：尚未存進 Vault，交卷後才由使用者決定是否連同素材與題目一起儲存 */
  ephemeral?: boolean
  onBack: () => void
  onSaved: () => Promise<void>
}) {
  const m = useMessages(M)
  const exercises = useMemo(
    () => questions.map((q) => ({ question: q, exercise: questionExercise(q, { graph, systemLang: settings.systemLang }) })),
    [questions, graph, settings.systemLang],
  )
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [blanks, setBlanks] = useState<Record<string, string[]>>({})
  const [multis, setMultis] = useState<Record<string, string[]>>({})
  const [writes, setWrites] = useState<Record<string, string>>({})
  const [graded, setGraded] = useState<GradedQuestion[]>()
  const [saved, setSaved] = useState(!ephemeral)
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
    if (!saved) return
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

  async function saveEphemeral() {
    if (busy || saved) return
    setBusy(true)
    setError(undefined)
    try {
      await api.importContent(
        toExchangeFile({
          ...emptyContent(),
          passages: [passage],
          questions,
        }),
      )
      if (graded) {
        await api.savePracticeSession({
          mode: 'reading',
          lang: passage.lang,
          systemLang: settings.systemLang,
          title: passage.title,
          passageId: passage.id,
          senseIds: passage.senseIds,
          score: { correct: graded.filter((r) => r.correct).length, total: graded.length },
          reviewSource: 'static',
        })
      }
      setSaved(true)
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
          {m.back}
        </button>
        {score && (
          <span className="pill tabular">
            {m.score(score.correct, score.total)}
          </span>
        )}
      </div>

      <article className="panel passage-article">
        <p className="card-kicker">
          {languageName(passage.lang)} · {m.passage}
          {!saved ? ` · ${m.ephemeralTag}` : ''}
        </p>
        <h2 lang={passage.lang}>{passage.title}</h2>
        <div className="passage-body" lang={passage.lang}>
          {passage.body.split(/\n+/).map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </div>
      </article>

      {exercises.length === 0 ? (
        <div className="panel">
          <p className="muted">{m.noQuestions}</p>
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
                  {m.nth(idx + 1, exercise.instruction)}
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
                    <div className="options" role="group" aria-label={m.multi}>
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
                          aria-label={m.blank(idx + 1, seg.blank + 1)}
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
                        {m.answer}<strong lang={exercise.lang}>{outcome.correctAnswer}</strong>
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
                {busy ? m.grading : m.submit(exercises.length)}
              </button>
            ) : !saved ? (
              <>
                <button className="primary" disabled={busy} onClick={() => void saveEphemeral()}>
                  {busy ? m.saving : m.savePractice}
                </button>
                <button disabled={busy} onClick={onBack}>
                  {m.discardBack}
                </button>
                <button disabled={busy} onClick={reset}>
                  {m.again}
                </button>
              </>
            ) : (
              <>
                <button className="primary" onClick={reset}>
                  {m.again}
                </button>
                {ephemeral && <span className="muted small">{m.savedNotice}</span>}
              </>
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
  onStart,
}: {
  initialLang: string
  onLang: (lang: string) => void
  systemLang: string
  onStart: (draft: { passage: Passage; questions: Question[] }) => void
}) {
  const m = useMessages(M)
  const [learnLang, setLearnLang] = useState(initialLang)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [prompt, setPrompt] = useState('')
  const [optionsText, setOptionsText] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState<string>()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const options = optionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (!title.trim() || !body.trim() || !prompt.trim() || options.length < 2 || !options.includes(answer.trim())) {
      setError(m.invalid)
      return
    }
    const slug = `${Date.now().toString(36)}`
    const passageId = `pas.${learnLang}.${slug}`
    const questionId = `q.${learnLang}.manual.${slug}`
    setError(undefined)
    onStart({
      passage: { id: passageId, lang: learnLang, title: title.trim(), body: body.trim(), senseIds: [], tags: [] },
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
    })
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h3>{m.formTitle}</h3>
      <p className="muted small">{m.formHint}</p>
      <LangPicker
        label={m.lang}
        value={learnLang}
        onChange={(lang) => {
          setLearnLang(lang)
          onLang(lang)
        }}
      />
      <label className="field">
        <span>{m.title}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={m.titleHint} />
      </label>
      <label className="field">
        <span>{m.body}</span>
        <textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder={m.bodyHint(languageName(learnLang))} />
      </label>
      <label className="field">
        <span>{m.q1}</span>
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={m.q1Hint} />
      </label>
      <label className="field">
        <span>{m.options}</span>
        <textarea rows={3} value={optionsText} onChange={(e) => setOptionsText(e.target.value)} placeholder={'Coffee\nTea\nJuice'} />
      </label>
      <label className="field">
        <span>{m.correct}</span>
        <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Coffee" />
      </label>
      {error && <p className="error-text">{error}</p>}
      <div className="row">
        <button className="primary" type="submit">
          {m.create}
        </button>
      </div>
    </form>
  )
}
