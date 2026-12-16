import { useState } from 'react'
import { senseCardState } from '../../shared/cardState.ts'
import type { ReviewState } from '../../shared/model.ts'
import { api, ApiError } from '../api.ts'
import { nextReviewLabel, STATUS_LABELS, statusOf } from '../cardStatus.ts'

interface Props {
  item: { itemType: ReviewState['itemType']; itemId: string }
  state?: ReviewState
  today: string
  /** 缺系統語言定義（單字卡才有） */
  locked?: boolean
  /** 單字卡缺資料時按「解鎖」：打開補資料的表單，補完就解鎖 */
  onUnlockMissing?: () => void
  onChange: () => Promise<void>
}

/** 單字卡與字母卡的狀態名稱與說明（shared/cardState.ts）；題目卡沿用 還沒學／學習中／已熟練。 */
function senseLabels(state: ReviewState | undefined, missing: boolean, today: string) {
  const card = senseCardState(state, missing)
  if (card.status === 'mastered') return { card, label: '已熟練', next: '不再複習' }
  if (card.status === 'learning') return { card, label: '學習中', next: nextReviewLabel(state, today) }
  if (card.reason === 'missing')
    return { card, label: '已鎖定 · 缺資料', next: state && !state.locked ? '補齊定義後接著複習' : '補齊定義才能解鎖' }
  return { card, label: '已鎖定', next: state ? '解鎖後接著原本的排程' : '解鎖後今天開始複習' }
}

/**
 * 一張卡的複習狀態：語意色圓點＋下次複習＋動作＋「已熟練」勾選框。
 * 單字卡是卡庫的三個狀態（shared/cardState.ts）：已鎖定可以「解鎖」，學習中可以「鎖回去」（排程保留）。
 * 勾「已熟練」就不再進複習（已鎖定的卡也可以直接勾）；取消時問要接續原本的進度還是重新計算。
 */
export function CardStatusControl({ item, state, today, locked, onUnlockMissing, onChange }: Props) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const sense = item.itemType !== 'question' ? senseLabels(state, !!locked, today) : undefined
  const status = sense ? sense.card.status : statusOf(state)
  const label = sense ? sense.label : STATUS_LABELS[statusOf(state)]
  const next = sense ? sense.next : nextReviewLabel(state, today, locked)

  const run = (action: () => Promise<unknown>) => async () => {
    setBusy(true)
    setConfirming(false)
    try {
      await action()
      setError(undefined)
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const setLock = (value: boolean) => void run(() => api.setLocked(item, value))()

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
        <span className={`status-dot ${status}`}>{label}</span>
        {next && <span className="muted small">{next}</span>}
        {sense?.card.status === 'locked' && (
          <button
            type="button"
            className="primary small"
            disabled={busy}
            onClick={() => (sense.card.reason === 'missing' ? onUnlockMissing?.() : setLock(false))}
          >
            解鎖
          </button>
        )}
        {sense?.card.status === 'learning' && (
          <button type="button" className="link small" disabled={busy} onClick={() => setLock(true)}>
            鎖回去
          </button>
        )}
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
