import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aiConfigFromEnv, type FetchLike } from '../server/ai.ts'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

let dir: string
let vault: Vault

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-ai-'))
  vault = new Vault(dir)
  await vault.init()
  const sample = JSON.parse(await readFile(path.resolve('content/sample-food.json'), 'utf8'))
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

const body = { conceptIds: ['concept.rice'], types: ['fill_in_blank'], count: 2, learnLang: 'id', systemLang: 'zh-Hant' }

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
    const reply = '```json\n{"format":"noema","version":1,"questions":[{"type":"fill_in_blank","prompt":"Saya beli {{beras}}.","conceptIds":["concept.rice"]},{"type":"mcq","prompt":"?","options":["beras","air"],"answer":"beras"}]}\n```'
    const llm = fakeLlm(reply)
    const app = createApp(vault, { ai: { baseUrl: 'http://llm/v1', model: 'test-model', apiKey: 'k' }, fetch: llm.fetch })
    expect(await (await app.request('/api/ai/status')).json()).toEqual({ available: true, model: 'test-model' })

    const before = (await vault.loadContent()).questions.length
    const res = await post(app, '/api/ai/questions', { ...body, tags: ['ai-batch'] })
    expect(res.status).toBe(200)
    expect(res.json.file.questions).toHaveLength(2)
    expect(res.json.file.questions[0]).toMatchObject({ lang: 'id', source: 'ai', tags: ['ai-batch'] })
    expect(llm.calls[0].url).toBe('http://llm/v1/chat/completions')
    expect((llm.calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer k')
    const sent = JSON.parse(llm.calls[0].init.body as string)
    expect(sent.model).toBe('test-model')
    expect(sent.messages[0].content).toContain('conceptId: concept.rice')
    expect((await vault.loadContent()).questions).toHaveLength(before)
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
    expect((await post(app, '/api/ai/questions', { ...body, conceptIds: ['concept.nope'] })).status).toBe(400)
  })
})
