import { useState, type ReactNode } from 'react'
import { messagesFor, type UiLang } from '../../shared/i18n.ts'
import { useUiLang } from '../i18n.ts'
import { senseCardState, type CardState } from '../../shared/cardState.ts'
import type { ReviewState } from '../../shared/model.ts'
import { MASTERY_DEFAULT_STABILITY, masteryOf, MAX_MASTERY_LEVEL } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { CARD_STATE_LABELS, nextReviewLabel, STATUS_LABELS, questionStatus, type CardStatus } from '../cardStatus.ts'
import { Select } from './Select.tsx'
import { defineMessages } from '../../shared/i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    ...CARD_STATE_LABELS['zh-Hant'],
    resumeHint: '加入複習後接著原本的進度',
    afterFillResume: '補齊後接著原本的排程',
    afterFillArchived: '補齊後可以加入複習',
    start: '加入複習',
    archive: '封存',
    answered: (right: number, n: number) => (n ? `答對 ${Math.round((right / n) * 100)}%（${right}/${n}）` : '還沒作答'),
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
    ...CARD_STATE_LABELS.en,
    resumeHint: 'Picks up its progress when added back',
    afterFillResume: 'Resumes its schedule once filled in',
    afterFillArchived: 'Can be added to review once filled in',
    start: 'Add to review',
    archive: 'Archive',
    answered: (right: number, n: number) => (n ? `${Math.round((right / n) * 100)}% correct (${right}/${n})` : 'Not answered yet'),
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
  id: { ...CARD_STATE_LABELS.id, resumeHint: 'Progres dilanjutkan saat ditambahkan kembali', afterFillResume: 'Jadwal dilanjutkan setelah data dilengkapi', afterFillArchived: 'Dapat ditambahkan ke ulasan setelah data dilengkapi', start: 'Mulai ulasan', archive: 'Arsipkan', answered: (right: number, n: number) => (n ? `${Math.round((right / n) * 100)}% benar (${right}/${n})` : 'Belum dijawab'), masteryLabel: 'Tingkat penguasaan', readingLabel: 'Penguasaan (membaca)', speakingLabel: 'Penguasaan (berbicara)', read: 'Membaca', speak: 'Berbicara', speakingHint: 'Diperbarui melalui umpan balik latihan', level0Hint: 'Belum diulas · hari ini', levelDaysHint: (days: number) => `dalam ${days} hari`, levelMaxHint: (days: number) => `Dikuasai · dalam ${days} hari` },
  ko: { ...CARD_STATE_LABELS.ko, resumeHint: '다시 추가하면 진도가 이어집니다', afterFillResume: '정보를 채우면 일정이 이어집니다', afterFillArchived: '정보를 채운 후 복습에 추가할 수 있습니다', start: '복습에 추가', archive: '보관', answered: (right: number, n: number) => (n ? `정답률 ${Math.round((right / n) * 100)}% (${right}/${n})` : '아직 풀지 않음'), masteryLabel: '숙련도', readingLabel: '숙련도 (읽기)', speakingLabel: '숙련도 (말하기)', read: '읽기', speak: '말하기', speakingHint: '연습 피드백으로 업데이트됩니다', level0Hint: '복습 전 · 오늘', levelDaysHint: (days: number) => `${days}일 후`, levelMaxHint: (days: number) => `숙달 · ${days}일 후` },
})

interface Props {
  item: { itemType: ReviewState['itemType']; itemId: string }
  state?: ReviewState
  /** 連到意思的題目：沒有自己的熟練度與日期，改顯示答對率 */
  answers?: { attempts: number; wrong: number }
  today: string
  /** 缺系統語言的定義或題目說明 */
  locked?: boolean
  onChange: () => Promise<void>
  /** 放在動作列最右邊的其他動作（例：單字卡的刪除這個意思） */
  extra?: ReactNode
  /** 放在狀態列下面（例：刪除的確認框） */
  below?: ReactNode
  /** 只顯示狀態與下次複習；封存的卡仍有「加入複習」（手機詳情，其餘在「⋯」） */
  brief?: boolean
}

/** 單字卡與字母卡的狀態名稱與說明（shared/cardState.ts）；題目卡是 還沒學／複習中／封存。 */
function senseLabels(state: ReviewState | undefined, missing: boolean, today: string, lang: UiLang) {
  const m = messagesFor(M, lang)
  const status = senseCardState(state, missing)
  if (status === 'reviewing') return { status, next: nextReviewLabel(state, today, false, lang) }
  if (status === 'archived') return { status, next: state ? m.resumeHint : undefined }
  return { status, next: state && !state.archived ? m.afterFillResume : m.afterFillArchived }
}

/**
 * 一張卡的複習狀態：語意色圓點＋下次複習＋熟練度＋動作。
 * 單字卡是卡庫的三個狀態（shared/cardState.ts）：封存的可以「加入複習」（手動封存的接著原本的進度），複習中的可以「封存」（排程保留）；
 * 已鎖定的卡在卡片上蓋一層模糊（SenseGroup），點了才補資料，這裡只顯示狀態。
 * 熟練度 0–6 只是標記（6 = 已熟練），已熟練的卡照樣排程。
 */
export function CardStatusControl({ item, state, answers, today, locked, onChange, extra, below, brief }: Props) {
  const lang = useUiLang()
  const m = messagesFor(M, lang)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const sense = item.itemType !== 'question' ? senseLabels(state, !!locked, today, lang) : undefined
  const status: CardState | CardStatus = sense?.status ?? questionStatus(state, !!locked)
  const label = status === 'locked' ? m.locked : messagesFor(STATUS_LABELS, lang)[status]
  const next = sense ? sense.next : answers && !locked ? m.answered(answers.attempts - answers.wrong, answers.attempts) : nextReviewLabel(state, today, locked, lang)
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

  if (brief) {
    return (
      <div className="card-status-brief">
        <span className={`status-dot ${status}`}>{label}</span>
        {next && status === 'reviewing' && <span className="muted small">{next}</span>}
        {status === 'archived' && (
          <button type="button" className="primary small" disabled={busy} onClick={() => void run(() => api.setArchived(item, false))}>
            {m.start}
          </button>
        )}
        {error && <p className="error-text">{error}</p>}
      </div>
    )
  }

  return (
    <div className="card-status">
      <div className="card-status-row">
        <span className={`status-dot ${status}`}>{label}</span>
        {isSense && actions}
        {status !== 'locked' && !answers && (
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
