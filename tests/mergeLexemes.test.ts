import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

const TS = '2026-12-10T00:00:00.000Z'
const lex = (id: string, lang: string, form: string, extra: Record<string, unknown> = {}) => ({ id, lang, form, createdAt: TS, updatedAt: TS, ...extra })

describe('合併兩個詞', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  const post = (url: string, body: unknown) =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-merge-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
    const res = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [
          lex('l.id.bisa', 'id', 'bisa', { tags: ['a'] }),
          lex('l.id.bisa2', 'id', 'bisa', { tags: ['b', 'a'] }),
          lex('l.id.dapat', 'id', 'dapat'),
          lex('l.zh.neng', 'zh-Hant', '能'),
        ],
        senses: [
          { id: 's.bisa.can', lexemeId: 'l.id.bisa', definitionTranslations: { 'zh-Hant': '能夠' } },
          { id: 's.bisa.venom', lexemeId: 'l.id.bisa2', pronunciation: 'bi-sa', definitionTranslations: { 'zh-Hant': '毒液' } },
          { id: 's.dapat', lexemeId: 'l.id.dapat', definitionTranslations: { 'zh-Hant': '得到' } },
          { id: 's.neng', lexemeId: 'l.zh.neng', definition: '有能力' },
        ],
        relations: [
          { from: 's.bisa.venom', type: 'contrast', to: 's.dapat' },
          { from: 's.bisa.venom', type: 'synonym', to: 's.neng' },
        ],
        questions: [
          { id: 'q1', type: 'fill_in_blank', lang: 'id', prompt: 'Ular itu {{bisa}}.', senseIds: ['s.bisa.venom'], source: 'manual' },
        ],
      },
    })
    expect(res.status).toBe(200)
    await post('/api/review', { itemType: 'sense', itemId: 's.bisa.venom', grade: 3 })
    await vault.saveReviewReport('l.id.bisa2', {
      lexemeId: 'l.id.bisa2',
      checkedAt: TS,
      findings: [{ senseId: 's.bisa.venom', field: 'other', reason: '和 bisa 重複', confidence: 'medium' }],
    })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('dryRun 只回傳影響，不寫入', async () => {
    const res = await post('/api/lexemes/merge', { sourceId: 'l.id.bisa2', targetId: 'l.id.bisa', dryRun: true })
    const body = (await res.json()) as { impact: Record<string, unknown> }
    expect(body.impact).toMatchObject({ senseIds: ['s.bisa.venom'], targetSenses: 1, relations: 2, questions: 1, reviewStates: 1, findings: 1 })
    expect((await vault.loadContent()).lexemes).toHaveLength(4)
  })

  it('意思搬過去（ID 不變），關係、題目、進度都跟著；來源詞與回報刪掉', async () => {
    expect((await post('/api/lexemes/merge', { sourceId: 'l.id.bisa2', targetId: 'l.id.bisa' })).status).toBe(200)
    const content = await vault.loadContent()
    expect(content.lexemes.filter((l) => l.lang === 'id').map((l) => l.id).sort()).toEqual(['l.id.bisa', 'l.id.dapat'])
    const target = content.lexemes.find((l) => l.id === 'l.id.bisa')!
    // 標籤標在詞義上：舊檔寫在詞上的標籤讀進來時下放到各自的意思，合併後跟著意思走
    expect(target.tags).toEqual([])
    expect(content.senses.find((s) => s.id === 's.bisa.can')?.tags).toEqual(['a'])
    expect(content.senses.find((s) => s.id === 's.bisa.venom')?.tags).toEqual(['b', 'a'])
    expect(content.senses.find((s) => s.id === 's.bisa.venom')?.pronunciation).toBe('bi-sa')
    expect(content.senses.filter((s) => s.lexemeId === 'l.id.bisa').map((s) => s.id)).toEqual(['s.bisa.can', 's.bisa.venom'])
    expect(content.relations).toHaveLength(2)
    expect(senseIdsOf(content.questions[0])).toEqual(['s.bisa.venom'])
    expect((await vault.loadProgress()).map((s) => s.itemId)).toEqual(['s.bisa.venom'])
    const reviews = await vault.loadReviews()
    expect(reviews.map((r) => [r.lexemeId, r.findings.length])).toEqual([['l.id.bisa', 1]])
  })

  it('不同語言、自己、找不到的詞都擋下', async () => {
    expect((await post('/api/lexemes/merge', { sourceId: 'l.zh.neng', targetId: 'l.id.bisa' })).status).toBe(400)
    expect((await post('/api/lexemes/merge', { sourceId: 'l.id.bisa', targetId: 'l.id.bisa' })).status).toBe(400)
    expect((await post('/api/lexemes/merge', { sourceId: 'l.none', targetId: 'l.id.bisa' })).status).toBe(404)
    expect((await vault.loadContent()).lexemes).toHaveLength(4)
  })
})
