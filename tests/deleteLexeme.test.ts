import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

const TS = '2026-12-10T00:00:00.000Z'
const lex = (id: string, lang: string, form: string) => ({ id, lang, form, createdAt: TS, updatedAt: TS })

describe('刪除詞', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  const post = (url: string, body: unknown) =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-del-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
    const res = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [lex('l.id.besar', 'id', 'besar'), lex('l.id.kecil', 'id', 'kecil'), lex('l.zh.da', 'zh-Hant', '大')],
        senses: [
          { id: 's.besar', lexemeId: 'l.id.besar', definitionTranslations: { 'zh-Hant': '大的' } },
          { id: 's.kecil', lexemeId: 'l.id.kecil', definitionTranslations: { 'zh-Hant': '小的' } },
          { id: 's.da', lexemeId: 'l.zh.da' },
        ],
        // 一條存在 besar 的詞檔，一條存在 da 的詞檔（from 是排序後較小的那端）
        relations: [
          { from: 's.besar', type: 'antonym', to: 's.kecil' },
          { from: 's.besar', type: 'synonym', to: 's.da' },
        ],
        questions: [
          { id: 'q1', type: 'fill_in_blank', lang: 'id', prompt: 'Rumah itu {{besar}}.', senseIds: ['s.besar', 's.kecil'], source: 'manual' },
        ],
      },
    })
    expect(res.status).toBe(200)
    await post('/api/review', { itemType: 'sense', itemId: 's.besar', rating: 4 })
    await post('/api/review', { itemType: 'sense', itemId: 's.kecil', rating: 4 })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('dryRun 只回傳影響，不寫入', async () => {
    const res = await post('/api/lexemes/delete', { lexemeId: 'l.id.besar', dryRun: true })
    const body = (await res.json()) as { impact: Record<string, unknown> }
    expect(body.impact).toMatchObject({ form: 'besar', senseIds: ['s.besar'], relations: 2, reviewStates: 1, questions: 1 })
    expect((await vault.loadContent()).lexemes).toHaveLength(3)
  })

  it('刪掉詞檔、兩端的關係、進度，題目保留但拿掉參照', async () => {
    expect((await post('/api/lexemes/delete', { lexemeId: 'l.id.besar' })).status).toBe(200)
    expect(await readdir(path.join(dir, 'lexemes', 'id'))).toEqual(['l.id.kecil.json'])
    const content = await vault.loadContent()
    expect(content.relations).toEqual([])
    expect(content.questions[0].senseIds).toEqual(['s.kecil'])
    expect((await vault.loadProgress()).map((s) => s.itemId)).toEqual(['s.kecil'])
  })

  it('找不到的詞回 404', async () => {
    expect((await post('/api/lexemes/delete', { lexemeId: 'l.none' })).status).toBe(404)
  })
})
