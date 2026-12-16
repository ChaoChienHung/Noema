import { useCallback, useEffect, useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { RATING_BUTTONS, review, shouldAskMastered, toDateString, type Rating } from '../../shared/srs.ts'
import { CORRECT_RATING, WRONG_RATING, questionExercise, symbolExercise } from '../../shared/exercise.ts'
import { api, ApiError } from '../api.ts'
import { SenseGroup } from '../components/WordDetail.tsx'
import { CardPeek } from '../components/CardPeek.tsx'
import { startTrail, type Trail } from '../bookmarks.ts'
import { Icon } from '../components/Icon.tsx'
import { ExerciseCard } from '../components/ExerciseCard.tsx'
import { matchesFilter, REVIEW_TYPES, reviewItemId, type ReviewFilter, type ReviewQueue, type ReviewType } from '../reviewQueue.ts'
import { createPortal } from 'react-dom'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { senseTitle } from '../senseLabel.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { canSpeak, speak } from '../speech.ts'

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

const FILTER_LABELS: Record<ReviewFilter, string> = {
  all: '全部',
  sense: '單字卡',
  mcq: '選擇題',
  multi_select: '多選題',
  fill_in_blank: '填空題',
  transform: '句子改寫',
  symbol: '字母',
}
const RATING_CLASS: Record<Rating, string> = { 0: 'again', 1: 'again', 2: 'again', 3: 'hard', 4: 'good', 5: 'easy' }

/** 評分後卡片滑出去的時間（和 app.css 的 .flashcard.leaving 一致） */
const LEAVE_MS = 220
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function formatInterval(days: number): string {
  if (days < 30) return `${days} 天`
  if (days < 365) return `${Math.round(days / 30)} 個月`
  return `${(days / 365).toFixed(1)} 年`
}

/** 正在打字時不攔截快捷鍵。 */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

/**
 * 複習模式（SM-2 單題流）：一題一題依記憶排程複習單字卡、選擇題、填空題、句子改寫與字母。
 * 只用 SM-2 追蹤「複習中」與「已熟練（已完成）」，不另建排程任務。
 */
export function ReviewView({ graph, queue, progress, settings, updateSettings, railSlot, onChange, onOpenPacks, onOpenWords }: Props) {
  const [revealed, setRevealed] = useState(false)
  /** 從卡背點開的別張卡（書籤棧）；空的＝沒開 */
  const [peek, setPeek] = useState<Trail>([])
  const [today] = useState(() => toDateString(new Date()))
  /** 評分後這張卡正在滑出去（動畫播完才換下一張） */
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** 剛複習完、下次間隔超過一年的項目：問使用者要不要標成已熟練 */
  const [ask, setAsk] = useState<{ state: ReviewState; label: string }>()

  const { dueByFilter, totalByFilter, doneTodayTotal, sm2Counts, buriedWords } = queue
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
  }
  const current = due[0]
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

  const rate = useCallback(
    async (rating: Rating) => {
      if (!item || busy) return
      setBusy(true)
      try {
        // 送出評分的同時讓卡片滑出去；兩個都完成才換下一張（新卡用 key 重新掛上，從右邊滑進來）
        const isCard = currentType === 'sense'
        setLeaving(isCard)
        const [next] = await Promise.all([
          api.review(item.itemType, item.itemId, rating, settings.reviewAnchor),
          isCard ? wait(LEAVE_MS) : undefined,
        ])
        if (shouldAskMastered(next)) setAsk({ state: next, label: currentLabel })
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
    [item, busy, onChange, currentLabel, settings.reviewAnchor, currentType],
  )

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !item || current?.kind !== 'sense' || peek.length) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setRevealed(true)
      } else if (revealed) {
        const button = RATING_BUTTONS[Number(e.key) - 1]
        if (button) {
          e.preventDefault()
          void rate(button.rating)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item, revealed, rate, current?.kind, peek.length])

  const progressRatio = doneTodayTotal + dueByFilter.all.length ? doneTodayTotal / (doneTodayTotal + dueByFilter.all.length) : 1

  async function answerAsk(mastered: boolean) {
    if (!ask) return
    const { itemType, itemId } = ask.state
    setAsk(undefined)
    if (!mastered) return
    try {
      await api.setMastered({ itemType, itemId }, true)
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    }
  }

  const askPanel = ask && (
    <div className="graduation" role="status">
      <span className="empty-icon">
        <Icon name="sparkle" size={20} />
      </span>
      <div className="graduation-text">
        <p>
          <strong>{ask.label}</strong> 的下次複習已經在一年以後了。
        </p>
        <p className="muted small">標成已熟練就不再出現在複習裡；之後可以在「卡庫」（字母與題目在「內容」）取消。</p>
      </div>
      <div className="row">
        <button className="primary" onClick={() => void answerAsk(true)}>
          標成已熟練
        </button>
        <button onClick={() => void answerAsk(false)}>繼續複習</button>
      </div>
    </div>
  )

  const rail = (
    <>
      {types.length > 1 && (
        <FilterPicker<ReviewType>
          label="題型"
          options={types.map((t) => ({ value: t, label: FILTER_LABELS[t], count: dueByFilter[t].length }))}
          selected={chosen}
          onChange={(reviewTypes) => {
            updateSettings({ reviewTypes })
            setRevealed(false)
          }}
          onSelectAll={showAll}
        />
      )}
      <div className="rail-stats">
        <span className="filter-picker-label">今天</span>
        {totalByFilter.all > 0 && (
          <div className="session-progress" title={`今天已複習 ${doneTodayTotal} 題，還有 ${dueByFilter.all.length} 題`}>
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
            <dt>到期</dt>
            <dd>{due.length}</dd>
          </div>
          <div>
            <dt>學習中</dt>
            <dd>{sm2Counts.learning}</dd>
          </div>
          <div>
            <dt>已熟練</dt>
            <dd>{sm2Counts.mastered}</dd>
          </div>
        </dl>
        {buriedWords > 0 && <p className="muted small">同一個詞今天只出一張，{buriedWords} 張延到明天。</p>}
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
              <h2>今天的{only === 'all' ? '複習' : FILTER_LABELS[only]}都完成了</h2>
              <p className="muted">
                共 {total} {only === 'sense' ? '張' : '題'}，明天再來。
              </p>
              {!allTypes && dueByFilter.all.length > 0 && (
                <button className="primary" onClick={showAll}>
                  看全部題型（還有 {dueByFilter.all.length} 項到期）
                </button>
              )}
            </>
          ) : (
            <>
              <h2>
                {chosen.length === 0 ? '沒有選題型' : `還沒有${only === 'all' ? '複習項目' : FILTER_LABELS[only]}`}
              </h2>
              <p className="muted">
                {chosen.length === 0
                  ? '在右邊的「題型」選要複習哪些。'
                  : only === 'sense'
                  ? '到「卡庫」新增單字，或載入內容包。'
                  : '「卡庫」新增的單字卡、「內容」頁的字母與題目，會依 SM-2 排程回到這裡。'}
              </p>
              <div className="row">
                {!allTypes ? (
                  <button className="primary" onClick={showAll}>
                    查看全部
                  </button>
                ) : (
                  <>
                    <button className="primary" onClick={onOpenWords}>
                      前往卡庫新增單字
                    </button>
                    <button onClick={onOpenPacks}>前往內容頁</button>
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
    const previousReps = previous?.repetitions ?? 0
    const exercise =
      current.kind === 'symbol'
        ? symbolExercise(current.symbol, graph.content.symbols, previousReps)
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
              setBusy(true)
              api
                .review(item.itemType, item.itemId, correct ? CORRECT_RATING : WRONG_RATING, settings.reviewAnchor)
                .then((next) => {
                  setError(undefined)
                  if (shouldAskMastered(next)) setAsk({ state: next, label: currentLabel })
                })
                .catch((err) => setError(err instanceof ApiError ? err.message : String(err)))
                .finally(() => setBusy(false))
            }}
            onNext={() => void onChange()}
          />
        ) : (
          <p className="muted">這個項目沒有足夠的資料出題。</p>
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
      <p className="card-kicker">{languageName(word.lexeme.lang)} · 單字卡</p>
      <div className="card-front" lang={word.lexeme.lang}>
        {senseTitle(graph, word)}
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
      {others > 0 && <p className="muted small">「{word.lexeme.form}」還有 {others} 個其他意思，在卡庫裡看。</p>}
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
                aria-label={`播放 ${spoken}`}
                title="播放"
                tabIndex={revealed ? -1 : 0}
                onClick={() => speak(spoken, word.lexeme.lang)}
              >
                <Icon name="volume" />
              </button>
            )}
          </div>
          <div className="flashcard-face flashcard-back" aria-hidden={!revealed}>
            <div className="flashcard-back-head">
              <p className="card-kicker">{languageName(word.lexeme.lang)} · 單字卡</p>
              {/* 詳細單字卡：彈出視窗裡看整個詞（所有意思、局部圖），和卡庫一樣 */}
              <button
                type="button"
                className="ghost-button small"
                tabIndex={revealed ? 0 : -1}
                onClick={() => setPeek(startTrail({ lexemeId: word.lexeme.id, senseId: word.sense.id }))}
              >
                <Icon name="expand" size={14} /> 詳細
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
      />

      {revealed ? (
        <div className="rating">
          {RATING_BUTTONS.map((b, i) => (
            <button
              key={b.rating}
              className={`rate ${RATING_CLASS[b.rating]}`}
              disabled={busy}
              onClick={() => void rate(b.rating)}
            >
              <span className="rate-label">{b.label}</span>
              <span className="rate-interval">{formatInterval(review(previous, item, b.rating).intervalDays)}</span>
              <kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
      ) : (
        <button className="primary reveal" onClick={() => setRevealed(true)}>
          顯示答案 <kbd>Space</kbd>
        </button>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}
