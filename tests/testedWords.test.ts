import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, questionSchema, type Question, type ReviewLogEntry } from '../shared/model.ts'
import { buildQuestionPrompt, parseQuestionReply } from '../shared/questionBridge.ts'
import { applyQuestionEdit, draftFromQuestion } from '../shared/questionEdit.ts'
import { buildReadingPrompt, parseReadingReply } from '../shared/readingBridge.ts'
import { linkNewlyAdded, linkTestedWords, testedForms } from '../shared/testedWords.ts'
import { mostMissed, mostTested, testedRows } from '../src/testedStats.ts'
import { senseIdsOf, senseLinks } from '../shared/questionLinks.ts'

const parsed = parseExchangeFile({
  format: 'noema',
  version: 2,
  lexemes: [
    { id: 'l.go', lang: 'en', form: 'go' },
    { id: 'l.bank', lang: 'en', form: 'bank' },
    { id: 'l.go.id', lang: 'id', form: 'gol' },
  ],
  senses: [
    { id: 's.go', lexemeId: 'l.go', definition: 'move' },
    { id: 's.bank1', lexemeId: 'l.bank', definition: 'money' },
    { id: 's.bank2', lexemeId: 'l.bank', definition: 'river side' },
    { id: 's.gol', lexemeId: 'l.go.id', definition: 'gol' },
  ],
})
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
const graph = new ContentGraph({ ...emptyContent(), ...parsed.value })

const q = (id: string, extra: Partial<Question> = {}): Question =>
  questionSchema.parse({ id, type: 'fill_in_blank', lang: 'en', prompt: 'I {{went}} home.', source: 'ai', tags: [], ...extra })

describe('重點單字', () => {
  it('選填；舊題目沒有也能用，空的當成沒有，單一字串也接受', () => {
    expect(q('a').testedWords).toBeUndefined()
    expect(q('a', { testedWords: [] }).testedWords).toBeUndefined()
    expect(q('a', { testedWords: [' go ', 'go', ''] }).testedWords).toEqual(['go'])
    expect(q('a', { testedWords: 'go' as never }).testedWords).toEqual(['go'])
  })

  it('剛好一個意思才連；好幾個意思、別的語言、不在卡庫都不連', () => {
    expect(senseIdsOf(linkTestedWords(graph, q('a', { testedWords: ['Go'] })))).toEqual(['s.go'])
    expect(senseIdsOf(linkTestedWords(graph, q('a', { testedWords: ['bank'] })))).toEqual([])
    expect(senseIdsOf(linkTestedWords(graph, q('a', { testedWords: ['gol'] })))).toEqual([])
    // 已經指定意思的不會再加
    expect(senseIdsOf(linkTestedWords(graph, q('a', { testedWords: ['bank'], links: senseLinks(['s.bank2']) })))).toEqual(['s.bank2'])
  })

  it('出題：沒有指定詞時要求標原形，解析後連到意思', () => {
    const opts = { types: ['fill_in_blank' as const], count: 1, learnLang: 'en', systemLang: 'zh-Hant' }
    expect(buildQuestionPrompt(graph, { ...opts, senseIds: [], material: 'x' })).toContain('"testedWords"')
    expect(buildQuestionPrompt(graph, { ...opts, senseIds: ['s.go'] })).not.toContain('testedWords')
    const reply = [{ type: 'fill_in_blank', prompt: 'I {{went}} home.', senseIds: [], testedWords: ['go'] }]
    const r = parseQuestionReply(reply, { learnLang: 'en', graph })
    expect(r.ok && r.file.questions[0]).toMatchObject({ testedWords: ['go'], links: senseLinks(['s.go']) })
  })

  it('閱讀與克漏字也標', () => {
    const base = { lang: 'en', systemLang: 'zh-Hant' }
    for (const kind of ['reading', 'cloze'] as const) expect(buildReadingPrompt({ ...base, kind, count: 2 })).toContain('testedWords')
    const cloze = parseReadingReply(JSON.stringify({ passage: { title: 'T', body: 'I {{went}} to the {{bank}}.' }, testedWords: ['go', 'bank'] }), { ...base, kind: 'cloze', graph })
    expect(cloze.ok && cloze.questions[0]).toMatchObject({ testedWords: ['go', 'bank'], links: senseLinks(['s.go']) })
    const reading = parseReadingReply(JSON.stringify({ passage: { title: 'T', body: 'x' }, questions: [{ type: 'mcq', prompt: 'p', options: ['a', 'b'], answer: 'a', testedWords: ['go'] }] }), { ...base, kind: 'reading', graph })
    expect(reading.ok && senseIdsOf(reading.questions[0])).toEqual(['s.go'])
  })

  it('字第一次加入卡庫時既有題目連過去；原本就在的字不重連', () => {
    const added = new ContentGraph({
      ...graph.content,
      lexemes: [...graph.content.lexemes, { ...graph.content.lexemes[0], id: 'l.flee', form: 'flee' }],
      senses: [...graph.content.senses, { ...graph.content.senses[0], id: 's.flee', lexemeId: 'l.flee' }],
    })
    const [flee, go] = linkNewlyAdded(graph, added, [q('a', { testedWords: ['flee', 'go'] }), q('b', { testedWords: ['go'] })])
    expect(flee).toMatchObject({ links: senseLinks(['s.flee']), testedWords: ['flee', 'go'] })
    expect(senseIdsOf(go)).toEqual([])
  })

  it('編輯題目可以改與清掉', () => {
    const draft = draftFromQuestion(q('a', { testedWords: ['go', 'bank'] }), 'zh-Hant')
    expect(draft.testedWords).toBe('go、bank')
    const edited = applyQuestionEdit(q('a'), { ...draft, testedWords: 'run, walk' }, 'zh-Hant')
    expect(edited.ok && edited.question.testedWords).toEqual(['run', 'walk'])
    const cleared = applyQuestionEdit(q('a', { testedWords: ['go'] }), { ...draft, testedWords: '' }, 'zh-Hant')
    expect(cleared.ok && cleared.question.testedWords).toBeUndefined()
  })
})

describe('題目重點統計', () => {
  const questions = [
    q('q1', { links: senseLinks(['s.go']), testedWords: ['go'] }),
    q('q2', { testedWords: ['Bank'] }),
    q('q3', { links: senseLinks(['s.bank1', 's.go']) }),
    q('q4', { testedWords: ['flee'] }),
  ]
  const log = (itemId: string, ...grades: number[]): ReviewLogEntry[] => grades.map((grade) => ({ date: '2026-12-27', itemType: 'question', itemId, grade, firstReview: false }))
  const entries = [...log('q1', 1, 3), ...log('q3', 1), ...log('q4', 1), ...log('q2', 3, 3)]

  it('單字：連到的意思與標的字合在一起，不在卡庫的也算', () => {
    expect(testedForms(graph, questions[0])).toEqual(['go'])
    const rows = testedRows(graph, questions, entries, 'word')
    expect(mostTested(rows).map((r) => [r.form.toLowerCase(), r.questions, Boolean(r.lexemeId)])).toEqual([['bank', 2, true], ['go', 2, true], ['flee', 1, false]])
    // flee 只作答一次，不列入答錯率
    expect(mostMissed(rows).map((r) => [r.form.toLowerCase(), r.wrong, r.attempts])).toEqual([['go', 2, 3], ['bank', 1, 3]])
  })

  it('意思：只算連到的，連到兩個意思時各算一次', () => {
    const rows = testedRows(graph, questions, entries, 'sense')
    expect(mostTested(rows).map((r) => [r.senseId, r.questions])).toEqual([['s.go', 2], ['s.bank1', 1]])
    expect(mostMissed(rows).map((r) => r.senseId)).toEqual(['s.go'])
  })
})
