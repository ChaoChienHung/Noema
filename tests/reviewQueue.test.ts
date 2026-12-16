import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ReviewState } from '../shared/model.ts'
import { senseCardState } from '../shared/cardState.ts'
import { setLocked } from '../shared/srs.ts'
import { buildQueue } from '../src/reviewQueue.ts'

const TS = '2026-12-10T00:00:00.000Z'
const TODAY = '2026-12-16'

function graph() {
  const parsed = parseExchangeFile(
    {
      format: 'noema',
      version: 2,
      lexemes: [
        { id: 'l.surface', lang: 'en', form: 'surface', createdAt: TS, updatedAt: TS },
        { id: 'l.calm', lang: 'en', form: 'calm', createdAt: TS, updatedAt: TS },
      ],
      senses: [
        { id: 's.surface.1', lexemeId: 'l.surface', definitionTranslations: { 'zh-Hant': '表面' } },
        { id: 's.surface.2', lexemeId: 'l.surface', definitionTranslations: { 'zh-Hant': '浮出水面' } },
        { id: 's.calm', lexemeId: 'l.calm', definitionTranslations: { 'zh-Hant': '平靜的' } },
      ],
    },
    TS,
  )
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return new ContentGraph({ ...emptyContent(), ...parsed.value })
}

const state = (itemId: string, dueDate: string, lastReviewedAt?: string): ReviewState => ({
  itemType: 'sense',
  itemId,
  easeFactor: 2.5,
  intervalDays: 1,
  repetitions: 1,
  dueDate,
  ...(lastReviewedAt ? { lastReviewedAt } : {}),
})

const dueIds = (progress: ReviewState[]) => buildQueue(graph(), progress, ['en'], 'zh-Hant', TODAY).dueWords.map((w) => w.sense.id)

describe('同詞錯開', () => {
  it('同一個詞好幾個意思同時到期：一天只出最早到期的那張', () => {
    const progress = [state('s.surface.1', '2026-12-16'), state('s.surface.2', '2026-12-14'), state('s.calm', '2026-12-16')]
    expect(dueIds(progress)).toEqual(['s.surface.2', 's.calm'])
    expect(buildQueue(graph(), progress, ['en'], 'zh-Hant', TODAY).buriedWords).toBe(1)
  })

  it('今天已經複習過其中一個意思，其他意思延到明天', () => {
    const progress = [state('s.surface.1', '2026-12-17', '2026-12-16T03:00:00'), state('s.surface.2', '2026-12-15'), state('s.calm', '2026-12-16')]
    expect(dueIds(progress)).toEqual(['s.calm'])
  })
})

describe('卡庫的狀態', () => {
  it('沒有進度、鎖回去的卡是已鎖定，不進複習；解鎖後接著原本的排程', () => {
    expect(dueIds([])).toEqual([])
    const locked = { ...state('s.calm', '2026-12-10'), locked: true }
    expect(dueIds([locked])).toEqual([])
    expect(dueIds([setLocked(locked, locked, false)!])).toEqual(['s.calm'])
  })

  it('解鎖沒有進度的卡：從頭開始、今天到期；鎖回去沒有進度的卡不用存', () => {
    const fresh = setLocked(undefined, { itemType: 'sense', itemId: 's.calm' }, false, new Date(2026, 11, 16))!
    expect(fresh).toMatchObject({ repetitions: 0, dueDate: TODAY })
    expect(fresh.locked).toBeUndefined()
    expect(setLocked(undefined, fresh, true)).toBeUndefined()
  })

  it('狀態推導：已熟練 > 缺資料 > 鎖回去 > 就緒 > 學習中', () => {
    const s = state('s.calm', TODAY)
    expect(senseCardState({ ...s, mastered: true }, true)).toEqual({ status: 'mastered' })
    expect(senseCardState(s, true)).toEqual({ status: 'locked', reason: 'missing' })
    expect(senseCardState(undefined, true)).toEqual({ status: 'locked', reason: 'missing' })
    expect(senseCardState(undefined, false)).toEqual({ status: 'ready' })
    expect(senseCardState({ ...s, locked: true }, false)).toEqual({ status: 'locked', reason: 'paused' })
    expect(senseCardState(s, false)).toEqual({ status: 'learning' })
  })
})
