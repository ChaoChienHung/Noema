import { useState } from 'react'
import type { ReviewState } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { nextReviewLabel, STATUS_LABELS, statusOf } from '../cardStatus.ts'

interface Props {
  item: { itemType: ReviewState['itemType']; itemId: string }
  state?: ReviewState
  today: string
  locked?: boolean
  onChange: () => Promise<void>
}

/**
 * 一張卡的複習狀態：語意色圓點＋下次複習＋「已熟練」勾選框。
 * 勾了就不再進複習；取消時問要接續原本的進度還是重新計算。
 */
export function CardStatusControl({ item, state, today, locked, onChange }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const status = statusOf(state)
  const next = nextReviewLabel(state, today, locked)

  async function set(mastered: boolean, restart = false) {
    setBusy(true)
    setConfirming(false)
    try {
      await api.setMastered(item, mastered, restart)
      setError(undefined)
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card-status">
      <div className="card-status-row">
        <span className={`status-dot ${status}`}>{STATUS_LABELS[status]}</span>
        {next && <span className="muted small">{next}</span>}
        <label className="mastered-toggle">
          <input
            type="checkbox"
            checked={status === 'mastered'}
            disabled={busy}
            onChange={(e) => {
              if (e.target.checked) void set(true)
              else setConfirming(true)
            }}
          />
          已熟練
        </label>
      </div>
      {confirming && (
        <div className="card-confirm" role="dialog" aria-label="回到複習">
          <p className="small">回到複習：要從頭重新計算，還是接續原本的進度？</p>
          <div className="row">
            <button className="primary" onClick={() => void set(false, false)}>
              接續原本進度
            </button>
            <button onClick={() => void set(false, true)}>重新計算</button>
            <button className="link" onClick={() => setConfirming(false)}>
              取消
            </button>
          </div>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
