import { useMemo, useState } from 'react'
import { toExchangeFile } from '../../shared/exchange.ts'
import { questionSupportsSystemLang, SENTENCE_BUILDING_TAG } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { emptyContent, QUESTION_TYPES, type PracticeSession, type Question, type ReviewState } from '../../shared/model.ts'
import type { QuestionType } from '../../shared/questionBridge.ts'
import { buildReadingPrompt, isCloze, parseBuildingReply, parseReadingReply, passageVisibleIn, type ReadingKind } from '../../shared/readingBridge.ts'
import { api } from '../api.ts'
import { copyText } from '../clipboard.ts'
import { WordTargetPicker } from '../components/WordTargetPicker.tsx'
import { targetText, type WordTarget } from '../wordTargets.ts'
import { Icon, type IconName } from '../components/Icon.tsx'
import { LangPicker } from '../components/LangPicker.tsx'
import { ModeCards } from '../components/ModeCards.tsx'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { useMessages, useUiLang } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { ReadingCreate, type ReadingSet } from './ReadingCreate.tsx'
import { QuestionSetRunner } from '../components/QuestionSetRunner.tsx'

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
      instant: '讓 LLM 當場出一組，直接作答；做完看報告，再勾選要存哪些題。',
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
      instant: 'Have an LLM write a set on the spot and answer it; see the report, then tick which questions to save.',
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
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenPacks: () => void
}


const isBuilding = (q: Question) => q.tags.includes(SENTENCE_BUILDING_TAG)

/**
 * 閱讀（零 AI 依賴的題庫練習＋用 Prompt Bridge 的即時練習與出題）。
 * 先選模式（閱讀測驗、克漏字、句子重組），再選題庫練習、即時練習或新增練習題。
 * 一組題目一起作答與計分，紀錄存在 practiceSessions（不進複習排程）。
 * 系統語言：只顯示這個系統語言看得到的題目；文章有看得到的題目才顯示（passageVisibleIn）。
 */
export function ReadingView({ graph, progress, practiceSessions, settings, updateSettings, onChange, onOpenPacks }: Props) {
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
    const { passage, questions } = run.set
    const title = passage?.title ?? m.buildingTitle
    return (
      <QuestionSetRunner
        set={run.set}
        graph={graph}
        settings={settings}
        title={title}
        ephemeral={run.ephemeral}
        onBack={() => setRun(undefined)}
        onSaveSelected={save}
        onRecord={async (score) => {
          await api.savePracticeSession({
            mode: 'reading',
            lang: passage?.lang ?? questions[0].lang,
            systemLang: settings.systemLang,
            title,
            ...(passage ? { passageId: passage.id } : {}),
            senseIds: passage?.senseIds ?? [...new Set(questions.flatMap((q) => q.senseIds))],
            score,
            reviewSource: 'static',
          })
          await onChange()
        }}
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
        <InstantForm kind={mode} graph={graph} progress={progress} settings={settings} updateSettings={updateSettings} onStart={(set) => setRun({ set, ephemeral: true })} />
      )}

      {tab === 'create' && (
        <ReadingCreate
          key={mode}
          kind={mode}
          passages={passages.filter((p) => !isCloze(p))}
          graph={graph}
          progress={progress}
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

/** 即時練習：讓 LLM 當場出一組（Prompt Bridge），貼回就直接作答；做完再決定要不要存。 */
function InstantForm({
  kind,
  graph,
  progress,
  settings,
  updateSettings,
  onStart,
}: {
  kind: ReadingKind
  graph: ContentGraph
  progress: ReviewState[]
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
  const [targets, setTargets] = useState<WordTarget[]>([])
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
        words: targets.map(targetText),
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
          setTargets([])
          updateSettings({ lastLang: l })
        }}
      />
      {kind !== 'building' && (
        <label className="field">
          <span className="field-label">{m.material}</span>
          <textarea rows={3} lang={lang} value={material} placeholder={m.materialHint} onChange={(e) => setMaterial(e.target.value)} />
        </label>
      )}
      {(kind === 'building' || !material.trim()) && (
        <WordTargetPicker
          graph={graph}
          progress={progress}
          lang={lang}
          settings={settings}
          selected={targets.map((t) => t.senseId)}
          onChange={setTargets}
        />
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
