import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ContentData, type ReviewState } from '../shared/model.ts'
import { buildPracticeReviewPrompt } from '../shared/practiceBridge.ts'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { buildQueue, reviewItemId } from '../src/reviewQueue.ts'

describe('buildQueue（SM-2 單題混合流與 Passage 排除）', () => {
  it('排除掛在 passageId 的閱讀題、交錯排列單題流並分類過濾與統計 SM-2', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 2,
      lexemes: [
        { id: 'lex.en.apple', lang: 'en', form: 'apple' },
        { id: 'lex.en.book', lang: 'en', form: 'book' },
      ],
      senses: [
        { id: 'sen.en.apple', lexemeId: 'lex.en.apple', definitionTranslations: { 'zh-Hant': '蘋果' } },
        { id: 'sen.en.book', lexemeId: 'lex.en.book', definitionTranslations: { 'zh-Hant': '書' } },
      ],
      passages: [{ id: 'pas.1', lang: 'en', title: 'Reading One', body: 'An apple a day.' }],
      questions: [
        {
          id: 'q.mcq',
          type: 'mcq',
          lang: 'en',
          prompt: 'Pick fruit',
          options: ['apple', 'book'],
          answer: 'apple',
          source: 'manual',
        },
        {
          id: 'q.blank',
          type: 'fill_in_blank',
          lang: 'en',
          prompt: 'I read a {{book}}.',
          source: 'manual',
        },
        {
          id: 'q.reading',
          type: 'mcq',
          lang: 'en',
          passageId: 'pas.1',
          prompt: 'What fruit?',
          options: ['apple', 'pear'],
          answer: 'apple',
          source: 'manual',
        },
      ],
    })
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
    const content: ContentData = { ...emptyContent(), ...parsed.value }
    const graph = new ContentGraph(content)

    const progress: ReviewState[] = [
      {
        itemType: 'sense',
        itemId: 'sen.en.book',
        stability: 400,
        difficulty: 5,
        intervalDays: 180,
        reps: 5,
        dueDate: '2027-12-01',
      },
      // 單字卡要解鎖（有進度）才進複習
      { itemType: 'sense', itemId: 'sen.en.apple', difficulty: 5, intervalDays: 0, reps: 0, dueDate: '2026-12-14' },
      {
        itemType: 'question',
        itemId: 'q.blank',
        difficulty: 5,
        intervalDays: 1,
        reps: 1,
        dueDate: '2026-12-14',
      },
    ]

    const queue = buildQueue(graph, progress, ['en'], 'zh-Hant', '2026-12-14')
    expect(queue.exercises.map((e) => (e.itemType === 'question' ? e.question.id : ''))).toEqual(['q.mcq', 'q.blank'])
    expect(queue.dueItems.map(reviewItemId)).toEqual(['sen.en.apple', 'q.mcq', 'q.blank'])
    expect(queue.dueByFilter.sense.map(reviewItemId)).toEqual(['sen.en.apple'])
    expect(queue.dueByFilter.mcq.map(reviewItemId)).toEqual(['q.mcq'])
    expect(queue.dueByFilter.fill_in_blank.map(reviewItemId)).toEqual(['q.blank'])
    expect(queue.reviewCounts).toEqual({ reviewing: 3, due: 3, mastered: 1 })
  })
})

describe('buildPracticeReviewPrompt', () => {
  it('針對對話與翻譯產生包含主題、作答與對應審核指令的 Prompt', () => {
    const dlg = buildPracticeReviewPrompt({
      mode: 'dialogue',
      learnLang: 'en',
      systemLang: 'zh-Hant',
      title: 'Café order',
      prompt: 'Barista: What can I get you?',
      input: 'I want coffee please.',
    })
    expect(dlg).toContain('情境對話練習')
    expect(dlg).toContain('Café order')
    expect(dlg).toContain('I want coffee please.')

    const tr = buildPracticeReviewPrompt({
      mode: 'translation',
      learnLang: 'ko',
      systemLang: 'zh-Hant',
      title: '吃飯',
      input: '밥을 먹었어요.',
    })
    expect(tr).toContain('翻譯／造句練習')
    expect(tr).toContain('밥을 먹었어요.')
  })
})

describe('Vault 與 API：practiceSessions 儲存、匯出匯入與 AI 審核', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-prac-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('POST /api/practice/apply：更新讀與說的熟練度，沒開始的卡維持封存；不存在的意思整批拒絕', async () => {
    const post = (url: string, body: unknown) =>
      app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    await post('/api/import', {
      file: { format: 'noema', version: 2, lexemes: [{ id: 'lex.en.latte', lang: 'en', form: 'latte' }], senses: [{ id: 'sense.latte', lexemeId: 'lex.en.latte', definitionTranslations: { 'zh-Hant': '拿鐵' } }] },
    })
    const bad = await post('/api/practice/apply', { changes: [{ senseId: 'sense.nope', skill: 'speaking', verdict: 'mastered' }] })
    expect(bad.status).toBe(404)
    const res = await post('/api/practice/apply', {
      changes: [
        { senseId: 'sense.latte', skill: 'speaking', verdict: 'mastered' },
        { senseId: 'sense.latte', skill: 'reading', verdict: 'shaky' },
      ],
    })
    expect(await res.json()).toEqual({ updated: 1 })
    const [state] = (await vault.loadProgress()) as ReviewState[]
    expect(state).toMatchObject({ itemId: 'sense.latte', speaking: 1, archived: true, reps: 1 })
  })

  it('POST /api/progress/speaking：手動設說的熟練度，讀的進度不動；0 拿掉', async () => {
    const post = (url: string, body: unknown) =>
      app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    await post('/api/import', {
      file: { format: 'noema', version: 2, lexemes: [{ id: 'lex.en.mocha', lang: 'en', form: 'mocha' }], senses: [{ id: 'sense.mocha', lexemeId: 'lex.en.mocha', definitionTranslations: { 'zh-Hant': '摩卡' } }] },
    })
    expect((await post('/api/progress/speaking', { senseId: 'sense.nope', level: 2 })).status).toBe(404)
    const first = await (await post('/api/progress/speaking', { senseId: 'sense.mocha', level: 3 })).json()
    expect(first).toMatchObject({ itemId: 'sense.mocha', speaking: 3, archived: true, reps: 0 })
    await post('/api/progress/mastery', { itemType: 'sense', itemId: 'sense.mocha', level: 2 })
    const cleared = (await (await post('/api/progress/speaking', { senseId: 'sense.mocha', level: 0 })).json()) as ReviewState
    expect(cleared.speaking).toBeUndefined()
    const [state] = (await vault.loadProgress()) as ReviewState[]
    expect(state.speaking).toBeUndefined()
    expect(state.stability).toBeGreaterThan(0)
  })

  it('POST /api/practice-sessions 寫入檔案，DELETE 移除並支援進度匯出匯入與舊版相容', async () => {
    const createRes = await app.request('/api/practice-sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'reading',
        lang: 'en',
        systemLang: 'zh-Hant',
        title: 'Passage 1',
        passageId: 'pas.1',
        score: { correct: 2, total: 3 },
        reviewSource: 'static',
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as { id: string; mode: string; score: { correct: number; total: number } }
    expect(created.mode).toBe('reading')
    expect(created.score).toEqual({ correct: 2, total: 3 })

    const vaultRes = (await (await app.request('/api/vault')).json()) as {
      practiceSessions: unknown[]
      progress: unknown[]
    }
    expect(vaultRes.practiceSessions).toHaveLength(1)
    expect(vaultRes.progress).toEqual([]) // 不進 SM-2 排程

    const onDisk = JSON.parse(await readFile(path.join(dir, 'progress/practice-sessions.json'), 'utf8'))
    expect(onDisk).toHaveLength(1)

    const exported = (await (await app.request('/api/export/progress')).json()) as { practiceSessions: unknown[] }
    expect(exported.practiceSessions).toHaveLength(1)

    // 刪除後匯入舊版（無 practiceSessions）與完整備份都正常
    const delRes = await app.request(`/api/practice-sessions/${created.id}`, { method: 'DELETE' })
    expect(delRes.status).toBe(200)
    expect((await app.request(`/api/practice-sessions/${created.id}`, { method: 'DELETE' })).status).toBe(404)

    const legacyRes = await app.request('/api/import/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'noema-progress', version: 2, reviewStates: [] }),
    })
    expect(legacyRes.status).toBe(200)

    const roundTripRes = await app.request('/api/import/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(exported),
    })
    expect(roundTripRes.status).toBe(200)
    const afterImport = (await (await app.request('/api/vault')).json()) as { practiceSessions: unknown[] }
    expect(afterImport.practiceSessions).toHaveLength(1)
  })

  it('POST /api/ai/practice-review 無設定回 409，有設定時呼叫 LLM 並回傳評語', async () => {
    const body = JSON.stringify({
      mode: 'translation',
      learnLang: 'en',
      systemLang: 'zh-Hant',
      title: 'Greeting',
      input: 'Nice to meet you.',
    })
    const locked = await app.request('/api/ai/practice-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    expect(locked.status).toBe(409)

    const withAi = createApp(vault, {
      ai: { baseUrl: 'https://example.test/v1', model: 'mock-model', apiKey: 'k' },
      fetch: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: '語氣自然，文法正確。' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    })
    const okRes = await withAi.request('/api/ai/practice-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({ ok: true, feedback: '語氣自然，文法正確。' })
  })
})
