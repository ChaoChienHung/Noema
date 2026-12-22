import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { buildHelpPrompt, USER_GUIDE_REL_PATH } from '../shared/helpBridge.ts'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function makeApp(withAi = false) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'noema-help-'))
  dirs.push(dir)
  return createApp(new Vault(dir), {
    ai: withAi ? { baseUrl: 'http://mock.local/v1', model: 'mock-model', apiKey: 'k' } : undefined,
    fetch: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '鎖定代表缺系統語言定義。' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  })
}

describe('使用手冊與 Help AI', () => {
  it('buildHelpPrompt 組裝完整手冊與問題（中／英文）', () => {
    const zh = buildHelpPrompt('# 標題\n內容', '鎖定是什麼？', 'zh-Hant')
    expect(zh).toContain('=== Noema 使用手冊（SSOT） ===')
    expect(zh).toContain('# 標題\n內容')
    expect(zh).toContain('鎖定是什麼？')

    const en = buildHelpPrompt('# Title\nBody', 'What is locked?', 'en')
    expect(en).toContain('=== Noema User Guide (SSOT) ===')
    expect(en).toContain('What is locked?')
  })

  it('GET /api/help/doc 回傳 docs/guide/user-guide.md 內容', async () => {
    const app = await makeApp(false)
    const res = await app.request('/api/help/doc')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { title: string; path: string; content: string }
    expect(body.path).toBe(USER_GUIDE_REL_PATH)
    expect(body.title).toContain('Noema')
    expect(body.content).toContain('FSRS-5')
  })

  it('未設定 LLM 時依系統語言回傳錯誤', async () => {
    const app = await makeApp(false)
    for (const [lang, expected] of [['id', 'API LLM belum dikonfigurasi'], ['ko', 'LLM API가 설정되지 않았습니다']] as const) {
      const res = await app.request('/api/help/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Noema-Lang': lang }, body: JSON.stringify({ question: 'Help' }) })
      expect(res.status).toBe(409)
      expect((await res.json() as { error: string }).error).toContain(expected)
    }
  })

  it('依系統語言提供對應手冊', async () => {
    const app = await makeApp(false)
    for (const [lang, expected] of [['id', 'Panduan Pengguna'], ['ko', '사용 설명서']] as const) {
      const res = await app.request('/api/help/doc', { headers: { 'X-Noema-Lang': lang } })
      const body = await res.json() as { path: string; title: string; content: string }
      expect(body.path).toBe(`docs/guide/user-guide.${lang}.md`)
      expect(body.title).toContain(expected)
      expect(body.content).toContain('FSRS-5')
    }
  })

  it('POST /api/help/ask 未設定 LLM 回 409，有設定時回傳 AI 回答', async () => {
    const noAi = await makeApp(false)
    const r409 = await noAi.request('/api/help/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '鎖定是什麼？' }),
    })
    expect(r409.status).toBe(409)

    const withAi = await makeApp(true)
    const r200 = await withAi.request('/api/help/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '鎖定是什麼？' }),
    })
    expect(r200.status).toBe(200)
    const body = (await r200.json()) as { answer: string; model: string }
    expect(body.answer).toBe('鎖定代表缺系統語言定義。')
    expect(body.model).toBe('mock-model')
  })
})
