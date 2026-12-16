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
  onChange: () => Promise<void>
}

/** 單字卡與字母卡的狀態名稱與說明（shared/cardState.ts）；題目卡沿用 還沒學／學習中／已熟練。 */
function senseLabels(state: ReviewState | undefined, missing: boolean, today: string) {
  const card = senseCardState(state, missing)
  if (card.status === 'mastered') return { card, label: '已熟練', next: '不再複習' }
  if (card.status === 'learning') return { card, label: '學習中', next: nextReviewLabel(state, today) }
  if (card.status === 'ready') return { card, label: '就緒', next: undefined }
  if (card.reason === 'missing') return { card, label: '已鎖定 · 缺資料', next: state ? '補齊後接著原本的排程' : '補齊後變成就緒' }
  return { card, label: '已鎖定', next: '解鎖後接著原本的排程' }
}

/**
 * 一張卡的複習狀態：語意色圓點＋下次複習＋動作＋「已熟練」勾選框。
 * 單字卡是卡庫的四個狀態（shared/cardState.ts）：就緒可以「加入複習」，學習中可以「鎖回去」（排程保留）；
 * 已鎖定的卡在卡片上蓋一層模糊（SenseGroup），點了才補資料或解鎖，這裡只顯示狀態。
 * 勾「已熟練」就不再進複習（已鎖定的卡也可以直接勾）；取消時問要接續原本的進度還是重新計算。
 */
export function CardStatusControl({ item, state, today, locked, onChange }: Props) {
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
        <div className="card-status-actions">
        {sense?.card.status === 'ready' && (
          <button type="button" className="primary small" disabled={busy} onClick={() => setLock(false)}>
            加入複習
          </button>
        )}
        {sense?.card.status === 'learning' && (
          <button type="button" className="link small" disabled={busy} onClick={() => setLock(true)}>
            鎖定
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
      </div>
      {confirming && (
        <div className="card-confirm" role="group" aria-label="選擇回到複習的方式">
          <div className="card-confirm-head">
            <p>重新加入複習</p>
            <button type="button" className="link small" onClick={() => setConfirming(false)}>取消</button>
          </div>
          <div className="card-confirm-options">
            <button type="button" className="card-confirm-option" onClick={() => void set(false, false)}>
              <strong>接續原本進度</strong>
              <span>保留原本的排程與間隔</span>
            </button>
            <button type="button" className="card-confirm-option" onClick={() => void set(false, true)}>
              <strong>重新計算</strong>
              <span>重設排程，從今天開始</span>
            </button>
          </div>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
