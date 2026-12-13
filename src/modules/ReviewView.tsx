import { useCallback, useEffect, useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { RATING_BUTTONS, review, shouldAskMastered, type Rating } from '../../shared/srs.ts'
import { CORRECT_RATING, WRONG_RATING, questionExercise, symbolExercise } from '../../shared/exercise.ts'
import { api, ApiError } from '../api.ts'
import { ConceptDetail } from '../components/ConceptDetail.tsx'
import { Icon } from '../components/Icon.tsx'
import { ExerciseCard } from '../components/ExerciseCard.tsx'
import { exerciseItemId, type Deck, type ReviewQueue } from '../reviewQueue.ts'
import type { Settings } from '../settings.ts'
import { canSpeak, speak } from '../speech.ts'

interface Props {
  graph: ContentGraph
  queue: ReviewQueue
  progress: ReviewState[]
  settings: Settings
  onChange: () => Promise<void>
  onOpenPacks: () => void
  onOpenRoadmap: () => void
}

const DECK_LABELS: Record<Deck, string> = { exercise: '練習題', concept: '單字卡' }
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
 * 複習分兩副牌：練習題（學習路線上練過的字母與文法題，依內容換題型）與單字卡（學習語言裡有詞的概念）。
 * 沒選擇時，練習題還有到期的就先出練習題。單字卡快捷鍵：空白鍵翻面，1–4 評分。
 */
export function ReviewView({ graph, queue, progress, settings, onChange, onOpenPacks, onOpenRoadmap }: Props) {
  const { learnLang } = settings
  const [chosenDeck, setChosenDeck] = useState<Deck>()
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** 剛複習完、下次間隔超過一年的項目：問使用者要不要標成已熟練 */
  const [ask, setAsk] = useState<{ state: ReviewState; label: string }>()

  const { exercises, concepts, dueExercises, dueConcepts, doneToday } = queue
  const deck: Deck = chosenDeck ?? (dueExercises.length ? 'exercise' : 'concept')
  const total = deck === 'exercise' ? exercises.length : concepts.length
  const due = deck === 'exercise' ? dueExercises : dueConcepts
  const current = due[0]
  const currentId = current === undefined ? undefined : 'itemType' in current ? exerciseItemId(current) : current.id
  const currentType = current === undefined ? undefined : 'itemType' in current ? current.itemType : 'concept'
  const item = useMemo(
    () =>
      currentId === undefined || currentType === undefined
        ? undefined
        : currentType === 'concept'
          ? { itemType: 'concept' as const, itemId: currentId, lang: learnLang }
          : { itemType: currentType, itemId: currentId },
    [currentId, currentType, learnLang],
  )
  const currentLabel =
    current === undefined
      ? ''
      : 'itemType' in current
        ? current.itemType === 'symbol'
          ? current.symbol.symbol
          : current.question.prompt
        : graph
            .wordsFor(current.id, learnLang)
            .map((w) => w.lexeme.form)
            .join(' / ')
  const previous = item ? progress.find((s) => reviewKey(s) === reviewKey(item)) : undefined

  const rate = useCallback(
    async (rating: Rating) => {
      if (!item || busy) return
      setBusy(true)
      try {
        const next = await api.review(item.itemType, item.itemId, rating, 'lang' in item ? item.lang : undefined)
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
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !item || deck !== 'concept') return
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
  }, [item, revealed, rate, deck])

  const done = doneToday[deck]
  const progressRatio = done + due.length ? done / (done + due.length) : 1
  async function answerAsk(mastered: boolean) {
    if (!ask) return
    const { itemType, itemId, lang } = ask.state
    setAsk(undefined)
    if (!mastered) return
    try {
      await api.setMastered({ itemType, itemId, lang }, true)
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
        <p className="muted small">標成已熟練就不再出現在複習裡；之後可以在「字卡」取消。</p>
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
        <div className="segmented" role="tablist" aria-label="牌組">
          {(['exercise', 'concept'] as const).map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={deck === d}
              className={deck === d ? 'active' : ''}
              onClick={() => {
                setChosenDeck(d)
                setRevealed(false)
              }}
            >
              {DECK_LABELS[d]}
              <span className="count">{d === 'exercise' ? dueExercises.length : dueConcepts.length}</span>
            </button>
          ))}
        </div>
        {total > 0 && (
          <div className="session-progress" title={`今天已複習 ${done} 張，還有 ${due.length} 張`}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.round(progressRatio * 100)}%` }} />
            </div>
            <span className="muted small">
              {done} / {done + due.length}
            </span>
          </div>
        )}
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
              <h2>今天的{DECK_LABELS[deck]}都複習完了</h2>
              <p className="muted">
                {languageName(learnLang)} 共 {total} {deck === 'exercise' ? '題' : '張'}，明天再來。
              </p>
            </>
          ) : (
            <>
              <h2>
                還沒有 {languageName(learnLang)} 的{DECK_LABELS[deck]}
              </h2>
              <p className="muted">
                {deck === 'exercise'
                  ? '在學習路線上練過的音與文法，會依記憶排程回到這裡。'
                  : '載入範例內容包，或匯入你自己建立的概念與詞。'}
              </p>
              {deck === 'exercise' ? (
                <button className="primary" onClick={onOpenRoadmap}>
                  前往學習路線
                </button>
              ) : (
                <button className="primary" onClick={onOpenPacks}>
                  挑選內容包
                </button>
              )}
            </>
          )}
        </div>
      </section>
    )
  }

  if (deck === 'exercise' && current && 'itemType' in current) {
    const previousReps = previous?.repetitions ?? 0
    const exercise =
      current.itemType === 'symbol'
        ? symbolExercise(current.symbol, graph.content.symbols, previousReps)
        : questionExercise(current.question, { graph, systemLang: settings.systemLang })
    return (
      <section className="review">
        {toolbar}
        {exercise ? (
          <ExerciseCard
            key={currentId}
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

  const concept = dueConcepts[0]
  const words = graph.wordsFor(concept.id, learnLang)
  const spoken = words.map((w) => w.lexeme.form).join('、')
  // 一詞多義時，正面只有詞會分不出是哪個意思，所以附上第一個例句當作語境
  const context = words.flatMap((w) => w.sense.examples)[0]?.text
  const front = (
    <>
      <p className="card-kicker">{languageName(learnLang)}</p>
      <div className="card-front" lang={learnLang}>
        {words.map((w) => w.lexeme.form).join(' / ')}
      </div>
      {context && (
        <p className="card-context" lang={learnLang}>
          {context}
        </p>
      )}
    </>
  )
  const back = <ConceptDetail graph={graph} concept={concept} settings={settings} />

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
