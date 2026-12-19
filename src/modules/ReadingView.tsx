import { useMemo, useState } from 'react'
import { toExchangeFile } from '../../shared/exchange.ts'
import {
  checkExercise,
  fillBlanks,
  questionExercise,
  questionSupportsSystemLang,
  seededShuffle,
  SENTENCE_BUILDING_TAG,
  type Exercise,
  type Response,
} from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { emptyContent, QUESTION_TYPES, type PracticeSession, type Question } from '../../shared/model.ts'
import { readingChanges } from '../../shared/practiceFeedback.ts'
import type { QuestionType } from '../../shared/questionBridge.ts'
import { buildReadingPrompt, isCloze, parseBuildingReply, parseReadingReply, passageVisibleIn, type ReadingKind } from '../../shared/readingBridge.ts'
import { api, ApiError } from '../api.ts'
import { copyText } from '../clipboard.ts'
import { ChunkBuilder } from '../components/ChunkBuilder.tsx'
import { Icon, type IconName } from '../components/Icon.tsx'
import { LangPicker } from '../components/LangPicker.tsx'
import { ModeCards } from '../components/ModeCards.tsx'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { useMessages, useUiLang } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { ReadingCreate, type ReadingSet } from './ReadingCreate.tsx'

type Tab = 'bank' | 'instant' | 'create'

const M = defineMessages({
  'zh-Hant': {
    chooseMode: '選一種閱讀練習',
    modes: { reading: '閱讀測驗', cloze: '克漏字', building: '句子重組' } as Record<ReadingKind, string>,
    modeHints: {
      reading: '讀一篇短文，回答選擇、多選、填空或簡答題，一篇一起計分。',
      cloze: '整篇文章挖空，從上下文填回每一格：詞彙、搭配、文法一起練。',
      building: '看一個情境，把打散的詞塊排成一句自然的回應，練語序與句型。',
    } as Record<ReadingKind, string>,
    allModes: '所有模式',
    tabs: { bank: '題庫練習', instant: '即時練習', create: '新增練習題' } as Record<Tab, string>,
    tabHints: {
      bank: '從存好的文章與題目裡挑一組來做，成績會留下紀錄。',
      instant: '讓 LLM 當場出一組，直接作答；做完看報告，再決定要不要存起來。',
      create: '自己出題（或用 AI 幫忙填），先作答或直接存進題庫。',
    } as Record<Tab, string>,
    empty: (mode: string, lang?: string) => `還沒有${lang ? ` ${lang} ` : ''}的${mode}`,
    emptyHint: '用「即時練習」讓 AI 出一組，或到「新增練習題」自己出；也可以到「內容」匯入內容包。',
    goPacks: '前往內容頁',
    stats: (q: number, runs: number) => `${q} 題 · 已練習 ${runs} 次`,
    latest: (c: number, t: number) => ` · 最近成績 ${c}/${t}`,
    start: '開始',
    buildingBank: (n: number) => `題庫裡有 ${n} 題句子重組。`,
    buildingStart: (n: number) => `隨機練 ${n} 題`,
    buildingTitle: '句子重組',
    recent: '最近紀錄',
    back: '返回',
    score: (c: number, t: number) => `本次成績：${c} / ${t}`,
    ephemeralTag: '即時練習（尚未儲存）',
    noQuestions: '這篇文章目前還沒有符合目前系統語言的題目。',
    nth: (n: number, instruction: string) => `第 ${n} 題 · ${instruction}`,
    multi: '可複選',
    pool: '詞庫：點一個詞填進空格',
    blank: (q: number, b: number) => `第 ${q} 題第 ${b} 格`,
    write: '寫出答案',
    right: '答對了',
    wrong: '再看看文章細節',
    answer: '正確答案：',
    grading: '批改並記錄中…',
    submit: (n: number) => `交卷（共 ${n} 題）`,
    again: '再做一次',
    report: '練習報告',
    masteryUpdated: (n: number) => `已依作答結果更新 ${n} 張卡的熟練度（閱讀）`,
    reportLine: (c: number, t: number) => `答對 ${c} 題，共 ${t} 題（${t ? Math.round((c / t) * 100) : 0}%）`,
    reportMissed: '答錯的題目：',
    savePractice: '存進題庫',
    discardBack: '不存，返回',
    savedNotice: '已存進題庫。',
    saving: '儲存中…',
    lang: '語言',
    notes: '其他要求（選填）',
    notesHint: '例：職場情境、一定要用到 negotiate、程度 B2',
    material: '素材（選填）',
    materialHint: '貼上一篇文章，就照它出題；留空由 AI 寫一篇。',
    distractors: '誘餌詞數',
    count: (kind: ReadingKind): string => (kind === 'cloze' ? '空格數' : '題數'),
    types: '題型',
    typeLabels: { mcq: '選擇題', multi_select: '多選題', fill_in_blank: '填空題', transform: '簡答題' } as Record<QuestionType, string>,
    copy: '複製 Prompt',
    copied: '已複製',
    noClipboard: '無法存取剪貼簿，請稍後再試。',
    paste: '貼回 LLM 的 JSON',
    begin: '開始作答',
    issue: (path: string, msg: string) => `${path}：${msg}`,
  },
  en: {
    chooseMode: 'Choose a reading practice',
    modes: { reading: 'Reading comprehension', cloze: 'Cloze', building: 'Sentence building' } as Record<ReadingKind, string>,
    modeHints: {
      reading: 'Read a short passage and answer multiple-choice, select-all, fill-in or short-answer questions, scored together.',
      cloze: 'A whole passage with blanks: fill each from context to practise vocabulary, collocations and grammar.',
      building: 'Given a situation, put scrambled chunks in order to form a natural reply: word order and sentence patterns.',
    } as Record<ReadingKind, string>,
    allModes: 'All modes',
    tabs: { bank: 'Saved sets', instant: 'Instant practice', create: 'New practice' } as Record<Tab, string>,
    tabHints: {
      bank: 'Pick a saved passage and questions; your score is recorded.',
      instant: 'Have an LLM write a set on the spot and answer it; see the report, then decide whether to save it.',
      create: 'Write your own (or let AI fill the form), then answer it first or save it.',
    } as Record<Tab, string>,
    empty: (mode: string, lang?: string) => `No ${lang ? `${lang} ` : ''}${mode} yet`,
    emptyHint: 'Use “Instant practice” to have AI write one, or write your own in “New practice”; you can also import a content pack in Content.',
    goPacks: 'Go to Content',
    stats: (q: number, runs: number) => `${q} question${q === 1 ? '' : 's'} · practiced ${runs} time${runs === 1 ? '' : 's'}`,
    latest: (c: number, t: number) => ` · last score ${c}/${t}`,
    start: 'Start',
    buildingBank: (n: number) => `${n} sentence-building item${n === 1 ? '' : 's'} saved.`,
    buildingStart: (n: number) => `Practise ${n} at random`,
    buildingTitle: 'Sentence building',
    recent: 'Recent',
    back: 'Back',
    score: (c: number, t: number) => `Score: ${c} / ${t}`,
    ephemeralTag: 'Instant practice (unsaved)',
    noQuestions: 'This passage has no questions for the current system language yet.',
    nth: (n: number, instruction: string) => `Question ${n} · ${instruction}`,
    multi: 'Choose all that apply',
    pool: 'Word bank: tap a word to fill a blank',
    blank: (q: number, b: number) => `Question ${q}, blank ${b}`,
    write: 'Write your answer',
    right: 'Correct',
    wrong: 'Check the passage again',
    answer: 'Answer: ',
    grading: 'Grading and saving…',
    submit: (n: number) => `Submit (${n} question${n === 1 ? '' : 's'})`,
    again: 'Try again',
    report: 'Report',
    masteryUpdated: (n: number) => `Updated reading mastery for ${n} card${n === 1 ? '' : 's'} from your answers`,
    reportLine: (c: number, t: number) => `${c} of ${t} correct (${t ? Math.round((c / t) * 100) : 0}%)`,
    reportMissed: 'Missed: ',
    savePractice: 'Save to bank',
    discardBack: 'Discard & go back',
    savedNotice: 'Saved to the bank.',
    saving: 'Saving…',
    lang: 'Language',
    notes: 'Other requests (optional)',
    notesHint: 'e.g. workplace setting, must use “negotiate”, B2 level',
    material: 'Material (optional)',
    materialHint: 'Paste a passage to get questions on it; leave empty and AI writes one.',
    distractors: 'Distractors',
    count: (kind: ReadingKind): string => (kind === 'cloze' ? 'Blanks' : 'Questions'),
    types: 'Question types',
    typeLabels: { mcq: 'Multiple choice', multi_select: 'Select all', fill_in_blank: 'Fill in the blank', transform: 'Short answer' } as Record<QuestionType, string>,
    copy: 'Copy prompt',
    copied: 'Copied',
    noClipboard: "Can't access the clipboard. Try again later.",
    paste: "Paste the LLM's JSON",
    begin: 'Start answering',
    issue: (path: string, msg: string) => `${path}: ${msg}`,
  },
})

const MODE_ICONS: Record<ReadingKind, IconName> = { reading: 'book', cloze: 'edit', building: 'grid' }
const MODE_TONES = { reading: 'accent', cloze: 'green', building: 'violet' } as const
const BUILDING_RUN = 10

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

const isBuilding = (q: Question) => q.tags.includes(SENTENCE_BUILDING_TAG)

/**
 * 閱讀（零 AI 依賴的題庫練習＋用 Prompt Bridge 的即時練習與出題）。
 * 先選模式（閱讀測驗、克漏字、句子重組），再選題庫練習、即時練習或新增練習題。
 * 一組題目一起作答與計分，紀錄存在 practiceSessions（不進複習排程）。
 * 系統語言：只顯示這個系統語言看得到的題目；文章有看得到的題目才顯示（passageVisibleIn）。
 */
export function ReadingView({ graph, practiceSessions, settings, updateSettings, onChange, onOpenPacks }: Props) {
  const m = useMessages(M)
  const { langs, systemLang } = settings
  const [mode, setMode] = useState<ReadingKind>()
  const [tab, setTab] = useState<Tab>('bank')
  const [run, setRun] = useState<{ set: ReadingSet; ephemeral: boolean }>()

  const visibleQuestions = useMemo(
    () => graph.content.questions.filter((q) => langs.includes(q.lang) && questionSupportsSystemLang(q, systemLang)),
    [graph, langs, systemLang],
  )
  const passages = useMemo(
    () => graph.content.passages.filter((p) => langs.includes(p.lang) && passageVisibleIn(p, visibleQuestions, systemLang)),
    [graph, langs, visibleQuestions, systemLang],
  )
  const questionsByPassage = useMemo(() => {
    const map = new Map<string, Question[]>()
    for (const q of visibleQuestions) {
      if (!q.passageId) continue
      map.set(q.passageId, [...(map.get(q.passageId) ?? []), q])
    }
    return map
  }, [visibleQuestions])
  const buildingQuestions = useMemo(() => visibleQuestions.filter((q) => isBuilding(q) && !q.passageId), [visibleQuestions])
  const history = useMemo(() => practiceSessions.filter((s) => s.mode === 'reading' && langs.includes(s.lang)), [practiceSessions, langs])

  const save = async (set: ReadingSet) => {
    await api.importContent(toExchangeFile({ ...emptyContent(), passages: set.passage ? [set.passage] : [], questions: set.questions }))
    await onChange()
  }

  if (run) {
    return (
      <PassageRunner
        set={run.set}
        graph={graph}
        settings={settings}
        ephemeral={run.ephemeral}
        onBack={() => setRun(undefined)}
        onSaveSet={save}
        onSaved={onChange}
      />
    )
  }

  if (!mode)
    return (
      <ModeCards
        label={m.chooseMode}
        cards={(['reading', 'cloze', 'building'] as const).map((k) => ({ id: k, title: m.modes[k], hint: m.modeHints[k], icon: MODE_ICONS[k], tone: MODE_TONES[k] }))}
        onPick={(k) => {
          setMode(k)
          setTab('bank')
        }}
      />
    )

  const modePassages = passages.filter((p) => (mode === 'cloze' ? isCloze(p) : !isCloze(p)))
  const modeIds = new Set(modePassages.map((p) => p.id))
  const modeHistory = history.filter((s) => (mode === 'building' ? !s.passageId : s.passageId && modeIds.has(s.passageId)))

  return (
    <section className="reading">
      <div className="practice-intro panel">
        <div className="row spread wrap">
          <button type="button" className="link" onClick={() => setMode(undefined)}>
            <Icon name="back" size={15} /> {m.allModes}
          </button>
          <span className="practice-mode-name">
            <Icon name={MODE_ICONS[mode]} size={16} /> {m.modes[mode]}
          </span>
        </div>
        <div className="segmented practice-tracks" role="tablist">
          {(['bank', 'instant', 'create'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {m.tabs[t]}
            </button>
          ))}
        </div>
        <p className="muted small">{m.tabHints[tab]}</p>
      </div>

      {tab === 'instant' && (
        <InstantForm kind={mode} settings={settings} updateSettings={updateSettings} onStart={(set) => setRun({ set, ephemeral: true })} />
      )}

      {tab === 'create' && (
        <ReadingCreate
          key={mode}
          kind={mode}
          passages={passages.filter((p) => !isCloze(p))}
          settings={settings}
          updateSettings={updateSettings}
          onTry={(set) => setRun({ set, ephemeral: true })}
          onSave={save}
        />
      )}

      {tab === 'bank' &&
        (mode === 'building' ? (
          buildingQuestions.length === 0 ? (
            <EmptyBank mode={m.modes[mode]} langs={langs} onPacks={onOpenPacks} onInstant={() => setTab('instant')} />
          ) : (
            <div className="panel row spread wrap">
              <p>{m.buildingBank(buildingQuestions.length)}</p>
              <button
                className="primary"
                onClick={() => {
                  const picked = [...buildingQuestions].sort(() => Math.random() - 0.5).slice(0, BUILDING_RUN)
                  setRun({ set: { questions: picked }, ephemeral: false })
                }}
              >
                {m.buildingStart(Math.min(BUILDING_RUN, buildingQuestions.length))}
              </button>
            </div>
          )
        ) : modePassages.length === 0 ? (
          <EmptyBank mode={m.modes[mode]} langs={langs} onPacks={onOpenPacks} onInstant={() => setTab('instant')} />
        ) : (
          <div className="passage-list">
            {modePassages.map((p) => {
              const qs = questionsByPassage.get(p.id) ?? []
              const runs = history.filter((s) => s.passageId === p.id)
              const latest = runs[0]
              return (
                <article key={p.id} className="panel passage-card">
                  <div className="row spread">
                    <div>
                      <h3 lang={p.lang}>{p.title}</h3>
                      <p className="muted small">
                        {languageName(p.lang)} · {m.stats(mode === 'cloze' ? (qs[0]?.prompt.match(/\{\{/g)?.length ?? 0) : qs.length, runs.length)}
                        {latest?.score ? m.latest(latest.score.correct, latest.score.total) : ''}
                      </p>
                    </div>
                    <button className="primary" onClick={() => setRun({ set: { passage: p, questions: qs }, ephemeral: false })}>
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
        ))}

      {tab === 'bank' && modeHistory.length > 0 && (
        <div className="panel">
          <h3>{m.recent}</h3>
          <ul className="session-list">
            {modeHistory.slice(0, 8).map((s) => (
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

function EmptyBank({ mode, langs, onPacks, onInstant }: { mode: string; langs: string[]; onPacks: () => void; onInstant: () => void }) {
  const m = useMessages(M)
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name="package" size={28} />
      </span>
      <h2>{m.empty(mode, langs.length === 1 ? languageName(langs[0]) : undefined)}</h2>
      <p className="muted">{m.emptyHint}</p>
      <div className="row">
        <button className="primary" onClick={onInstant}>
          {m.tabs.instant}
        </button>
        <button onClick={onPacks}>{m.goPacks}</button>
      </div>
    </div>
  )
}

function PassageRunner({
  set,
  graph,
  settings,
  ephemeral = false,
  onBack,
  onSaveSet,
  onSaved,
}: {
  set: ReadingSet
  graph: ContentGraph
  settings: Settings
  /** 即時練習：尚未存進 Vault，交卷後才由使用者決定是否連同文章與題目一起儲存 */
  ephemeral?: boolean
  onBack: () => void
  onSaveSet: (set: ReadingSet) => Promise<void>
  onSaved: () => Promise<void>
}) {
  const m = useMessages(M)
  const { passage, questions } = set
  const title = passage?.title ?? m.buildingTitle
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
  /** 克漏字：詞庫的詞填進哪一格（最後點到的格子，或下一個空格） */
  const [focusBlank, setFocusBlank] = useState<Record<string, number>>({})
  /** 重做時換 key，讓詞塊清空 */
  const [round, setRound] = useState(0)
  /** 這一組作答更新了幾張卡的熟練度（閱讀）；同一組重做不再算一次 */
  const [masteryUpdated, setMasteryUpdated] = useState<number>()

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
    // 作答結果回饋到題目連到的卡（只算第一次作答；題庫外的即時練習也算）
    if (masteryUpdated === undefined) {
      const changes = readingChanges(
        results.map((r) => ({ senseIds: r.question.senseIds.filter((id) => graph.sense(id)), correct: r.correct })),
      )
      if (changes.length) {
        try {
          const { updated } = await api.applyPractice(changes)
          setMasteryUpdated(updated)
          if (!saved) await onSaved()
        } catch (err) {
          setError(err instanceof ApiError ? err.message : String(err))
        }
      } else setMasteryUpdated(0)
    }
    if (!saved) return
    setBusy(true)
    setError(undefined)
    try {
      await api.savePracticeSession({
        mode: 'reading',
        lang: passage?.lang ?? questions[0].lang,
        systemLang: settings.systemLang,
        title,
        ...(passage ? { passageId: passage.id } : {}),
        senseIds: passage?.senseIds ?? [...new Set(questions.flatMap((q) => q.senseIds))],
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
      await onSaveSet(set)
      if (graded) {
        await api.savePracticeSession({
          mode: 'reading',
          lang: passage?.lang ?? questions[0].lang,
          systemLang: settings.systemLang,
          title,
          ...(passage ? { passageId: passage.id } : {}),
          senseIds: passage?.senseIds ?? [...new Set(questions.flatMap((q) => q.senseIds))],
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
    setRound((r) => r + 1)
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

      {passage && !isCloze(passage) ? (
        <article className="panel passage-article">
          <p className="card-kicker">
            {languageName(passage.lang)}
            {!saved ? ` · ${m.ephemeralTag}` : ''}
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
            {languageName(passage?.lang ?? questions[0]?.lang ?? '')}
            {!saved ? ` · ${m.ephemeralTag}` : ''}
          </p>
          <h2 lang={passage?.lang}>{title}</h2>
        </div>
      )}

      {graded && score && (
        <div className="panel reading-report" role="status">
          <h3>{m.report}</h3>
          <p className="reading-report-score tabular">{m.reportLine(score.correct, score.total)}</p>
          {!!masteryUpdated && <p className="muted small">{m.masteryUpdated(masteryUpdated)}</p>}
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

                {exercise.kind === 'blank' && question.options && question.options.length > 0 && (
                  <div className="cloze-pool" role="group" aria-label={m.pool}>
                    {seededShuffle(question.options, question.id).map((word, wi) => {
                      const values = blanks[question.id] ?? []
                      const used = values.filter((v) => v === word).length > 0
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

/** 即時練習：讓 LLM 當場出一組（Prompt Bridge），貼回就直接作答；做完再決定要不要存。 */
function InstantForm({
  kind,
  settings,
  updateSettings,
  onStart,
}: {
  kind: ReadingKind
  settings: Settings
  updateSettings: UpdateSettings
  onStart: (set: ReadingSet) => void
}) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const { systemLang } = settings
  const [lang, setLang] = useState(settings.lastLang)
  const [notes, setNotes] = useState('')
  const [material, setMaterial] = useState('')
  const [distractors, setDistractors] = useState(0)
  const [count, setCount] = useState(kind === 'cloze' ? 8 : kind === 'building' ? 6 : 4)
  const [types, setTypes] = useState<QuestionType[]>(['mcq', 'fill_in_blank'])
  const [copied, setCopied] = useState(false)
  const [reply, setReply] = useState('')
  const [error, setError] = useState<string>()
  const max = kind === 'cloze' ? 20 : kind === 'building' ? 15 : 10

  const copyPrompt = async () => {
    const text = buildReadingPrompt(
      {
        kind,
        lang,
        systemLang,
        notes,
        count,
        types: kind === 'reading' ? types : undefined,
        passage: kind !== 'building' && material.trim() ? { body: material } : undefined,
        distractors: kind === 'cloze' ? distractors : undefined,
      },
      uiLang,
    )
    if (!(await copyText(text))) {
      setError(m.noClipboard)
      return false
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  const begin = () => {
    const r =
      kind === 'building'
        ? parseBuildingReply(reply, { lang, systemLang })
        : parseReadingReply(reply, { kind, lang, systemLang, passage: material.trim() ? { body: material } : undefined })
    if (!r.ok) {
      setError(r.issues.map((i) => m.issue(i.path, i.message)).join('\n'))
      return
    }
    setError(undefined)
    onStart({ passage: 'passage' in r ? (r.passage as ReadingSet['passage']) : undefined, questions: r.questions })
  }

  return (
    <div className="panel practice-form">
      <LangPicker
        label={m.lang}
        value={lang}
        onChange={(l) => {
          setLang(l)
          updateSettings({ lastLang: l })
        }}
      />
      {kind !== 'building' && (
        <label className="field">
          <span className="field-label">{m.material}</span>
          <textarea rows={3} lang={lang} value={material} placeholder={m.materialHint} onChange={(e) => setMaterial(e.target.value)} />
        </label>
      )}
      <label className="field">
        <span className="field-label">{m.notes}</span>
        <textarea rows={2} value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="reading-ai-options">
        <label className="field">
          <span className="field-label">{m.count(kind)}</span>
          <input type="number" min={1} max={max} value={count} onChange={(e) => setCount(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} />
        </label>
        {kind === 'cloze' && (
          <label className="field">
            <span className="field-label">{m.distractors}</span>
            <input type="number" min={0} max={10} value={distractors} onChange={(e) => setDistractors(Math.max(0, Math.min(10, Number(e.target.value) || 0)))} />
          </label>
        )}
      </div>
      {kind === 'reading' && (
        <div className="field">
          <span className="field-label">{m.types}</span>
          <div className="row wrap">
            {QUESTION_TYPES.map((t) => (
              <label key={t} className="check-pill">
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.length > 1 ? types.filter((x) => x !== t) : types)}
                />
                {m.typeLabels[t]}
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="row wrap">
        <button type="button" className="primary" onClick={() => void copyPrompt()}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? m.copied : m.copy}
        </button>
        <OpenLlmButtons onCopy={copyPrompt} />
      </div>
      <label className="field">
        <span className="field-label">{m.paste}</span>
        <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
      </label>
      {error && <p className="error-text pre-line">{error}</p>}
      <div className="row">
        <button type="button" className="primary" disabled={!reply.trim()} onClick={begin}>
          {m.begin}
        </button>
      </div>
    </div>
  )
}
