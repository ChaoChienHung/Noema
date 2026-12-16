import { useCallback, useEffect, useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { RATING_BUTTONS, review, shouldAskMastered, type Rating } from '../../shared/srs.ts'
import { CORRECT_RATING, WRONG_RATING, questionExercise, symbolExercise } from '../../shared/exercise.ts'
import { api, ApiError } from '../api.ts'
import { SenseGroup } from '../components/WordDetail.tsx'
import { Icon } from '../components/Icon.tsx'
import { ExerciseCard } from '../components/ExerciseCard.tsx'
import { reviewItemId, type ReviewFilter, type ReviewQueue } from '../reviewQueue.ts'
import { senseTitle } from '../senseLabel.ts'
import type { Settings } from '../settings.ts'
import { canSpeak, speak } from '../speech.ts'

interface Props {
  graph: ContentGraph
  queue: ReviewQueue
  progress: ReviewState[]
  settings: Settings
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
export function ReviewView({ graph, queue, progress, settings, onChange, onOpenPacks, onOpenWords }: Props) {
  const { learnLang } = settings
  const [filter, setFilter] = useState<ReviewFilter>('all')
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** 剛複習完、下次間隔超過一年的項目：問使用者要不要標成已熟練 */
  const [ask, setAsk] = useState<{ state: ReviewState; label: string }>()

  const { dueByFilter, totalByFilter, doneTodayTotal, sm2Counts, buriedWords } = queue
  const visibleFilters = useMemo(
    () =>
      (['all', 'sense', 'mcq', 'multi_select', 'fill_in_blank', 'transform', 'symbol'] as const).filter(
        (f) => f === 'all' || f === 'sense' || f === 'mcq' || f === 'fill_in_blank' || totalByFilter[f] > 0,
      ),
    [totalByFilter],
  )
  const activeFilter: ReviewFilter = visibleFilters.includes(filter) ? filter : 'all'
  const total = totalByFilter[activeFilter]
  const due = dueByFilter[activeFilter]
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
        const next = await api.review(item.itemType, item.itemId, rating)
        if (shouldAskMastered(next)) setAsk({ state: next, label: currentLabel })
        setRevealed(false)
        setError(undefined)
        await onChange()
      } catch (err) {
        setError(err instanceof ApiError ? err.message : String(err))
      } finally {
        setBusy(false)
      }
    },
    [item, busy, onChange, currentLabel],
  )

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !item || current?.kind !== 'sense') return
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
  }, [item, revealed, rate, current?.kind])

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
        <p className="muted small">標成已熟練就不再出現在複習裡；之後可以在「詞庫」（字母與題目在「內容」）取消。</p>
      </div>
      <div className="row">
        <button className="primary" onClick={() => void answerAsk(true)}>
          標成已熟練
        </button>
        <button onClick={() => void answerAsk(false)}>繼續複習</button>
      </div>
    </div>
  )

  const toolbar = (
    <>
      {askPanel}
      <div className="review-toolbar">
        <div className="segmented" role="tablist" aria-label="複習題型">
          {visibleFilters.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={activeFilter === f}
              className={activeFilter === f ? 'active' : ''}
              onClick={() => {
                setFilter(f)
                setRevealed(false)
              }}
            >
              {FILTER_LABELS[f]}
              <span className="count">{dueByFilter[f].length}</span>
            </button>
          ))}
        </div>
        <div className="review-meta-row">
          <span className="muted small tabular">
            複習中 {sm2Counts.learning} · 今日到期 {sm2Counts.due} · 已熟練 {sm2Counts.mastered}
            {buriedWords > 0 && (
              <span title="同一個詞今天只出一張單字卡，其他意思明天再複習"> · 同詞延到明天 {buriedWords}</span>
            )}
          </span>
          {totalByFilter.all > 0 && (
            <div className="session-progress" title={`今天已複習 ${doneTodayTotal} 題，還有 ${dueByFilter.all.length} 題`}>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${Math.round(progressRatio * 100)}%` }} />
              </div>
              <span className="muted small">
                {doneTodayTotal} / {doneTodayTotal + dueByFilter.all.length}
              </span>
            </div>
          )}
        </div>
      </div>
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
              <h2>今天的{activeFilter === 'all' ? '單題複習' : FILTER_LABELS[activeFilter]}都完成了</h2>
              <p className="muted">
                {languageName(learnLang)} 共 {total} {activeFilter === 'sense' ? '張' : '題'}，明天再來。
              </p>
              {activeFilter !== 'all' && dueByFilter.all.length > 0 && (
                <button className="primary" onClick={() => setFilter('all')}>
                  切回「全部」（還有 {dueByFilter.all.length} 項到期）
                </button>
              )}
            </>
          ) : (
            <>
              <h2>
                還沒有 {languageName(learnLang)} 的{activeFilter === 'all' ? '複習項目' : FILTER_LABELS[activeFilter]}
              </h2>
              <p className="muted">
                {activeFilter === 'sense'
                  ? '到「詞庫」新增單字，或載入內容包。'
                  : '「詞庫」新增的單字卡、「內容」頁的字母與題目，會依 SM-2 排程回到這裡。'}
              </p>
              <div className="row">
                {activeFilter !== 'all' ? (
                  <button className="primary" onClick={() => setFilter('all')}>
                    查看全部
                  </button>
                ) : (
                  <>
                    <button className="primary" onClick={onOpenWords}>
                      前往詞庫新增單字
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
                .review(item.itemType, item.itemId, correct ? CORRECT_RATING : WRONG_RATING)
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
      <p className="card-kicker">{languageName(learnLang)} · 單字卡</p>
      <div className="card-front" lang={learnLang}>
        {senseTitle(graph, word)}
      </div>
      {context && (
        <p className="card-context" lang={learnLang}>
          {context}
        </p>
      )}
    </>
  )
  const back = (
    <>
      <ol className="sense-groups compact">
        <SenseGroup graph={graph} word={word} settings={settings} compact />
      </ol>
      {others > 0 && <p className="muted small">「{word.lexeme.form}」還有 {others} 個其他意思，在詞庫裡看。</p>}
    </>
  )

  return (
    <section className="review">
      {toolbar}
      <article className={revealed ? 'flashcard revealed' : 'flashcard'}>
        <div className="flashcard-front">
          {front}
          {canSpeak() && spoken && (
            <button
              className="icon-button speak"
              aria-label={`播放 ${spoken}`}
              title="播放"
              onClick={() => speak(spoken, learnLang)}
            >
              <Icon name="volume" />
            </button>
          )}
        </div>
        {revealed && <div className="flashcard-back">{back}</div>}
      </article>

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
