import { useState, type ReactNode } from 'react'
import { messagesFor, type UiLang } from '../../shared/i18n.ts'
import { useUiLang } from '../i18n.ts'
import { senseCardState, type CardState } from '../../shared/cardState.ts'
import type { ReviewState } from '../../shared/model.ts'
import { masteryOf, MAX_MASTERY_LEVEL } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { MASTERY_LABELS, nextReviewLabel, STATUS_LABELS, statusOf, type CardStatus } from '../cardStatus.ts'
import { defineMessages } from '../../shared/i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    reviewing: '複習中',
    archived: '封存',
    resumeHint: '加入複習後接著原本的進度',
    lockedMissing: '已鎖定 · 缺資料',
    afterFillResume: '補齊後接著原本的排程',
    afterFillArchived: '補齊後可以加入複習',
    start: '加入複習',
    archive: '封存',
  },
  en: {
    reviewing: 'Reviewing',
    archived: 'Archived',
    resumeHint: 'Picks up its progress when added back',
    lockedMissing: 'Locked · missing data',
    afterFillResume: 'Resumes its schedule once filled in',
    afterFillArchived: 'Can be added to review once filled in',
    start: 'Add to review',
    archive: 'Archive',
  },
})

interface Props {
  item: { itemType: ReviewState['itemType']; itemId: string }
  state?: ReviewState
  today: string
  /** 缺系統語言定義（單字卡才有） */
  locked?: boolean
  onChange: () => Promise<void>
  /** 放在動作列最右邊的其他動作（例：單字卡的刪除這個意思） */
  extra?: ReactNode
  /** 放在狀態列下面（例：刪除的確認框） */
  below?: ReactNode
}

/** 單字卡與字母卡的狀態名稱與說明（shared/cardState.ts）；題目卡是 還沒學／複習中／封存。 */
function senseLabels(state: ReviewState | undefined, missing: boolean, today: string, lang: UiLang) {
  const m = messagesFor(M, lang)
  const status = senseCardState(state, missing)
  if (status === 'reviewing') return { status, label: m.reviewing, next: nextReviewLabel(state, today, false, lang) }
  if (status === 'archived') return { status, label: m.archived, next: state ? m.resumeHint : undefined }
  return { status, label: m.lockedMissing, next: state && !state.archived ? m.afterFillResume : m.afterFillArchived }
}

/**
 * 一張卡的複習狀態：語意色圓點＋下次複習＋熟練度＋動作。
 * 單字卡是卡庫的三個狀態（shared/cardState.ts）：封存的可以「加入複習」（手動封存的接著原本的進度），複習中的可以「封存」（排程保留）；
 * 已鎖定的卡在卡片上蓋一層模糊（SenseGroup），點了才補資料，這裡只顯示狀態。
 * 熟練度 0–6 只是標記（6 = 已熟練），已熟練的卡照樣排程。
 */
export function CardStatusControl({ item, state, today, locked, onChange, extra, below }: Props) {
  const lang = useUiLang()
  const m = messagesFor(M, lang)
  const mastery = messagesFor(MASTERY_LABELS, lang)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const sense = item.itemType !== 'question' ? senseLabels(state, !!locked, today, lang) : undefined
  const status: CardState | CardStatus = sense ? sense.status : statusOf(state)
  const label = sense ? sense.label : messagesFor(STATUS_LABELS, lang)[statusOf(state)]
  const next = sense ? sense.next : nextReviewLabel(state, today, locked, lang)
  const level = masteryOf(state)

  async function setArchived(archived: boolean) {
    setBusy(true)
    try {
      await api.setArchived(item, archived)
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
        {state && level > 0 && (
          <span className={`mastery-tag${level >= MAX_MASTERY_LEVEL ? ' mastered' : ''}`}>{mastery.level(level)}</span>
        )}
        {next && <span className="muted small">{next}</span>}
        <div className="card-status-actions">
          {status === 'archived' && (
            <button type="button" className="primary small" disabled={busy} onClick={() => void setArchived(false)}>
              {m.start}
            </button>
          )}
          {(status === 'reviewing' || status === 'new') && (
            <button type="button" className="link small" disabled={busy} onClick={() => void setArchived(true)}>
              {m.archive}
            </button>
          )}
          {extra}
        </div>
      </div>
      {error && <p className="error-text">{error}</p>}
      {below}
    </div>
  )
}
