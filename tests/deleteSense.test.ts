import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { placeholderIds, unregisteredIds } from '../shared/placeholders.ts'
import { Vault } from '../server/vault.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

const TS = '2026-12-10T00:00:00.000Z'
const lex = (id: string, lang: string, form: string) => ({ id, lang, form, createdAt: TS, updatedAt: TS })

describe('刪除一個意思', () => {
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
          { id: 's.besar.2', lexemeId: 'l.id.besar', definitionTranslations: { 'zh-Hant': '重要的' } },
          { id: 's.kecil', lexemeId: 'l.id.kecil', definitionTranslations: { 'zh-Hant': '小的' } },
          { id: 's.da', lexemeId: 'l.zh.da', definition: '大的' },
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
    await post('/api/review', { itemType: 'sense', itemId: 's.besar', grade: 3 })
    await post('/api/review', { itemType: 'sense', itemId: 's.kecil', grade: 3 })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('dryRun 只回傳影響，不寫入', async () => {
    const res = await post('/api/senses/delete', { senseId: 's.besar', dryRun: true })
    const body = (await res.json()) as { impact: Record<string, unknown> }
    expect(body.impact).toMatchObject({ form: 'besar', lexemeDeleted: false, relations: 2, reviewStates: 1, questions: 1 })
    expect((await vault.loadContent()).senses).toHaveLength(4)
  })

  it('詞還有其他意思：這個意思的關係、進度一起刪，詞和其他意思保留，題目拿掉參照', async () => {
    expect((await post('/api/senses/delete', { senseId: 's.besar' })).status).toBe(200)
    const content = await vault.loadContent()
    expect(content.senses.map((s) => s.id).sort()).toEqual(['s.besar.2', 's.da', 's.kecil'])
    expect(content.lexemes).toHaveLength(3)
    expect(content.relations).toEqual([])
    expect(senseIdsOf(content.questions[0])).toEqual(['s.kecil'])
    expect((await vault.loadProgress()).map((s) => s.itemId)).toEqual(['s.kecil'])
  })

  it('刪掉詞的最後一個意思：詞也一起刪，關係留給同拼法的未註冊詞；重新新增就接回來', async () => {
    const res = await post('/api/senses/delete', { senseId: 's.kecil' })
    expect(((await res.json()) as { impact: Record<string, unknown> }).impact).toMatchObject({ lexemeDeleted: true, relations: 0, relationsKept: 1, reviewStates: 1 })
    const after = await vault.loadContent()
    const ph = placeholderIds('id', 'kecil')
    expect(after.lexemes.filter((l) => l.lang === 'id').map((l) => l.id).sort()).toEqual([ph.lexemeId, 'l.id.besar'].sort())
    expect([...unregisteredIds(after)]).toEqual([ph.lexemeId])
    expect(after.relations.filter((r) => r.type === 'antonym').map((r) => [r.from, r.to].sort())).toEqual([['s.besar', ph.senseId].sort()])
    expect((await vault.loadProgress()).map((s) => s.itemId)).toEqual(['s.besar'])

    const again = await post('/api/import', { file: { format: 'noema', version: 2, lexemes: [lex('l.new', 'id', 'Kecil')], senses: [{ id: 's.new', lexemeId: 'l.new', definitionTranslations: { 'zh-Hant': '小' } }] } })
    expect(again.status).toBe(200)
    const back = await vault.loadContent()
    expect(unregisteredIds(back).size).toBe(0)
    expect(back.relations.filter((r) => r.type === 'antonym').map((r) => [r.from, r.to].sort())).toEqual([['s.besar', 's.new']])
  })

  it('找不到的意思回 404', async () => {
    expect((await post('/api/senses/delete', { senseId: 's.none' })).status).toBe(404)
  })

  it('批次刪除：關係、題目只算一次，意思刪光的詞一起刪，找不到的 ID 整批不刪', async () => {
    const dry = (await (await post('/api/senses/delete-many', { senseIds: ['s.besar', 's.besar.2', 's.kecil'], dryRun: true })).json()) as {
      impact: Record<string, unknown>
    }
    expect(dry.impact).toMatchObject({ lexemesDeleted: 2, relations: 0, relationsKept: 2, reviewStates: 2, questions: 1 })
    expect((await vault.loadContent()).senses).toHaveLength(4)

    expect((await post('/api/senses/delete-many', { senseIds: ['s.besar', 's.nope'] })).status).toBe(404)
    expect((await vault.loadContent()).senses).toHaveLength(4)

    expect((await post('/api/senses/delete-many', { senseIds: ['s.besar', 's.besar.2', 's.kecil'] })).status).toBe(200)
    const content = await vault.loadContent()
    // 兩個詞都刪了，彼此的關係也留著（重新新增時接回）
    expect(content.lexemes.map((l) => l.id).sort()).toEqual(['l.zh.da', placeholderIds('id', 'besar').lexemeId, placeholderIds('id', 'kecil').lexemeId].sort())
    expect(content.relations).toHaveLength(2)
    expect(senseIdsOf(content.questions[0])).toEqual([])
    expect(await vault.loadProgress()).toHaveLength(0)
  })
})

