import { useState, type ReactNode } from 'react'
import { messagesFor, type UiLang } from '../../shared/i18n.ts'
import { useUiLang } from '../i18n.ts'
import { senseCardState, type CardState } from '../../shared/cardState.ts'
import type { ReviewState } from '../../shared/model.ts'
import { MASTERY_DEFAULT_STABILITY, masteryOf, MAX_MASTERY_LEVEL } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { nextReviewLabel, STATUS_LABELS, statusOf, type CardStatus } from '../cardStatus.ts'
import { Select } from './Select.tsx'
import { defineMessages } from '../../shared/i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    reviewing: '複習中',
    archived: '封存',
    resumeHint: '加入複習後接著原本的進度',
    lockedMissing: '鎖定 · 缺資料',
    afterFillResume: '補齊後接著原本的排程',
    afterFillArchived: '補齊後可以加入複習',
    start: '加入複習',
    archive: '封存',
    masteryLabel: '熟練度',
    readingLabel: '熟練度（閱讀）',
    speakingLabel: '熟練度（口說）',
    read: '閱讀',
    speak: '口說',
    speakingHint: '實戰練習的回饋會更新',
    level0Hint: '未複習 · 今天',
    levelDaysHint: (days: number) => `${days} 天後`,
    levelMaxHint: (days: number) => `已熟練 · ${days} 天後`,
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
    masteryLabel: 'Mastery level',
    readingLabel: 'Mastery (reading)',
    speakingLabel: 'Mastery (speaking)',
    read: 'Read',
    speak: 'Speak',
    speakingHint: 'Updated by practice feedback',
    level0Hint: 'Unreviewed · today',
    levelDaysHint: (days: number) => `in ${days}d`,
    levelMaxHint: (days: number) => `Mastered · in ${days}d`,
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const sense = item.itemType !== 'question' ? senseLabels(state, !!locked, today, lang) : undefined
  const status: CardState | CardStatus = sense ? sense.status : statusOf(state)
  const label = sense ? sense.label : messagesFor(STATUS_LABELS, lang)[statusOf(state)]
  const next = sense ? sense.next : nextReviewLabel(state, today, locked, lang)
  const level = masteryOf(state)

  // 單字卡有讀、說兩個熟練度：原本的（FSRS）是讀的，說的另外記（實戰練習會更新）
  const isSense = item.itemType === 'sense'
  const prefix = isSense ? `${m.read} ` : ''
  const speaking = state?.speaking ?? 0
  const speakingOptions = Array.from({ length: MAX_MASTERY_LEVEL + 1 }, (_, lv) => ({ value: String(lv), label: `${m.speak} Lv.${lv}`, hint: lv === 0 ? undefined : m.speakingHint }))
  const masteryOptions = [
    { value: '0', label: `${prefix}Lv.0`, hint: m.level0Hint },
    ...MASTERY_DEFAULT_STABILITY.map((days, i) => {
      const lv = i + 1
      return {
        value: String(lv),
        label: `${prefix}Lv.${lv}`,
        hint: lv >= MAX_MASTERY_LEVEL ? m.levelMaxHint(days) : m.levelDaysHint(days),
      }
    }),
  ]

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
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

  const actions = (
    <div className="card-status-actions">
      {status === 'archived' && (
        <button type="button" className="primary small card-status-toggle" disabled={busy} onClick={() => void run(() => api.setArchived(item, false))}>
          {m.start}
        </button>
      )}
      {(status === 'reviewing' || status === 'new') && (
        <button type="button" className="small card-status-toggle card-status-archive" disabled={busy} onClick={() => void run(() => api.setArchived(item, true))}>
          {m.archive}
        </button>
      )}
      {extra}
    </div>
  )

  return (
    <div className="card-status">
      <div className="card-status-row">
        <span className={`status-dot ${status}`}>{label}</span>
        {isSense && actions}
        {status !== 'locked' && (
          <Select
            className={level >= MAX_MASTERY_LEVEL ? 'mastery-select mastered' : 'mastery-select'}
            ariaLabel={isSense ? m.readingLabel : m.masteryLabel}
            value={String(level)}
            options={masteryOptions}
            onChange={(v) => {
              if (!busy) void run(() => api.setMastery(item, Number(v)))
            }}
          />
        )}
        {status !== 'locked' && isSense && (
          <Select
            className={speaking >= MAX_MASTERY_LEVEL ? 'mastery-select mastered' : 'mastery-select'}
            ariaLabel={m.speakingLabel}
            value={String(speaking)}
            options={speakingOptions}
            onChange={(v) => {
              if (!busy) void run(() => api.setSpeaking(item.itemId, Number(v)))
            }}
          />
        )}
        {next && <span className="muted small card-status-next">{next}</span>}
        {!isSense && actions}
      </div>
      {error && <p className="error-text">{error}</p>}
      {below}
    </div>
  )
}
