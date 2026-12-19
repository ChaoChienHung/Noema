import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { GRADE_BUTTONS, GRADE_LABELS, MAX_MASTERY_LEVEL, masteryOf, review, toDateString, type Grade } from '../../shared/srs.ts'
import { CORRECT_GRADE, WRONG_GRADE, questionExercise, symbolExercise } from '../../shared/exercise.ts'
import { api, ApiError } from '../api.ts'
import { SenseGroup } from '../components/WordDetail.tsx'
import { CardPeek } from '../components/CardPeek.tsx'
import { usePeek } from '../peek.ts'
import { startTrail } from '../bookmarks.ts'
import { Icon } from '../components/Icon.tsx'
import { ExerciseCard } from '../components/ExerciseCard.tsx'
import { QuestionCoach } from '../components/QuestionCoach.tsx'
import { matchesFilter, REVIEW_TYPES, reviewItemId, type ReviewFilter, type ReviewItem, type ReviewQueue, type ReviewType } from '../reviewQueue.ts'
import { createPortal } from 'react-dom'
import { FilterPicker } from '../components/FilterPicker.tsx'
import type { Settings, UpdateSettings } from '../settings.ts'
import { canSpeak, speak } from '../speech.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    filters: { all: '全部', sense: '單字卡', mcq: '選擇題', multi_select: '多選題', fill_in_blank: '填空題', transform: '句子改寫', symbol: '字母' } as Record<ReviewFilter, string>,
    days: (n: number) => `${n} 天`,
    months: (n: number) => `${n} 個月`,
    years: (n: string) => `${n} 年`,
    graduate: (label: ReactNode) => <>{label} 已熟練了！</>,
    graduateHint: '已熟練的卡照樣留在複習裡，大約每半年出現一次。不想再複習可以在「卡庫」封存（字母與題目在「內容」）。',
    gotIt: '知道了',
    types: '題型',
    today: '今天',
    progress: (done: number, left: number) => `今天已複習 ${done} 題，還有 ${left} 題`,
    due: '到期',
    reviewing: '複習中',
    mastered: '已熟練',
    buried: (n: number) => `同一個詞今天只出一張，${n} 張延到明天。`,
    allDone: (what: string | undefined) => `今天的${what ?? '複習'}都完成了`,
    total: (n: number, cards: boolean) => `共 ${n} ${cards ? '張' : '題'}，明天再來。`,
    showAllDue: (n: number) => `看全部題型（還有 ${n} 項到期）`,
    noneChosen: '沒有選題型',
    nothingYet: (what: string | undefined) => `還沒有${what ?? '複習項目'}`,
    chooseTypes: '在右邊的「題型」選要複習哪些。',
    addWords: '到「卡庫」新增單字，或載入內容包。',
    howItWorks: '「卡庫」新增的單字卡、「內容」頁的字母與題目，會依記憶排程（FSRS）回到這裡。',
    showAll: '查看全部',
    goWords: '前往卡庫新增單字',
    goPacks: '前往內容頁',
    noExercise: '這個項目沒有足夠的資料出題。',
    card: '單字卡',
    otherSenses: (form: string, n: number) => `「${form}」還有 ${n} 個其他意思，在卡庫裡看。`,
    play: (text: string) => `播放 ${text}`,
    playTitle: '播放',
    details: '詳細',
    reveal: '顯示答案',
  },
  en: {
    filters: { all: 'All', sense: 'Word cards', mcq: 'Multiple choice', multi_select: 'Select all', fill_in_blank: 'Fill in the blank', transform: 'Rewrite', symbol: 'Letters' } as Record<ReviewFilter, string>,
    days: (n: number) => `${n}d`,
    months: (n: number) => `${n}mo`,
    years: (n: string) => `${n}y`,
    graduate: (label: ReactNode) => <>{label} is mastered!</>,
    graduateHint: 'Mastered cards stay in review and come back about every six months. To stop reviewing one, archive it in Library (letters and questions in Content).',
    gotIt: 'Got it',
    types: 'Types',
    today: 'Today',
    progress: (done: number, left: number) => `${done} reviewed today, ${left} to go`,
    due: 'Due',
    reviewing: 'Reviewing',
    mastered: 'Mastered',
    buried: (n: number) => `One card per word per day; ${n} moved to tomorrow.`,
    allDone: (what: string | undefined) => `${what ? `${what}: all` : 'All'} done for today`,
    total: (n: number, cards: boolean) => `${n} ${cards ? 'card' : 'item'}${n === 1 ? '' : 's'}. See you tomorrow.`,
    showAllDue: (n: number) => `Show all types (${n} more due)`,
    noneChosen: 'No types selected',
    nothingYet: (what: string | undefined) => `No ${what?.toLowerCase() ?? 'review items'} yet`,
    chooseTypes: 'Pick what to review under “Types” on the right.',
    addWords: 'Add words in Library, or load a content pack.',
    howItWorks: 'Word cards from Library and letters and questions from Content come back here on a memory schedule (FSRS).',
    showAll: 'Show all',
    goWords: 'Add words in Library',
    goPacks: 'Go to Content',
    noExercise: "There isn't enough data to make an exercise from this item.",
    card: 'Word card',
    otherSenses: (form: string, n: number) => `“${form}” has ${n} other meaning${n === 1 ? '' : 's'}; see them in Library.`,
    play: (text: string) => `Play ${text}`,
    playTitle: 'Play',
    details: 'Details',
    reveal: 'Show answer',
  },
})

interface Props {
  graph: ContentGraph
  queue: ReviewQueue
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  /** 右邊篩選欄的位置：題型篩選、統計與今天的進度放這裡 */
  railSlot?: HTMLElement | null
  onChange: () => Promise<void>
  onOpenPacks: () => void
  onOpenWords: () => void
}

const GRADE_CLASS: Record<Grade, string> = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' }

/** 評分後卡片滑出去的時間（和 app.css 的 .flashcard.leaving 一致） */
const LEAVE_MS = 220
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function formatInterval(days: number, m: (typeof M)['en']): string {
  if (days < 30) return m.days(days)
  if (days < 365) return m.months(Math.round(days / 30))
  return m.years((days / 365).toFixed(1))
}

/** 正在打字時不攔截快捷鍵。 */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

/**
 * 複習模式（單題流）：一題一題依記憶排程（FSRS）複習單字卡、選擇題、填空題、句子改寫與字母。
 * 卡片剛升到已熟練（熟練度 6）時提示一下；已熟練只是標記，照樣排程。
 */
export function ReviewView({ graph, queue, progress, settings, updateSettings, railSlot, onChange, onOpenPacks, onOpenWords }: Props) {
  const m = useMessages(M)
  const FILTER_LABELS = m.filters
  const gradeLabels = useMessages(GRADE_LABELS)
  const [revealed, setRevealed] = useState(false)
  /** 從卡背點開的別張卡（書籤棧）；空的＝沒開 */
  const { trail: peek, setTrail: setPeek, addRequest } = usePeek(graph)
  const [today] = useState(() => toDateString(new Date()))
  /** 評分後這張卡正在滑出去（動畫播完才換下一張） */
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** 剛升到已熟練的項目：提示一下 */
  const [ask, setAsk] = useState<{ label: string }>()
  /** 練習題按「檢查」後鎖定在畫面上看解析，同時立刻同步進度；按繼續才解除 */
  const [pinned, setPinned] = useState<ReviewItem>()

  const { dueByFilter, totalByFilter, doneTodayTotal, reviewCounts, buriedWords } = queue
  // 題型篩選（多選）：只列有題目的題型；沒存是全部題型
  const types = useMemo(() => REVIEW_TYPES.filter((t) => totalByFilter[t] > 0), [totalByFilter])
  const chosen = useMemo(
    () => (settings.reviewTypes ? types.filter((t) => settings.reviewTypes!.includes(t)) : [...types]),
    [types, settings.reviewTypes],
  )
  const allTypes = chosen.length === types.length
  /** 只選了一種題型時用它的名稱（說明文字用） */
  const only: ReviewFilter = chosen.length === 1 ? chosen[0] : 'all'
  const total = chosen.reduce((n, t) => n + totalByFilter[t], 0)
  const due = useMemo(
    () => (allTypes ? dueByFilter.all : dueByFilter.all.filter((i) => chosen.some((t) => matchesFilter(i, t)))),
    [allTypes, chosen, dueByFilter.all],
  )
  const showAll = () => {
    updateSettings({ reviewTypes: undefined })
    setRevealed(false)
    setPinned(undefined)
  }
  const current = pinned ?? due[0]
  const currentId = current === undefined ? undefined : reviewItemId(current)
  const currentType = current?.kind
  const item = useMemo(
    () =>
      currentId === undefined || currentType === undefined
        ? undefined
        : { itemType: currentType, itemId: currentId },
    [currentId, currentType],
  )
  const currentLabel =
    current === undefined
      ? ''
      : current.kind === 'symbol'
        ? current.symbol.symbol
        : current.kind === 'question'
          ? current.question.prompt
          : current.word.lexeme.form
  const previous = item ? progress.find((s) => reviewKey(s) === reviewKey(item)) : undefined

  /** 這次評分讓卡片升到已熟練時提示 */
  const noteMastered = useCallback(
    (next: ReviewState) => {
      if (masteryOf(previous) < MAX_MASTERY_LEVEL && masteryOf(next) >= MAX_MASTERY_LEVEL) setAsk({ label: currentLabel })
    },
    [previous, currentLabel],
  )

  const rate = useCallback(
    async (grade: Grade) => {
      if (!item || busy) return
      setBusy(true)
      try {
        // 送出評分的同時讓卡片滑出去；兩個都完成才換下一張（新卡用 key 重新掛上，從右邊滑進來）
        const isCard = currentType === 'sense'
        setLeaving(isCard)
        const [next] = await Promise.all([
          api.review(item.itemType, item.itemId, grade, settings.reviewAnchor),
          isCard ? wait(LEAVE_MS) : undefined,
        ])
        noteMastered(next)
        setError(undefined)
        await onChange()
        setRevealed(false)
      } catch (err) {
        setError(err instanceof ApiError ? err.message : String(err))
      } finally {
        setBusy(false)
        setLeaving(false)
      }
    },
    [item, busy, onChange, noteMastered, settings.reviewAnchor, currentType],
  )

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !item || current?.kind !== 'sense' || peek.length) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed) {
        const button = GRADE_BUTTONS[Number(e.key) - 1]
        if (button) {
          e.preventDefault()
          void rate(button)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, revealed, rate, current?.kind, peek.length])

  const progressRatio = doneTodayTotal + dueByFilter.all.length ? doneTodayTotal / (doneTodayTotal + dueByFilter.all.length) : 1

  const askPanel = ask && (
    <div className="graduation" role="status">
      <span className="empty-icon">
        <Icon name="sparkle" size={20} />
      </span>
      <div className="graduation-text">
        <p>
          {m.graduate(<strong>{ask.label}</strong>)}
        </p>
        <p className="muted small">{m.graduateHint}</p>
      </div>
      <div className="row">
        <button className="primary" onClick={() => setAsk(undefined)}>
          {m.gotIt}
        </button>
      </div>
    </div>
  )

  const rail = (
    <>
      {types.length > 1 && (
        <FilterPicker<ReviewType>
          label={m.types}
          options={types.map((t) => ({ value: t, label: FILTER_LABELS[t], count: dueByFilter[t].length }))}
          selected={chosen}
          onChange={(reviewTypes) => {
            updateSettings({ reviewTypes })
            setRevealed(false)
            setPinned(undefined)
          }}
          onSelectAll={showAll}
        />
      )}
      <div className="rail-stats">
        <span className="filter-picker-label">{m.today}</span>
        {totalByFilter.all > 0 && (
          <div className="session-progress" title={m.progress(doneTodayTotal, dueByFilter.all.length)}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.round(progressRatio * 100)}%` }} />
            </div>
            <span className="muted small tabular">
              {doneTodayTotal} / {doneTodayTotal + dueByFilter.all.length}
            </span>
          </div>
        )}
        <dl className="rail-numbers tabular">
          <div>
            <dt>{m.due}</dt>
            <dd>{due.length}</dd>
          </div>
          <div>
            <dt>{m.reviewing}</dt>
            <dd>{reviewCounts.reviewing}</dd>
          </div>
          <div>
            <dt>{m.mastered}</dt>
            <dd>{reviewCounts.mastered}</dd>
          </div>
        </dl>
        {buriedWords > 0 && <p className="muted small">{m.buried(buriedWords)}</p>}
      </div>
    </>
  )

  const toolbar = (
    <>
      {railSlot && createPortal(rail, railSlot)}
      {askPanel}
    </>
  )

  if (!current || !item) {
    return (
      <section className="review">
        {toolbar}
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name={total ? 'check' : 'package'} size={28} />
          </span>
          {total ? (
            <>
              <h2>{m.allDone(only === 'all' ? undefined : FILTER_LABELS[only])}</h2>
              <p className="muted">
                {m.total(total, only === 'sense')}
              </p>
              {!allTypes && dueByFilter.all.length > 0 && (
                <button className="primary" onClick={showAll}>
                  {m.showAllDue(dueByFilter.all.length)}
                </button>
              )}
            </>
          ) : (
            <>
              <h2>
                {chosen.length === 0 ? m.noneChosen : m.nothingYet(only === 'all' ? undefined : FILTER_LABELS[only])}
              </h2>
              <p className="muted">
                {chosen.length === 0
                  ? m.chooseTypes
                  : only === 'sense'
                  ? m.addWords
                  : m.howItWorks}
              </p>
              <div className="row">
                {!allTypes ? (
                  <button className="primary" onClick={showAll}>
                    {m.showAll}
                  </button>
                ) : (
                  <>
                    <button className="primary" onClick={onOpenWords}>
                      {m.goWords}
                    </button>
                    <button onClick={onOpenPacks}>{m.goPacks}</button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    )
  }

  if (current.kind === 'symbol' || current.kind === 'question') {
    const previousReps = previous?.reps ?? 0
    const exercise =
      current.kind === 'symbol'
        ? symbolExercise(current.symbol, graph.content.symbols, previousReps, settings.systemLang)
        : questionExercise(current.question, { graph, systemLang: settings.systemLang })
    return (
      <section className="review">
        {toolbar}
        {exercise ? (
          <ExerciseCard
            key={`${current.kind}-${currentId}`}
            exercise={exercise}
            busy={busy}
            onAnswered={(correct) => {
              // 鎖定目前這題讓回饋留在畫面上，同時立即寫入並刷新 App 進度，
              // 避免沒按繼續就切去其他分頁、回來後又重新問同一題。
              setPinned(current)
              setBusy(true)
              api
                .review(item.itemType, item.itemId, correct ? CORRECT_GRADE : WRONG_GRADE, settings.reviewAnchor)
                .then(async (next) => {
                  setError(undefined)
                  noteMastered(next)
                  await onChange()
                })
                .catch((err) => setError(err instanceof ApiError ? err.message : String(err)))
                .finally(() => setBusy(false))
            }}
            onNext={() => setPinned(undefined)}
            coach={
              current.kind === 'question'
                ? ({ correct, userAnswer }) => (
                    <QuestionCoach
                      graph={graph}
                      settings={settings}
                      question={current.question}
                      passage={graph.content.passages.find((p) => p.id === current.question.passageId)}
                      userAnswer={userAnswer}
                      correct={correct}
                      onSaved={onChange}
                    />
                  )
                : undefined
            }
          />
        ) : (
          <p className="muted">{m.noExercise}</p>
        )}
        {error && <p className="error-text">{error}</p>}
      </section>
    )
  }

  const word = current.word
  const spoken = word.lexeme.form
  // 一詞多義時，正面只有詞會分不出是哪個意思，所以附上這個詞義的第一個例句當作語境
  const context = word.sense.examples[0]?.text
  const others = graph.sensesOf(word.lexeme.id).length - 1
  const front = (
    <>
      <p className="card-kicker">{languageName(word.lexeme.lang)} · {m.card}</p>
      {/* 單字卡只寫詞，不加 ①②：要分辨是哪個意思時看下面的例句 */}
      <div className="card-front" lang={word.lexeme.lang}>
        {word.lexeme.form}
      </div>
      {context && (
        <p className="card-context" lang={word.lexeme.lang}>
          {context}
        </p>
      )}
    </>
  )
  const back = (
    <>
      <ol className="sense-groups compact">
        <SenseGroup
          graph={graph}
          word={word}
          settings={settings}
          compact
          onNavigate={(senseId) => {
            const sense = graph.sense(senseId)
            if (sense) setPeek(startTrail({ lexemeId: sense.lexemeId, senseId }))
          }}
        />
      </ol>
      {others > 0 && <p className="muted small">{m.otherSenses(word.lexeme.form, others)}</p>}
    </>
  )

  return (
    <section className="review">
      {toolbar}
      {/* 正反面同一個大小；背面內容長就在卡片裡往下捲。換卡時用 key 重新掛上，播進場動畫 */}
      <article key={currentId} className={`flashcard${revealed ? ' revealed' : ''}${leaving ? ' leaving' : ''}`}>
        <div className="flashcard-inner">
          <div className="flashcard-face flashcard-front" aria-hidden={revealed}>
            {front}
            {canSpeak() && spoken && (
              <button
                className="icon-button speak"
                aria-label={m.play(spoken)}
                title={m.playTitle}
                tabIndex={revealed ? -1 : 0}
                onClick={() => speak(spoken, word.lexeme.lang)}
              >
                <Icon name="volume" />
              </button>
            )}
          </div>
          <div className="flashcard-face flashcard-back" aria-hidden={!revealed}>
            <div className="flashcard-back-head">
              <p className="card-kicker">{languageName(word.lexeme.lang)} · {m.card}</p>
              {/* 詳細單字卡：彈出視窗裡看整個詞（所有意思、局部圖），和卡庫一樣 */}
              <button
                type="button"
                className="ghost-button small"
                tabIndex={revealed ? 0 : -1}
                onClick={() => setPeek(startTrail({ lexemeId: word.lexeme.id, senseId: word.sense.id }))}
              >
                <Icon name="expand" size={14} /> {m.details}
              </button>
            </div>
            {back}
          </div>
        </div>
      </article>
      <CardPeek
        graph={graph}
        settings={settings}
        progress={progress}
        today={today}
        trail={peek}
        onTrail={setPeek}
        onChange={onChange}
        addRequest={addRequest}
        updateSettings={updateSettings}
      />

      {revealed ? (
        <div className="rating">
          {GRADE_BUTTONS.map((grade, i) => (
            <button
              key={grade}
              className={`rate ${GRADE_CLASS[grade]}`}
              disabled={busy}
              onClick={() => void rate(grade)}
            >
              <span className="rate-label">{gradeLabels[grade]}</span>
              <span className="rate-interval">{formatInterval(review(previous, item, grade).intervalDays, m)}</span>
              <kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
      ) : (
        <button className="primary reveal" onClick={() => setRevealed(true)}>
          {m.reveal} <kbd>Space</kbd>
        </button>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}
