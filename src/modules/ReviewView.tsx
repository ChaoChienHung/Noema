import { useMemo, useState } from 'react'
import { reviewKey } from '../../shared/exchange.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { languageName } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { isDue, RATING_BUTTONS, toDateString, type Rating } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { ConceptDetail } from '../components/ConceptDetail.tsx'
import type { Settings } from '../settings.ts'

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  onChange: () => Promise<void>
}

/** 字卡：學習語言裡有詞的概念就是一張卡，進度依「概念 × 學習語言」記錄。 */
export function ReviewView({ graph, progress, settings, onChange }: Props) {
  const { learnLang } = settings
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [today] = useState(() => toDateString(new Date()))

  const cards = useMemo(() => graph.reviewableConcepts(learnLang), [graph, learnLang])
  const due = useMemo(() => {
    const states = new Map(progress.map((s) => [reviewKey(s), s]))
    return cards.filter((c) => isDue(states.get(reviewKey({ itemType: 'concept', itemId: c.id, lang: learnLang })), today))
  }, [cards, progress, learnLang, today])

  if (!cards.length) {
    return (
      <p className="muted">
        還沒有 {languageName(learnLang)} 的字卡。到「匯入 / 匯出」載入範例內容包，或換一個學習語言。
      </p>
    )
  }
  if (!due.length) {
    return (
      <section className="panel center">
        <h2>今天的 {languageName(learnLang)} 字卡都複習完了</h2>
        <p className="muted">共 {cards.length} 張字卡。</p>
      </section>
    )
  }

  const concept = due[0]
  const words = graph.wordsFor(concept.id, learnLang)
  // 一詞多義時，正面只有詞會分不出是哪個意思，所以附上第一個例句當作語境
  const context = words.flatMap((w) => w.sense.examples)[0]?.text

  async function rate(rating: Rating) {
    setBusy(true)
    try {
      await api.review('concept', concept.id, rating, learnLang)
      setRevealed(false)
      setError(undefined)
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel review">
      <p className="muted">
        {languageName(learnLang)} · 今天還有 {due.length} 張
      </p>
      <div className="card-front" lang={learnLang}>
        {words.map((w) => w.lexeme.form).join(' / ')}
      </div>
      {context && (
        <p className="card-context" lang={learnLang}>
          {context}
        </p>
      )}
      {revealed ? (
        <>
          <ConceptDetail graph={graph} concept={concept} settings={settings} />
          <div className="rating">
            {RATING_BUTTONS.map((b) => (
              <button key={b.rating} disabled={busy} onClick={() => void rate(b.rating)}>
                {b.label}
              </button>
            ))}
          </div>
        </>
      ) : (
        <button className="primary" onClick={() => setRevealed(true)}>
          顯示答案
        </button>
      )}
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}
