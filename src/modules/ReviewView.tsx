import { useMemo, useState } from 'react'
import { isDue, RATING_BUTTONS, toDateString, type Rating } from '../../shared/srs.ts'
import { reviewKey } from '../../shared/exchange.ts'
import { api, ApiError, type VaultSnapshot } from '../api.ts'
import { ConceptDetail } from '../components/ConceptDetail.tsx'

export function ReviewView({ snapshot, onChange }: { snapshot: VaultSnapshot; onChange: () => Promise<void> }) {
  const { content, progress } = snapshot
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const [today] = useState(() => toDateString(new Date()))
  const due = useMemo(() => {
    const states = new Map(progress.map((s) => [reviewKey(s), s]))
    return content.cards.filter((c) => isDue(states.get(reviewKey({ itemType: 'card', itemId: c.id })), today))
  }, [content, progress, today])

  if (!content.cards.length) {
    return <p className="muted">還沒有字卡。到「匯入 / 匯出」載入範例內容包，或匯入你自己的檔案。</p>
  }
  if (!due.length) {
    return (
      <section className="panel center">
        <h2>今天的字卡都複習完了</h2>
        <p className="muted">共 {content.cards.length} 張字卡。</p>
      </section>
    )
  }

  const card = due[0]
  const concept = content.concepts.find((c) => c.id === card.conceptId)!
  const front = content.lexemes.filter((l) => l.conceptId === card.conceptId && l.lang === card.frontLang)

  async function rate(rating: Rating) {
    setBusy(true)
    try {
      await api.review('card', card.id, rating)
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
      <p className="muted">今天還有 {due.length} 張</p>
      <div className="card-front" lang={card.frontLang}>
        {front.map((l) => l.form).join(' / ') || concept.gloss}
      </div>
      {revealed ? (
        <>
          <ConceptDetail concept={concept} content={content} langs={[card.backLang, card.frontLang]} />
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
