import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { validateVaultFile } from '../shared/vaultFiles.ts'

let dir: string
let vault: Vault
let app: ReturnType<typeof createApp>

async function post(url: string, body: unknown) {
  const res = await app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, json: (await res.json()) as any }
}

const now = '2026-12-16T00:00:00.000Z'
const lexeme = (id: string, form: string) => ({ id, lang: 'id', form, tags: [], createdAt: now, updatedAt: now })
const sense = (id: string, lexemeId: string, definition: string) => ({ id, lexemeId, definition, createdAt: now, updatedAt: now })

const file = {
  format: 'noema',
  version: 2,
  lexemes: [lexeme('lex.id.rusa', 'rusa'), lexeme('lex.id.kijang', 'kijang')],
  senses: [sense('sense.id.rusa', 'lex.id.rusa', 'hewan'), sense('sense.id.kijang', 'lex.id.kijang', 'hewan kecil')],
  relations: [{ from: 'sense.id.kijang', to: 'sense.id.rusa', type: 'synonym' }],
  symbols: [],
  stories: [],
  passages: [],
  questions: [
    {
      id: 'q.rusa',
      type: 'mcq',
      lang: 'id',
      prompt: 'rusa?',
      options: ['a', 'b'],
      answer: 'a',
      senseIds: ['sense.id.rusa', 'sense.id.kijang'],
      tags: [],
      createdAt: now,
      updatedAt: now,
    },
  ],
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-quarantine-'))
  vault = new Vault(dir)
  await vault.init()
  app = createApp(vault)
  const res = await post('/api/import', { file })
  expect(res.status, JSON.stringify(res.json)).toBe(200)
})

afterEach(async () => {
  vault.close()
  await rm(dir, { recursive: true, force: true })
})

describe('SQLite Vault 待修正區與舊檔驗證', () => {
  it('SQLite 模式下待修正區為空，修正／放棄不存在路徑回 404', async () => {
    expect(await vault.loadQuarantine()).toEqual([])
    expect((await post('/api/quarantine/fix', { path: 'lexemes/id/lex.id.rusa.json', text: '{}' })).status).toBe(404)
    expect((await post('/api/quarantine/discard', { path: 'lexemes/id/lex.id.rusa.json' })).status).toBe(404)
  })

  it('壞掉的舊版 vault.json 在尚未遷移時仍拒絕啟動', async () => {
    const brokenDir = await mkdtemp(path.join(tmpdir(), 'noema-broken-header-'))
    try {
      await writeFile(path.join(brokenDir, 'vault.json'), '{"format":"nope"}')
      await expect(new Vault(brokenDir).init()).rejects.toThrow('不是支援的 Noema Vault 版本')
    } finally {
      await rm(brokenDir, { recursive: true, force: true })
    }
  })
})

describe('validateVaultFile', () => {
  it('檢查 Git 衝突標記、檔名與 ID、未知的位置', () => {
    expect(validateVaultFile('lexemes/id/x.json', '<<<<<<< HEAD\n{}').ok).toBe(false)
    const r = validateVaultFile('lexemes/id/other.json', JSON.stringify({ lexeme: lexeme('lex.id.rusa', 'rusa'), senses: [] }))
    expect(r.ok ? [] : r.issues.map((i) => i.message)).toEqual(['檔名與 lexeme.id（lex.id.rusa）不一致'])
    expect(validateVaultFile('notes/a.json', '{}').ok).toBe(false)
    expect(validateVaultFile('lexemes/xx/a.json', '{}').ok).toBe(false)
  })
})

describe('agent 檢查回報（SQLite review_reports）', () => {
  const report = {
    lexemeId: 'lex.id.rusa',
    checkedAt: now,
    by: 'test',
    findings: [
      { senseId: 'sense.id.rusa', field: 'definition' as const, current: 'hewan', suggestion: 'hewan pemamah biak bertanduk', reason: '太籠統', confidence: 'medium' as const },
      { senseId: 'sense.id.rusa', field: 'relation' as const, relation: { action: 'retype' as const, to: 'sense.id.kijang', type: 'synonym' as const, newType: 'contrast' as const }, reason: '鹿和麂不同', confidence: 'medium' as const },
      { field: 'other' as const, reason: '要不要補發音？', confidence: 'medium' as const },
    ],
  }

  it('讀得到回報，不進內容匯出', async () => {
    await vault.saveReviewReport('lex.id.rusa', report)
    const body = (await (await app.request('/api/vault')).json()) as any
    expect(body.reviews).toHaveLength(1)
    expect(body.reviews[0].findings[0].confidence).toBe('medium')
    const exported = (await (await app.request('/api/export')).json()) as any
    expect(JSON.stringify(exported)).not.toContain('太籠統')
  })

  it('套用改內容並拿掉那一筆；忽略只拿掉；全部處理完移除回報', async () => {
    await vault.saveReviewReport('lex.id.rusa', report)
    const r1 = await post('/api/reviews/resolve', { lexemeId: 'lex.id.rusa', index: 0, apply: true })
    expect(r1.status, JSON.stringify(r1.json)).toBe(200)
    let content = await vault.loadContent()
    expect(content.senses.find((s) => s.id === 'sense.id.rusa')!.definition).toBe('hewan pemamah biak bertanduk')
    expect((await vault.loadReviews())[0].findings).toHaveLength(2)

    expect((await post('/api/reviews/resolve', { lexemeId: 'lex.id.rusa', index: 0, apply: true })).status).toBe(200)
    content = await vault.loadContent()
    expect(content.relations).toEqual([{ from: 'sense.id.kijang', to: 'sense.id.rusa', type: 'contrast' }])

    // other 不能直接套用，只能忽略
    expect((await post('/api/reviews/resolve', { lexemeId: 'lex.id.rusa', index: 0, apply: true })).status).toBe(409)
    expect((await post('/api/reviews/resolve', { lexemeId: 'lex.id.rusa', index: 0, apply: false })).status).toBe(200)
    expect(await vault.loadReviews()).toEqual([])
  })

  it('對象已經改過時不套用、不動回報', async () => {
    await vault.saveReviewReport('lex.id.rusa', {
      ...report,
      findings: [{ senseId: 'sense.id.rusa', field: 'example', index: 3, suggestion: 'x', reason: 'r', confidence: 'medium' }],
    })
    const res = await post('/api/reviews/resolve', { lexemeId: 'lex.id.rusa', index: 0, apply: true })
    expect(res.status).toBe(409)
    expect(res.json.error).toContain('例句不存在')
    expect((await vault.loadReviews())[0].findings).toHaveLength(1)
  })
})
