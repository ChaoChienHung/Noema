import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { SQLITE_SCHEMA_VERSION, Vault, VAULT_DB_FILE } from '../server/vault.ts'
import { checkReferences, filterContent, parseExchangeFile } from '../shared/exchange.ts'
import { grammarLesson, grammarName, grammarPoints, grammarQuestions, GRAMMAR_PRACTICE_SIZE, missingGrammar } from '../shared/grammar.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ReviewState } from '../shared/model.ts'
import { pickFromPack } from '../shared/packSelect.ts'
import { applyQuestionEdit, draftFromQuestion } from '../shared/questionEdit.ts'
import { answerQuestion, scheduledStates } from '../shared/senseReview.ts'
import { buildQueue, reviewItemId } from '../src/reviewQueue.ts'
import { testedRows } from '../src/testedStats.ts'

const TODAY = '2026-12-16'
const NOW = new Date('2026-12-16T04:00:00Z')
const g = (id: string) => ({ type: 'grammar' as const, id })
const point = (id: string, lang = 'en', order = 1) => ({ id, lang, name: { 'zh-Hant': `文法 ${id}` }, lessons: { 'zh-Hant': [{ type: 'text', text: '說明' }] }, order })
const question = (id: string, links: object[] = []) => ({ id, type: 'fill_in_blank', lang: 'en', prompt: 'I {{am}} here.', source: 'manual', links })
const file = {
  format: 'noema',
  version: 4,
  lexemes: [{ id: 'l.be', lang: 'en', form: 'be' }],
  senses: [{ id: 's.be', lexemeId: 'l.be', definitionTranslations: { 'zh-Hant': '是' } }],
  grammar: [point('g.past', 'en', 2), point('g.be')],
  questions: [question('q.1', [g('g.be')]), question('q.2', [g('g.be')]), question('q.both', [g('g.past'), { type: 'sense', id: 's.be' }]), question('q.free')],
}
const load = (raw: object = file) => {
  const parsed = parseExchangeFile(raw)
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return parsed.value
}
const state = (itemType: ReviewState['itemType'], itemId: string, dueDate = TODAY, extra: Partial<ReviewState> = {}): ReviewState => ({ itemType, itemId, difficulty: 5, intervalDays: 1, reps: 1, dueDate, ...extra })
const queue = (progress: ReviewState[]) => buildQueue(new ContentGraph(load()), progress, ['en'], 'zh-Hant', TODAY)
const dueIds = (progress: ReviewState[]) => queue(progress).dueByFilter.all.map(reviewItemId)

describe('文法點的格式', () => {
  it('題目只能連到存在、同一個語言的文法點', () => {
    expect(checkReferences(load())).toEqual([])
    expect(checkReferences(load({ ...file, grammar: [point('g.be')] })).map((i) => i.message)).toEqual(['找不到文法點 g.past'])
    expect(checkReferences(load({ ...file, grammar: [point('g.be'), point('g.past', 'id')] }))).toHaveLength(1)
  })

  it('說明至少要有一種語言；沒有系統語言的版本時顯示有的那一份', () => {
    expect(parseExchangeFile({ ...file, grammar: [{ ...point('g.be'), lessons: {} }] }).ok).toBe(false)
    const [be] = grammarPoints(load(), 'en')
    expect(be.id).toBe('g.be')
    expect([grammarName(be, 'en'), grammarLesson(be, 'en').lang]).toEqual(['文法 g.be', 'zh-Hant'])
  })

  it('匯出語言或標籤、從內容包挑題目時，帶上連到的文法點', () => {
    expect(filterContent(load(), { lang: 'en' }).grammar).toHaveLength(2)
    expect(filterContent(load(), { lang: 'ko' }).grammar).toEqual([])
    const tagged = load({ ...file, questions: [{ ...question('q.1', [g('g.be')]), tags: ['x'] }] })
    expect(filterContent(tagged, { tag: 'x' }).grammar.map((p) => p.id)).toEqual(['g.be'])
    const none = new Set<string>()
    const existing = { lexemes: none, senses: none, symbols: none, questions: none, passages: none, grammar: none }
    const picked = pickFromPack(file, { senses: none, symbols: none, questions: new Set(['q.1']) }, existing)
    expect((picked.grammar as { id: string }[]).map((p) => p.id)).toEqual(['g.be'])
  })

  it('編輯題目可以改文法點，其他連結不動', () => {
    const q = load().questions.find((x) => x.id === 'q.both')!
    const edited = applyQuestionEdit(q, { ...draftFromQuestion(q, 'zh-Hant'), grammarIds: ['g.be'] }, 'zh-Hant')
    expect(edited.ok && edited.question.links).toEqual([{ type: 'sense', id: 's.be' }, g('g.be')])
  })
})

describe('文法點的複習', () => {
  const both = () => load().questions.find((q) => q.id === 'q.both')!

  it('還沒開始學或封存的文法點不出題；開始後到期才從它的題目抽一題', () => {
    expect(dueIds([])).toEqual(expect.arrayContaining(['q.free']))
    expect(dueIds([])).not.toEqual(expect.arrayContaining(['q.1']))
    expect(dueIds([state('grammar', 'g.be', TODAY, { archived: true })])).not.toEqual(expect.arrayContaining(['q.1']))
    const due = dueIds([state('grammar', 'g.be')])
    expect(due.filter((id) => id === 'q.1' || id === 'q.2')).toHaveLength(1)
    expect(dueIds([state('grammar', 'g.be', '2026-12-20')]).some((id) => id === 'q.1' || id === 'q.2')).toBe(false)
    expect(queue([state('grammar', 'g.be')]).reviewCounts.reviewing).toBe(1)
  })

  it('今天考過就不再抽', () => {
    const done = state('grammar', 'g.be', TODAY, { lastReviewedAt: NOW.toISOString() })
    expect(dueIds([done]).some((id) => id === 'q.1' || id === 'q.2')).toBe(false)
  })

  it('作答更新複習中的文法點與意思；沒開始或封存的文法點不動', () => {
    const item = { itemType: 'question' as const, itemId: 'q.both' }
    const linked = (progress: ReviewState[]) => answerQuestion(both(), item, 3, progress, NOW).linked.map((s) => s.itemId)
    expect(linked([])).toEqual(['s.be'])
    expect(linked([state('grammar', 'g.past', TODAY, { archived: true })])).toEqual(['s.be'])
    expect(linked([state('grammar', 'g.past')])).toEqual(['s.be', 'g.past'])
    // 還沒到期又答對：不更新；答錯照樣更新
    const later = [state('grammar', 'g.past', '2026-12-30', { lastReviewedAt: '2026-12-10T00:00:00Z' }), state('sense', 's.be', '2026-12-30', { lastReviewedAt: '2026-12-10T00:00:00Z' })]
    expect(linked(later)).toEqual([])
    expect(answerQuestion(both(), item, 1, later, NOW).linked).toHaveLength(2)
  })

  it('預計複習量：文法點算自己的日期，沒有題目可考的不算', () => {
    const progress = [state('grammar', 'g.be'), state('grammar', 'g.none'), state('question', 'q.1')]
    expect(scheduledStates(load().questions, progress).map((s) => s.itemId)).toEqual(['g.be'])
  })

  it('練習一次最多固定題數，題目多時先出最久沒做的', () => {
    const many = load({ ...file, questions: Array.from({ length: 12 }, (_, i) => question(`q.${i}`, [g('g.be')])) })
    const picked = grammarQuestions(many, 'g.be', 'zh-Hant', new Map([['q.0', '2026-12-15'], ['q.1', '2026-12-14']]))
    expect(picked).toHaveLength(GRAMMAR_PRACTICE_SIZE)
    expect(picked.map((q) => q.id)).not.toEqual(expect.arrayContaining(['q.0']))
  })

  it('題目重點可以用文法統計', () => {
    const c = load()
    const log = [{ date: TODAY, itemType: 'question' as const, itemId: 'q.1', grade: 1 as const, firstReview: true }]
    const rows = testedRows(new ContentGraph({ ...emptyContent(), ...c }), c.questions, log, 'grammar', 'zh-Hant')
    expect(rows.find((r) => r.key === 'g.be')).toMatchObject({ form: '文法 g.be', questions: 2, attempts: 1, wrong: 1 })
  })
})

describe('文法點存進 Vault', () => {
  let dir: string
  const open = () => new DatabaseSync(path.join(dir, VAULT_DB_FILE))
  beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'noema-grammar-')) })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('從 version 3 升級：先備份；內容與進度不變，之後可以加文法點、開始複習、作答', async () => {
    const first = new Vault(dir)
    await first.init()
    const before = load({ ...file, version: 3, grammar: [], questions: [question('q.free')] })
    await first.saveContent(before)
    await first.saveProgress([state('question', 'q.free', '2026-12-30'), state('sense', 's.be', '2026-12-25')])
    const saved = [await first.loadContent(), await first.loadProgress()]
    first.close()
    const db = open()
    db.exec("DROP TABLE grammar_points; UPDATE meta SET value = '3' WHERE key = 'schema_version'")
    db.close()

    const vault = new Vault(dir)
    await vault.init()
    expect(vault.schemaUpgrade).toMatchObject({ from: 3, to: SQLITE_SCHEMA_VERSION })
    expect((await readdir(dir)).filter((f) => f.startsWith('noema-v3-backup-'))).toHaveLength(1)
    expect([await vault.loadContent(), await vault.loadProgress()]).toEqual(saved)

    const app = createApp(vault)
    const post = async (url: string, body: object) => {
      const res = await app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      return { status: res.status, body: (await res.json()) as { linked?: ReviewState[] } }
    }
    expect((await post('/api/import', { file })).status).toBe(200)
    expect((await vault.loadContent()).grammar.map((p) => p.id)).toEqual(['g.be', 'g.past'])
    expect((await post('/api/progress/archived', { itemType: 'grammar', itemId: 'g.nope', archived: false })).status).not.toBe(200)
    expect((await post('/api/progress/archived', { itemType: 'grammar', itemId: 'g.be', archived: false })).status).toBe(200)
    const guard = { at: new Date().toISOString(), previous: null }
    const answer = { itemType: 'question', itemId: 'q.1', grade: 3, anchor: 'scheduled', guard }
    const once = await post('/api/review', answer)
    expect(once.body.linked).toMatchObject([{ itemType: 'grammar', itemId: 'g.be', reps: 1 }])
    // 回應遺失後重送：不重複計算，仍回報一起更新的文法點
    const again = await post('/api/review', answer)
    expect(again.body.linked).toMatchObject([{ itemId: 'g.be', reps: 1 }])
    vault.close()
  })
})

describe('英文課程的文法', async () => {
  const raw = JSON.parse(await readFile('content/languages/en/course.json', 'utf8'))
  const course = load(raw)

  it('每個文法點都有說明和至少 6 題，題目不必連故事就能匯入', () => {
    expect(course.grammar.length).toBeGreaterThanOrEqual(9)
    for (const p of course.grammar) {
      expect(p.lessons['zh-Hant'].length, p.id).toBeGreaterThan(2)
      expect(grammarQuestions(course, p.id, 'zh-Hant').length, p.id).toBeGreaterThanOrEqual(6)
    }
    const pack = missingGrammar(raw, emptyContent())
    const parsed = load(pack.file)
    expect(checkReferences(parsed)).toEqual([])
    expect([pack.points, pack.questions]).toEqual([parsed.grammar.length, parsed.questions.length])
    expect(missingGrammar(raw, { grammar: course.grammar })).toMatchObject({ points: 0, updated: 0, questions: 0 })
    // 只換順序：要更新，但不算改寫
    const moved = missingGrammar(raw, { grammar: course.grammar.map((p, i) => (i ? p : { ...p, order: 99 })) })
    expect([moved.points, moved.updated, (moved.file.grammar as unknown[]).length]).toEqual([0, 0, 1])
    // 內建改寫過的課：算更新，連同題目換成新版
    const old = course.grammar.map((p, i) => (i ? p : { ...p, summary: { 'zh-Hant': '舊的' } }))
    const changed = missingGrammar(raw, { grammar: old })
    expect([changed.points, changed.updated]).toEqual([0, 1])
    expect(changed.resolutions[`grammar:${old[0].id}`]).toBe('incoming')
  })
})
