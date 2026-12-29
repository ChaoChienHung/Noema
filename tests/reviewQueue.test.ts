import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ReviewState } from '../shared/model.ts'
import { senseCardState } from '../shared/cardState.ts'
import { setArchived } from '../shared/srs.ts'
import { adoptQuestionProgress, answerQuestion, scheduledStates, type AnswerSummary } from '../shared/senseReview.ts'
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

const dueIds = (progress: ReviewState[]) => buildQueue(graph(), progress, ['en'], 'zh-Hant', TODAY).dueByFilter.sense.map(reviewItemId)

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

describe('以意思為單位', () => {
  const q = (id: string, senseIds: string[], options?: string[]) => ({ id, type: options ? ('mcq' as const) : ('fill_in_blank' as const), lang: 'en', prompt: 'It is {{x}}.', ...(options ? { options, answer: options[0] } : {}), links: senseLinks(senseIds), source: 'manual' as const, tags: [] })
  const g = graph()
  const withQuestions = (...questions: ReturnType<typeof q>[]) => new ContentGraph({ ...g.content, questions })
  const last = (itemType: 'sense' | 'question', itemId: string, date: string): AnswerSummary => ({ itemType, itemId, attempts: 1, wrong: 0, last: date })
  const queue = (graph: ContentGraph, progress: ReviewState[], answers: AnswerSummary[] = []) => buildQueue(graph, progress, ['en'], 'zh-Hant', TODAY, answers)
  const all = (...args: Parameters<typeof queue>) => queue(...args).dueByFilter.all.map(reviewItemId)
  const now = new Date(2026, 11, 16, 12)
  const calm = state('s.calm', TODAY)

  it('一個意思只出一項：沒做過的優先，再來是最久沒做的', () => {
    const graph = withQuestions(q('q.1', ['s.calm']), q('q.2', ['s.calm']))
    const card = last('sense', 's.calm', '2026-12-01')
    expect(all(graph, [calm], [card, last('question', 'q.1', '2026-12-05')])).toEqual(['q.2'])
    expect(all(graph, [calm], [card, last('question', 'q.1', '2026-12-05'), last('question', 'q.2', '2026-12-04')])).toEqual(['s.calm'])
    // 一樣久時每次重算都相同，正在顯示的題目不會換掉
    expect(all(graph, [calm])).toHaveLength(1)
    expect(all(graph, [calm])).toEqual(all(graph, [calm]))
  })

  it('做完題目後，答對答錯都不再出同一個意思；題目自己的日期不動', () => {
    const question = q('q.calm', ['s.calm'])
    const graph = withQuestions(question, q('q.other', ['s.calm']))
    const before: ReviewState = { itemType: 'question', itemId: 'q.calm', stability: 9, difficulty: 5, intervalDays: 9, reps: 2, dueDate: '2026-12-30' }
    for (const grade of [1, 3] as const) {
      const { next, linked } = answerQuestion(question, before, grade, [calm, before], now)
      expect(next).toEqual({ ...before, lastReviewedAt: now.toISOString() })
      expect(linked).toMatchObject([{ itemId: 's.calm', reps: 2 }])
      const done = queue(graph, [next!, ...linked])
      expect(done.dueByFilter.all).toEqual([])
      expect(done.doneTodayTotal).toBe(1)
    }
  })

  it('考好幾個意思的題目：考過其中一個就不抽，改抽別的；抽到時一起算考過', () => {
    const both = q('q.both', ['s.calm', 's.surface.1'])
    const graph = withQuestions(both)
    const surface = state('s.surface.1', TODAY)
    const answers = [last('sense', 's.calm', '2026-12-01'), last('sense', 's.surface.1', '2026-12-01')]
    expect(all(graph, [calm, surface], answers)).toEqual(['q.both'])
    const reviewed = { ...state('s.calm', '2026-12-20'), lastReviewedAt: now.toISOString() }
    expect(all(graph, [reviewed, surface], answers)).toEqual(['s.surface.1'])
    // 前面先抽了單字卡，後面也不能抽同時考它的題目
    expect(all(graph, [calm, surface], [last('question', 'q.both', '2026-12-10'), ...answers]).sort()).toEqual(['s.calm', 's.surface.1'])
  })

  it('沒到期的意思今天經由題目考過，也算考過', () => {
    const both = q('q.both', ['s.calm', 's.surface.1'])
    const progress = [state('s.calm', '2026-12-10'), state('s.surface.1', '2026-12-30', '2026-12-10T03:00:00')]
    const { next, linked } = answerQuestion(both, { itemType: 'question', itemId: 'q.both' }, 3, progress, now)
    expect(linked.map((s) => s.itemId)).toEqual(['s.calm'])
    expect(all(withQuestions(both, q('q.2', ['s.surface.1'])), [next!, ...linked, { ...progress[1], dueDate: TODAY }])).toEqual([])
  })

  it('封存只管單字卡：題目照出並更新，卡維持封存；題目也封存就不出', () => {
    const question = q('q.calm', ['s.calm'])
    const graph = withQuestions(question)
    const archived = { ...calm, archived: true as const }
    expect(all(graph, [archived])).toEqual(['q.calm'])
    expect(answerQuestion(question, { itemType: 'question', itemId: 'q.calm' }, 3, [archived], now).linked[0]).toMatchObject({ archived: true, reps: 2 })
    const both = [archived, setArchived(undefined, { itemType: 'question', itemId: 'q.calm' }, true, now)]
    expect(all(graph, both)).toEqual([])
    // 統計的預計複習也用同一條規則
    expect(scheduledStates(graph.content.questions, [archived]).map((s) => s.archived)).toEqual([undefined])
    expect(scheduledStates(graph.content.questions, both).map((s) => [s.itemType, s.archived])).toEqual([['sense', true]])
  })

  it('沒連到意思的題目照自己的排程；題型篩選只從選到的題型抽', () => {
    const graph = withQuestions(q('q.free', []), q('q.pick', ['s.calm'], ['a', 'b']))
    const due = queue(graph, [calm])
    expect(due.dueByFilter.fill_in_blank.map(reviewItemId)).toEqual(['q.free'])
    expect(due.plan(['mcq']).map(reviewItemId)).toEqual(['q.pick'])
    expect(due.plan(['sense']).map(reviewItemId)).toEqual(['s.calm'])
    expect(due.dueByFilter.all).toHaveLength(2)
    const waiting: ReviewState = { itemType: 'question', itemId: 'q.free', intervalDays: 3, reps: 1, dueDate: '2026-12-19' }
    expect(all(graph, [waiting])).toEqual(['q.pick'])
  })

  it('同一個詞今天考過別的意思：不出單字卡，但可以出題目', () => {
    const progress = [{ ...state('s.surface.1', '2026-12-20'), lastReviewedAt: now.toISOString() }, state('s.surface.2', TODAY)]
    expect(all(withQuestions(), progress)).toEqual([])
    expect(all(withQuestions(q('q.s2', ['s.surface.2'])), progress)).toEqual(['q.s2'])
  })

  it('只有題目有進度的意思：用最早到期的那題補進度並維持封存，已有進度的不動', () => {
    const s = (itemId: string, dueDate: string): ReviewState => ({ itemType: 'question', itemId, stability: 5, difficulty: 5, intervalDays: 5, reps: 1, dueDate })
    const questions = [q('q.1', ['s.calm']), q('q.2', ['s.calm']), q('q.3', ['s.surface.1'])]
    const progress = [s('q.1', '2026-12-25'), s('q.2', '2026-12-20'), s('q.3', '2026-12-18'), state('s.surface.1', '2027-01-01')]
    const adopted = adoptQuestionProgress(questions, progress)
    expect(adopted).toEqual([{ ...progress[1], itemType: 'sense', itemId: 's.calm', archived: true }])
    expect(adoptQuestionProgress(questions, [...progress, ...adopted])).toEqual([])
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
    expect(ko.dueByFilter.all).toEqual([])
    // 封存與還沒加入複習的卡不算
    expect(ko.lockedWords).toBe(1)
    const zh = buildQueue(graph(), progress, ['en'], 'zh-Hant', TODAY)
    expect(zh.dueByFilter.sense.map(reviewItemId)).toEqual(['s.calm'])
    expect(zh.lockedWords).toBe(0)
  })
})
