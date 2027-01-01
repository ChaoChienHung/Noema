import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aiConfigFromEnv, type FetchLike } from '../server/ai.ts'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { ContentGraph } from '../shared/graph.ts'
import { buildQuestionPrompt } from '../shared/questionBridge.ts'

let dir: string
let vault: Vault

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-ai-'))
  vault = new Vault(dir)
  await vault.init()
  const sample = JSON.parse(await readFile(path.resolve('tests/fixtures/sample-food.json'), 'utf8'))
  const res = await createApp(vault).request('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file: sample }),
  })
  expect(res.status).toBe(200)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const body = { senseIds: ['sense.id.beras'], types: ['fill_in_blank'], count: 2, learnLang: 'id', systemLang: 'zh-Hant' }

/** 假的 OpenAI 相容端點：記下請求，回傳固定的文字 */
function fakeLlm(content: string, status = 200) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(status === 200 ? { choices: [{ message: { content } }] } : { error: { message: 'quota' } }), { status })
  }
  return { fetch, calls }
}

async function post(app: ReturnType<typeof createApp>, url: string, data: unknown) {
  const res = await app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  return { status: res.status, json: (await res.json()) as any }
}

describe('aiConfigFromEnv', () => {
  it('baseUrl 與 model 都有才算設定好，API Key 選填', () => {
    expect(aiConfigFromEnv({})).toBeUndefined()
    expect(aiConfigFromEnv({ NOEMA_AI_BASE_URL: 'http://localhost:11434/v1' })).toBeUndefined()
    expect(aiConfigFromEnv({ NOEMA_AI_BASE_URL: 'http://x/v1/', NOEMA_AI_MODEL: 'm' })).toEqual({ baseUrl: 'http://x/v1', model: 'm', apiKey: undefined })
  })
})

describe('/api/ai', () => {
  it('沒有設定時 status 是鎖住的，出題回 409', async () => {
    const app = createApp(vault)
    expect(await (await app.request('/api/ai/status')).json()).toEqual({ available: false })
    expect((await post(app, '/api/ai/questions', body)).status).toBe(409)
  })

  it('呼叫模型、解析成題目，但不寫入 Vault', async () => {
    const reply = '```json\n{"format":"noema","version":2,"questions":[{"type":"fill_in_blank","prompt":"Saya beli {{beras}}.","senseIds":["sense.id.beras"]},{"type":"mcq","prompt":"?","options":["beras","air"],"answer":"beras"}]}\n```'
    const llm = fakeLlm(reply)
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'test-model', apiKey: 'k' }, fetch: llm.fetch })
    expect(await (await app.request('/api/ai/status')).json()).toEqual({ available: true, model: 'test-model', track: 'api' })

    const before = (await vault.loadContent()).questions.length
    const res = await post(app, '/api/ai/questions', { ...body, tags: ['ai-batch'] })
    expect(res.status).toBe(200)
    expect(res.json.file.questions).toHaveLength(2)
    expect(res.json.file.questions[0]).toMatchObject({ lang: 'id', source: 'ai', tags: ['ai-batch'] })
    expect(llm.calls[0].url).toBe('http://llm/v1/chat/completions')
    expect((llm.calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer k')
    const sent = JSON.parse(llm.calls[0].init.body as string)
    expect(sent.model).toBe('test-model')
    expect(sent.messages[0].content).toContain('senseId: sense.id.beras')
    expect((await vault.loadContent()).questions).toHaveLength(before)
  })

  it('「多個答案」也傳到 API，Prompt 和複製的那份完全一樣', async () => {
    const llm = fakeLlm('[]')
    const app = createApp(vault, { ai: { baseUrl: 'http://localhost:11434/v1', model: 'm' }, fetch: llm.fetch })
    const request = { ...body, types: ['fill_in_blank' as const], multipleAnswers: true }
    await post(app, '/api/ai/questions', request)
    const sent = JSON.parse(llm.calls[0].init.body as string).messages[0].content
    expect(sent).toBe(buildQuestionPrompt(new ContentGraph(await vault.loadContent()), request, 'zh-Hant'))
    // 本機端點，而且不用金鑰
    expect(((await (await app.request('/api/ai/status')).json()) as { track: string }).track).toBe('local')
    expect((llm.calls[0].init.headers as Record<string, string>).Authorization).toBeUndefined()
  })

  it('模型回答無法解析時回 422，附上錯誤與原文', async () => {
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm('[{"type":"mcq","prompt":"x","options":["a","b"],"answer":"c"}]').fetch })
    const res = await post(app, '/api/ai/questions', body)
    expect(res.status).toBe(422)
    expect(res.json.issues[0].path).toBe('第 1 題 · answer')
    expect(res.json.reply).toContain('"mcq"')
  })

  it('端點錯誤（例 429）回 502；找不到概念回 400', async () => {
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm('', 429).fetch })
    const res = await post(app, '/api/ai/questions', body)
    expect(res.status).toBe(502)
    expect(res.json.error).toContain('429')
    expect((await post(app, '/api/ai/questions', { ...body, senseIds: ['sense.nope'] })).status).toBe(400)
  })

  it('批次產生卡片：不送卡庫、解析成卡、不寫入；格式錯回 422', async () => {
    const reply = '{"cards":[{"form":"pasar","definition":"市場","translations":[{"lang":"zh-Hant","form":"市場"}],"synonyms":["pasar"]}]}'
    const llm = fakeLlm(reply)
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: llm.fetch })
    const req = { cardLang: 'id', systemLang: 'zh-Hant', topic: '市場買菜', count: 3 }
    const before = (await vault.loadContent()).lexemes.length
    const res = await post(app, '/api/ai/cards', req)
    expect(res.status).toBe(200)
    expect(res.json.cards).toEqual([expect.objectContaining({ form: 'pasar', synonyms: [] })])
    expect(JSON.parse(llm.calls[0].init.body as string).messages[0].content).not.toContain('sense.')
    expect((await vault.loadContent()).lexemes).toHaveLength(before)
    expect((await post(app, '/api/ai/cards', { ...req, count: 99 })).status).toBe(400)
    const bad = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm('{"cards":[{"form":"x"}]}').fetch })
    const fail = await post(bad, '/api/ai/cards', req)
    expect(fail.status).toBe(422)
    expect(fail.json.issues[0].path).toBe('第 1 張 · definition')
  })

  it('AI 填寫一張卡：送目前的內容、解析成欄位、不寫入；詞義不存在回 404', async () => {
    const reply = '```json\n{"partOfSpeech":"noun","definition":"米","note":"生的米","examples":[{"text":"Beli beras.","translation":"買米。"}]}\n```'
    const llm = fakeLlm(reply)
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: llm.fetch })
    const before = JSON.stringify(await vault.loadContent())
    const res = await post(app, '/api/ai/fill', { senseId: 'sense.id.beras', systemLang: 'zh-Hant', current: { definition: '生米' } })
    expect(res.status).toBe(200)
    expect(res.json.fill).toMatchObject({ partOfSpeech: 'noun', definition: '米', examples: [{ text: 'Beli beras.', translation: '買米。' }] })
    const sent = JSON.parse(llm.calls[0].init.body as string).messages[0].content as string
    expect(sent).toContain('beras')
    expect(sent).toContain('目前的中文（繁體）定義：生米')
    expect(JSON.stringify(await vault.loadContent())).toBe(before)
    expect((await post(app, '/api/ai/fill', { senseId: 'sense.nope', systemLang: 'zh-Hant' })).status).toBe(404)
    // 介面語言是英文時，Prompt 與錯誤訊息都是英文
    const en = await app.request('/api/ai/fill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noema-Lang': 'en' },
      body: JSON.stringify({ senseId: 'sense.id.beras', systemLang: 'en' }),
    })
    expect(en.status).toBe(200)
    expect(JSON.parse(llm.calls[1].init.body as string).messages[0].content).toContain('You teach Bahasa Indonesia.')
    const missing = await app.request('/api/ai/fill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Noema-Lang': 'ko' },
      body: JSON.stringify({ senseId: 'sense.nope', systemLang: 'ko' }),
    })
    expect(((await missing.json()) as { error: string }).error).toBe('뜻을 찾을 수 없습니다: sense.nope')
    const bad = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm('{"note":"x"}').fetch })
    expect((await post(bad, '/api/ai/fill', { senseId: 'sense.id.beras', systemLang: 'zh-Hant' })).json.issues[0].path).toBe('definition')
  })
  it('AI 填寫詞條：只回拼寫與詞源、不寫入；詞不存在回 404，沒設定回 409', async () => {
    const lexeme = (await vault.loadContent()).lexemes.find((l) => l.form === 'beras')!
    const llm = fakeLlm('```json\n{"form":"beras","etymology":"馬來語詞根"}\n```')
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: llm.fetch })
    const before = JSON.stringify(await vault.loadContent())
    const res = await post(app, '/api/ai/fill-word', { lexemeId: lexeme.id, systemLang: 'zh-Hant', notes: '簡短' })
    expect(res.json.fill).toEqual({ form: 'beras', etymology: '馬來語詞根' })
    const sent = JSON.parse(llm.calls[0].init.body as string).messages[0].content as string
    expect(sent).toContain('- 詞：beras')
    expect(sent).toContain('簡短')
    expect(JSON.stringify(await vault.loadContent())).toBe(before)
    expect((await post(app, '/api/ai/fill-word', { lexemeId: 'lex.nope', systemLang: 'zh-Hant' })).status).toBe(404)
    expect((await post(createApp(vault), '/api/ai/fill-word', { lexemeId: lexeme.id, systemLang: 'zh-Hant' })).status).toBe(409)
    const empty = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm('{"form":"","etymology":""}').fetch })
    expect((await post(empty, '/api/ai/fill-word', { lexemeId: lexeme.id, systemLang: 'zh-Hant' })).status).toBe(422)
  })

  it('解析一題與出類似題：沒設定回 409；請求帶整題（可以還沒存），回傳解析好的結果但不寫入', async () => {
    const question = {
      id: 'q.id.ai.tmp1',
      type: 'mcq',
      lang: 'id',
      prompt: 'Saya beli ___ di pasar.',
      options: ['beras', 'air'],
      answer: 'beras',
      senseIds: ['sense.id.beras'],
      source: 'ai',
      tags: [],
    }
    const explainBody = { question, userAnswer: 'air', correct: false, systemLang: 'zh-Hant' }
    expect((await post(createApp(vault), '/api/ai/explain', explainBody)).status).toBe(409)
    expect((await post(createApp(vault), '/api/ai/similar', { ...explainBody, count: 2 })).status).toBe(409)

    const explainLlm = fakeLlm('```markdown\n**beras** 是米。\n```')
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: explainLlm.fetch })
    const explained = await post(app, '/api/ai/explain', explainBody)
    expect(explained.status).toBe(200)
    expect(explained.json.explanation).toBe('**beras** 是米。')
    const sent = JSON.parse(explainLlm.calls[0].init.body as string).messages[0].content as string
    expect(sent).toContain('學習者的作答：air（答錯）')
    expect((await post(app, '/api/ai/explain', { ...explainBody, question: { ...question, answer: 'x' } })).status).toBe(400)

    const before = (await vault.loadContent()).questions.length
    const reply = '{"questions":[{"type":"mcq","prompt":"Ibu masak ___.","options":["beras","air"],"answer":"beras","senseIds":["sense.id.beras"]}]}'
    const similar = await post(createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm(reply).fetch }), '/api/ai/similar', { ...explainBody, count: 2 })
    expect(similar.status).toBe(200)
    expect(similar.json.file.questions[0]).toMatchObject({ lang: 'id', source: 'ai', links: [{ type: 'sense', id: 'sense.id.beras' }] })
    expect((await vault.loadContent()).questions).toHaveLength(before)
    const bad = await post(createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: fakeLlm('[{"type":"mcq","prompt":"x","options":["a","b"],"answer":"c"}]').fetch }), '/api/ai/similar', { ...explainBody, count: 2 })
    expect(bad.status).toBe(422)
    expect(bad.json.issues[0].path).toBe('第 1 題 · answer')
    expect((await post(app, '/api/ai/similar', { ...explainBody, count: 99 })).status).toBe(400)
  })
})
