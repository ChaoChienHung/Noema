import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ReviewState } from '../shared/model.ts'
import { senseCardState } from '../shared/cardState.ts'
import { setArchived } from '../shared/srs.ts'
import { linkedReviews } from '../shared/practiceFeedback.ts'
import { buildQueue, reviewItemId } from '../src/reviewQueue.ts'
import { senseLinks } from '../shared/questionLinks.ts'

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
  difficulty: 5,
  intervalDays: 1,
  reps: 1,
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

describe('題目優先', () => {
  it('題目排在單字卡前面，連到今天到期的卡的最先；答對後那張卡不再出現', () => {
    const g = graph()
    const q = (id: string, senseIds: string[]) => ({ id, type: 'fill_in_blank' as const, lang: 'en', prompt: 'It is {{x}}.', links: senseLinks(senseIds), source: 'manual' as const, tags: [] })
    const withQuestions = new ContentGraph({ ...g.content, questions: [q('q.free', []), q('q.calm', ['s.calm'])] })
    const now = new Date(2026, 11, 16, 12)
    const progress = [state('s.calm', TODAY), state('s.surface.1', TODAY)]
    const due = (p: ReviewState[]) => buildQueue(withQuestions, p, ['en'], 'zh-Hant', TODAY).dueItems.map(reviewItemId)
    expect(due(progress)).toEqual(['q.calm', 'q.free', 's.surface.1', 's.calm'])
    const linked = linkedReviews(q('q.calm', ['s.calm']), 3, progress, now)
    expect(due([progress[1], ...linked])).not.toContain('s.calm')
  })
})

describe('卡庫的狀態', () => {
  it('沒有進度、封存的卡不進複習；取消封存後接著原本的排程', () => {
    expect(dueIds([])).toEqual([])
    const archived = { ...state('s.calm', '2026-12-10'), archived: true as const }
    expect(dueIds([archived])).toEqual([])
    expect(dueIds([setArchived(archived, archived, false)])).toEqual(['s.calm'])
  })

  it('加入沒有進度的卡：從頭開始、今天到期', () => {
    const fresh = setArchived(undefined, { itemType: 'sense', itemId: 's.calm' }, false, new Date(2026, 11, 16))
    expect(fresh).toMatchObject({ reps: 0, dueDate: TODAY })
    expect(fresh.archived).toBeUndefined()
  })

  it('狀態推導：缺資料 > 封存（沒有進度或手動封存）> 複習中', () => {
    const s = state('s.calm', TODAY)
    expect(senseCardState(s, true)).toBe('locked')
    expect(senseCardState(undefined, true)).toBe('locked')
    expect(senseCardState(undefined, false)).toBe('archived')
    expect(senseCardState({ ...s, archived: true }, false)).toBe('archived')
    expect(senseCardState(s, false)).toBe('reviewing')
  })
})

describe('換系統語言後鎖住的卡', () => {
  it('已加入複習、但沒有那個語言定義的卡不出題，張數另外回報；換回來照原本的進度', () => {
    const archived = { ...state('s.surface.1', TODAY), archived: true as const }
    const progress = [state('s.calm', TODAY), archived]
    const ko = buildQueue(graph(), progress, ['en'], 'ko', TODAY)
    expect(ko.dueItems).toEqual([])
    // 封存與還沒加入複習的卡不算
    expect(ko.lockedWords).toBe(1)
    const zh = buildQueue(graph(), progress, ['en'], 'zh-Hant', TODAY)
    expect(zh.dueWords.map((w) => w.sense.id)).toEqual(['s.calm'])
    expect(zh.lockedWords).toBe(0)
  })
})
