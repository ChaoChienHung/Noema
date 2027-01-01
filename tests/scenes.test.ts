import { describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import type { Vault } from '../server/vault.ts'
import { buildScenePrompt, builtInScenes, dealWords, parseSceneReply, sceneSchema } from '../shared/scenes.ts'

const scene = { situation: '在車站', a: { role: '旅客', goal: '買到票' }, b: { role: '站員', goal: '說明沒有票了' } }

describe('和人練的情境', () => {
  it('四種介面語言的內建情境數量相同，格式都對', () => {
    const counts = (['zh-Hant', 'en', 'id', 'ko'] as const).map((lang) => {
      const scenes = builtInScenes(lang)
      for (const s of scenes) expect(sceneSchema.safeParse(s).success).toBe(true)
      return scenes.length
    })
    expect(new Set(counts)).toEqual(new Set([12]))
  })

  it('Prompt 帶主題、想練的詞與說明用的語言；範例本身解析得過', () => {
    const req = { learnLang: 'id', systemLang: 'zh-Hant', topic: '買菜', words: ['pasar', 'murah'] }
    for (const lang of ['zh-Hant', 'en'] as const) {
      const prompt = buildScenePrompt(req, lang)
      for (const part of ['買菜', '- pasar', '- murah', 'Bahasa Indonesia', '中文（繁體）']) expect(prompt).toContain(part)
      expect(parseSceneReply(prompt.slice(prompt.indexOf('```json'))).ok).toBe(true)
    }
  })

  it('留下寫對的情境；全部不對時說明哪裡錯', () => {
    expect(parseSceneReply('```json\n' + JSON.stringify({ scenes: [scene, { situation: '只有場景' }] }) + '\n```')).toEqual({ ok: true, scenes: [scene] })
    const bad = parseSceneReply(JSON.stringify({ scenes: [{ situation: '只有場景' }] }))
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.issues[0].path).toMatch(/^scenes\.0/)
    expect(parseSceneReply('不是 JSON').ok).toBe(false)
  })

  it('想練的詞輪流分給兩個人', () => {
    expect(dealWords([1, 2, 3, 4, 5])).toEqual({ a: [1, 3, 5], b: [2, 4] })
  })
})

describe('POST /api/ai/scenes', () => {
  // 這條路由不碰 Vault
  const vault = {} as Vault
  const post = (reply?: string) =>
    createApp(vault, reply === undefined ? {} : { ai: { baseUrl: 'http://llm/v1', model: 'm' }, fetch: async () => Response.json({ choices: [{ message: { content: reply } }] }) }).request('/api/ai/scenes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ learnLang: 'en', systemLang: 'zh-Hant', words: [] }),
    })

  it('回傳情境；沒設定 AI 是 409，回答格式不對是 422', async () => {
    const ok = await post(JSON.stringify({ scenes: [scene] }))
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { scenes: unknown }).scenes).toEqual([scene])
    expect((await post()).status).toBe(409)
    expect((await post('沒有 JSON')).status).toBe(422)
  })
})
