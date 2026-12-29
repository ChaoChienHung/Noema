import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ReviewState } from '../shared/model.ts'
import { buildDialoguePrompt, buildTranslationPrompt } from '../shared/practiceBridge.ts'
import { applyPracticeChanges, blankSenseResults, linkedReviews, nextSpeaking, parsePracticeFeedback, planFeedback, questionChanges } from '../shared/practiceFeedback.ts'
import { masteryOf, review } from '../shared/srs.ts'
import { senseLinks } from '../shared/questionLinks.ts'

function graph() {
  const parsed = parseExchangeFile({
    format: 'noema',
    version: 2,
    lexemes: [
      { id: 'lex.en.order', lang: 'en', form: 'order' },
      { id: 'lex.en.latte', lang: 'en', form: 'latte' },
    ],
    senses: [
      { id: 'sense.order.1', lexemeId: 'lex.en.order', definitionTranslations: { 'zh-Hant': '點餐' } },
      { id: 'sense.order.2', lexemeId: 'lex.en.order', definitionTranslations: { 'zh-Hant': '命令' } },
      { id: 'sense.latte', lexemeId: 'lex.en.latte', definitionTranslations: { 'zh-Hant': '拿鐵' } },
    ],
  })
  if (!parsed.ok) throw new Error('fixture')
  return new ContentGraph({ ...emptyContent(), ...parsed.value })
}

const reply = (words: unknown[]) => '好的，以下是回饋：\n```json\n' + JSON.stringify({ summary: '不錯', corrections: [{ original: 'I want latte', better: "I'd like a latte", why: '較禮貌' }], words }) + '\n```'

describe('實戰回饋', () => {
  it('對話 Prompt：主題與情境選填、列出想練的詞與 senseId、結束時要 JSON', () => {
    const free = buildDialoguePrompt({ learnLang: 'en', systemLang: 'zh-Hant', targets: [] })
    expect(free).toContain('自由對話')
    expect(free).toContain('```json')
    const p = buildDialoguePrompt({ learnLang: 'en', systemLang: 'zh-Hant', topic: '咖啡店', scenario: '店員很忙', targets: [{ form: 'latte', gloss: '拿鐵', senseId: 'sense.latte' }, { form: 'to go' }] })
    expect(p).toContain('主題：咖啡店')
    expect(p).toContain('情境：店員很忙')
    expect(p).toContain('latte（拿鐵） [sense.latte]')
    expect(p).toContain('  - to go')
    expect(p).toContain('一次只說一輪')
  })

  it('翻譯 Prompt：方向自選，沒給原文就由 LLM 出題；說／讀依方向分', () => {
    const p = buildTranslationPrompt({ from: 'zh-Hant', to: 'en', systemLang: 'zh-Hant', topic: '旅遊', targets: [] })
    expect(p).toContain('把 中文（繁體） (zh-Hant) 翻成 English (en)')
    expect(p).toContain('由你出題，主題「旅遊」')
    expect(p).toContain('English (en) 的詞是 speaking')
    const withSource = buildTranslationPrompt({ from: 'en', to: 'zh-Hant', systemLang: 'zh-Hant', source: 'Hello there.', targets: [] })
    expect(withSource).toContain('Hello there.')
    expect(withSource).not.toContain('由你出題')
  })

  it('解析：從回答取出 JSON，格式不對的詞略過', () => {
    const r = parsePracticeFeedback(reply([{ form: 'latte', lang: 'en', skill: 'speaking', verdict: 'shaky' }, { form: 'x', skill: 'writing', verdict: 'ok' }]))
    expect(r.ok && r.feedback.words.map((w) => w.form)).toEqual(['latte'])
    expect(r.ok && r.skipped).toBe(1)
    expect(r.ok && r.feedback.corrections[0].better).toBe("I'd like a latte")
    expect(parsePracticeFeedback('no json here').ok).toBe(false)
  })

  it('對到卡庫：照抄的 senseId 優先、同拼法列所有意思、卡庫沒有的是新詞', () => {
    const r = parsePracticeFeedback(
      reply([
        { form: 'order', lang: 'en', senseId: 'sense.order.1', skill: 'speaking', verdict: 'mastered' },
        { form: 'Order', lang: 'en', skill: 'reading', verdict: 'shaky' },
        { form: 'barista', lang: 'en', skill: 'reading', verdict: 'unknown' },
        { form: 'barista', skill: 'speaking', verdict: 'unknown' },
      ]),
    )
    if (!r.ok) throw new Error('parse')
    const plan = planFeedback(graph(), r.feedback, 'en')
    expect(plan.items.map((i) => i.candidates)).toEqual([['sense.order.1'], ['sense.order.1', 'sense.order.2'], [], []])
    expect(plan.newWords).toEqual([{ lang: 'en', form: 'barista' }])
  })

  it('說的熟練度：熟練 +1、不穩不變、用錯 −1、不知道歸 0', () => {
    expect([nextSpeaking(6, 'mastered'), nextSpeaking(2, 'shaky'), nextSpeaking(0, 'misused'), nextSpeaking(4, 'unknown')]).toEqual([6, 2, 0, 0])
  })

  it('套用：讀是一次複習評分、說是標記；同一張卡取最差；封存或沒開始的卡維持封存', () => {
    const now = new Date('2026-12-19T10:00:00Z')
    const active = review(undefined, { itemType: 'sense', itemId: 'sense.latte' }, 3, new Date('2026-12-10T10:00:00Z'))
    const archived: ReviewState = { ...review(undefined, { itemType: 'sense', itemId: 'sense.order.1' }, 4, new Date('2026-12-01T10:00:00Z')), archived: true, speaking: 3 }
    const changed = applyPracticeChanges(
      [active, archived],
      [
        { senseId: 'sense.latte', skill: 'reading', verdict: 'mastered' },
        { senseId: 'sense.latte', skill: 'reading', verdict: 'unknown' },
        { senseId: 'sense.latte', skill: 'speaking', verdict: 'mastered' },
        { senseId: 'sense.order.1', skill: 'speaking', verdict: 'misused' },
        { senseId: 'sense.order.2', skill: 'speaking', verdict: 'mastered' },
      ],
      now,
    )
    const by = new Map(changed.map((s) => [s.itemId, s]))
    const latte = by.get('sense.latte')!
    expect(latte.archived).toBeUndefined()
    expect(latte.speaking).toBe(1)
    expect(latte.lastReviewedAt).toBe(now.toISOString())
    expect(masteryOf(latte)).toBeLessThanOrEqual(masteryOf(active))
    const order = by.get('sense.order.1')!
    expect(order.archived).toBe(true)
    expect(order.speaking).toBe(2)
    expect(order.stability).toBe(archived.stability)
    expect(by.get('sense.order.2')).toMatchObject({ archived: true, speaking: 1, reps: 0 })
  })

  it('一般複習不會弄丟說的熟練度', () => {
    const prev: ReviewState = { ...review(undefined, { itemType: 'sense', itemId: 's' }, 3), speaking: 4 }
    expect(review(prev, { itemType: 'sense', itemId: 's' }, 1).speaking).toBe(4)
  })
})

describe('閱讀題的作答結果回饋到卡', () => {
  it('答對算記得、答錯算忘了；同一張卡在好幾題時取最差的那次', () => {
    const typed = (senseIds: string[]) => ({ type: 'fill_in_blank' as const, tags: [], links: senseLinks(senseIds) })
    const changes = questionChanges([
      { question: typed(['s.a', 's.b']), correct: true },
      { question: typed(['s.b']), correct: false },
    ])
    expect(changes).toEqual([
      { senseId: 's.a', skill: 'reading', verdict: 'mastered' },
      { senseId: 's.b', skill: 'reading', verdict: 'mastered' },
      { senseId: 's.b', skill: 'reading', verdict: 'misused' },
    ])
    const now = new Date('2026-12-19T10:00:00Z')
    const changed = applyPracticeChanges([], changes, now)
    const a = changed.find((s) => s.itemId === 's.a')!
    const b = changed.find((s) => s.itemId === 's.b')!
    // s.b 有一題答錯，用「忘了」評分，記憶穩定度比答對的 s.a 低
    expect(b.stability!).toBeLessThan(a.stability!)
    // 沒有進度的卡回饋後仍是封存（不會自己跑進複習）
    expect(changed.every((s) => s.archived)).toBe(true)
    expect(changed.map((s) => s.itemId).sort()).toEqual(['s.a', 's.b'])
  })
})

describe('題目更新單字', () => {
  const now = new Date(2026, 11, 27, 12)
  const question = (extra: object) => ({ type: 'fill_in_blank' as const, tags: [] as string[], links: senseLinks(['s.a']), ...extra })
  const state = (dueDate: string): ReviewState => ({ itemType: 'sense', itemId: 's.a', stability: 30, difficulty: 5, intervalDays: 30, reps: 5, dueDate, lastReviewedAt: new Date(2026, 10, 27, 12).toISOString() })

  it('到期：自己寫出來算記得；選項、詞庫、詞塊只算困難；答錯算忘了', () => {
    const days = (q: object, grade: 1 | 3) => linkedReviews(question(q), grade, [state('2026-12-27')], now)[0].intervalDays
    expect(days({}, 3)).toBe(90)
    expect(days({ type: 'mcq', options: ['a', 'b'] }, 3)).toBe(44)
    expect(days({ options: ['a', 'b'] }, 3)).toBe(44)
    expect(days({ type: 'transform', tags: ['sentence-building'] }, 3)).toBe(44)
    expect(days({}, 1)).toBe(4)
  })

  it('還沒到期：答對不更新；答錯只會把下次複習提前', () => {
    expect(linkedReviews(question({}), 3, [state('2026-12-30')], now)).toEqual([])
    expect(linkedReviews(question({}), 1, [state('2027-01-20')], now)[0].dueDate).toBe('2026-12-31')
    expect(linkedReviews(question({}), 1, [state('2026-12-28')], now)[0].dueDate).toBe('2026-12-28')
  })

  it('連到好幾個意思時一起算；封存的卡更新熟練度但維持封存', () => {
    const changed = linkedReviews(question({ links: senseLinks(['s.a', 's.b']) }), 1, [{ ...state('2026-12-27'), archived: true }], now)
    expect(changed.map((s) => [s.itemId, s.archived, s.reps])).toEqual([['s.a', true, 6], ['s.b', true, 1]])
  })

  it('克漏字：每個詞只看自己的格子；對不到格子的詞整題全對才算', () => {
    const senses = [{ senseId: 's.bake', form: 'bake' }, { senseId: 's.go', form: 'go' }]
    expect(blankSenseResults(senses, [['baking'], ['went']], [true, false])).toEqual([{ senseId: 's.bake', correct: true }])
    expect(blankSenseResults(senses, [['baking'], ['went']], [false, true])).toEqual([{ senseId: 's.bake', correct: false }])
    expect(blankSenseResults(senses, [['baking'], ['went']], [true, true])).toHaveLength(2)
  })
})

describe('CEFR 程度估計', () => {
  it('解析 level；大小寫與 +／- 都接受，格式不對就略過不影響其他欄位', () => {
    const ok = parsePracticeFeedback('```json\n{"summary":"好","level":{"cefr":"b1+","why":"用詞夠但時態常錯"},"words":[]}\n```')
    expect(ok.ok && ok.feedback.level).toEqual({ cefr: 'B1+', why: '用詞夠但時態常錯' })
    const bad = parsePracticeFeedback('{"summary":"好","level":{"cefr":"intermediate"},"words":[]}')
    expect(bad.ok && bad.feedback.level).toBeUndefined()
    expect(bad.ok && bad.feedback.summary).toBe('好')
  })

  it('對話與翻譯的 Prompt 都要求估計 CEFR', () => {
    expect(buildDialoguePrompt({ learnLang: 'en', systemLang: 'zh-Hant', topic: '', scenario: '', targets: [] })).toContain('CEFR')
    expect(buildTranslationPrompt({ from: 'zh-Hant', to: 'en', systemLang: 'zh-Hant', topic: '', source: '', targets: [] }, 'en')).toContain('CEFR')
  })
})
