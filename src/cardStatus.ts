/**
 * 複習卡的狀態（詞庫的單字卡與內容頁的字母／題目卡共用）。
 * 一個詞義、一個字母、一道題目各是一張卡；進度存在 progress/review-states.json。
 */
import { reviewKey } from '../shared/exchange.ts'
import type { ReviewState } from '../shared/model.ts'
import { senseCardState, type CardState } from '../shared/cardState.ts'
import { isDue, masteryOf, MAX_MASTERY_LEVEL } from '../shared/srs.ts'
import { defineMessages, messagesFor, type UiLang } from '../shared/i18n.ts'

/** 字母卡與題目卡：沒有進度的也照常出題（還沒學），手動封存的不出 */
export type CardStatus = 'new' | 'reviewing' | 'archived'

export const STATUS_LABELS = defineMessages<Record<CardStatus, string>>({
  'zh-Hant': { new: '還沒學', reviewing: '複習中', archived: '已封存' },
  en: { new: 'Not started', reviewing: 'Reviewing', archived: 'Archived' },
  id: { new: 'Belum dimulai', reviewing: 'Sedang diulas', archived: 'Diarsipkan' },
  ko: { new: '시작 전', reviewing: '복습 중', archived: '보관됨' },
})

/** 熟練度 0–6 的名稱：0 還沒評分，6 已熟練 */
export const MASTERY_LABELS = defineMessages({
  'zh-Hant': { level: (n: number) => (n >= MAX_MASTERY_LEVEL ? '已熟練' : n <= 0 ? '未練過' : `熟練度 ${n}/${MAX_MASTERY_LEVEL}`) },
  en: { level: (n: number) => (n >= MAX_MASTERY_LEVEL ? 'Mastered' : n <= 0 ? 'Unseen' : `Mastery ${n}/${MAX_MASTERY_LEVEL}`) },
})

export const isMastered = (state: ReviewState | undefined) => masteryOf(state) >= MAX_MASTERY_LEVEL

/** 單字卡（卡庫）的三個狀態，見 shared/cardState.ts */
export const CARD_STATE_LABELS = defineMessages<Record<CardState, string>>({
  'zh-Hant': { locked: '已鎖定', archived: '已封存', reviewing: '複習中' },
  en: { locked: 'Locked', archived: 'Archived', reviewing: 'Reviewing' },
  id: { locked: 'Terkunci', archived: 'Diarsipkan', reviewing: 'Sedang diulas' },
  ko: { locked: '잠김', archived: '보관됨', reviewing: '복습 중' },
})

const M = defineMessages({
  'zh-Hant': {
    afterFill: '補齊後才會複習',
    archivedNext: '封存中，不排複習',
    today: '今天',
    scheduled: (date: string, days: number) => `${date}（間隔 ${days} 天）`,
    dueToday: '今天到期',
    dueTomorrow: '明天到期',
    dueOn: (md: string) => `${md} 到期`,
    reviewing: (n: number, due: string) => `${n} 張複習中（${due}）`,
    mastered: (n: number) => `其中 ${n} 張已熟練`,
    archived: (n: number) => `${n} 張已封存`,
    locked: (n: number) => `${n} 張已鎖定`,
    summary: (n: number, parts: string[]) => `${n} 張卡：${parts.join('、')}`,
  },
  en: {
    afterFill: 'Reviewed once complete',
    archivedNext: 'Archived, not scheduled',
    today: 'Today',
    scheduled: (date: string, days: number) => `${date} (every ${days} day${days === 1 ? '' : 's'})`,
    dueToday: 'due today',
    dueTomorrow: 'due tomorrow',
    dueOn: (md: string) => `due ${md}`,
    reviewing: (n: number, due: string) => `${n} reviewing (${due})`,
    mastered: (n: number) => `${n} of them mastered`,
    archived: (n: number) => `${n} archived`,
    locked: (n: number) => `${n} locked`,
    summary: (n: number, parts: string[]) => `${n} card${n === 1 ? '' : 's'}: ${parts.join(', ')}`,
  },
})

export function statusOf(state: ReviewState | undefined): CardStatus {
  return !state ? 'new' : state.archived ? 'archived' : 'reviewing'
}

export function questionStatus(state: ReviewState | undefined, locked: boolean): CardStatus | 'locked' {
  return locked ? 'locked' : statusOf(state)
}

/** 鎖住（缺資料）的卡不算到期 */
export function dueOf(state: ReviewState | undefined, today: string, locked = false): boolean {
  return !!state && !locked && isDue(state, today)
}

/** 下次複習的說明；還沒學時是空字串。 */
export function nextReviewLabel(state: ReviewState | undefined, today: string, locked = false, lang: UiLang = 'zh-Hant'): string {
  const m = messagesFor(M, lang)
  if (locked) return m.afterFill
  if (!state) return ''
  if (state.archived) return m.archivedNext
  if (state.dueDate <= today) return m.today
  return m.scheduled(state.dueDate, state.intervalDays)
}

export function progressMap(progress: ReviewState[]): Map<string, ReviewState> {
  return new Map(progress.map((s) => [reviewKey(s), s]))
}

export const senseKey = (senseId: string) => reviewKey({ itemType: 'sense', itemId: senseId })

/** 到期日的短說明：今天、明天，或 M/D */
function dueShort(dueDate: string, today: string, m: (typeof M)['en']): string {
  if (dueDate <= today) return m.dueToday
  const tomorrow = new Date(`${today}T00:00:00`)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const t = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  if (dueDate === t) return m.dueTomorrow
  const [, mo, d] = dueDate.split('-')
  return m.dueOn(`${Number(mo)}/${Number(d)}`)
}

/**
 * 一個詞所有單字卡的摘要，例：「3 張卡：2 張複習中（明天到期）、其中 1 張已熟練、1 張已封存」。
 * 每張卡給它的進度與是否缺資料（缺系統語言的定義）；狀態依 shared/cardState.ts。
 */
export function wordCardSummary(cards: { state?: ReviewState; locked: boolean }[], today: string, lang: UiLang = 'zh-Hant'): string {
  const m = messagesFor(M, lang)
  const status = (c: { state?: ReviewState; locked: boolean }) => senseCardState(c.state, c.locked)
  const reviewing = cards.filter((c) => status(c) === 'reviewing')
  const parts: string[] = []
  if (reviewing.length) {
    const next = reviewing.map((c) => c.state!.dueDate).sort()[0]
    parts.push(m.reviewing(reviewing.length, dueShort(next, today, m)))
    const mastered = reviewing.filter((c) => isMastered(c.state)).length
    if (mastered) parts.push(m.mastered(mastered))
  }
  const archived = cards.filter((c) => status(c) === 'archived').length
  if (archived) parts.push(m.archived(archived))
  const locked = cards.filter((c) => status(c) === 'locked').length
  if (locked) parts.push(m.locked(locked))
  return m.summary(cards.length, parts)
}
