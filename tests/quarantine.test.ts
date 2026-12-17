import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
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

/** rusa（鹿）與 kijang（麂）互為同義；一道題目連到 rusa */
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

const rusaPath = () => path.join(dir, 'lexemes', 'id', 'lex.id.rusa.json')
const kijangPath = () => path.join(dir, 'lexemes', 'id', 'lex.id.kijang.json')

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-quarantine-'))
  vault = new Vault(dir)
  await vault.init()
  app = createApp(vault)
  const res = await post('/api/import', { file })
  expect(res.status, JSON.stringify(res.json)).toBe(200)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('壞檔隔離', () => {
  it('JSON 語法錯誤與 schema 錯誤都只隔離自己，其他照常載入', async () => {
    const broken = (await readFile(rusaPath(), 'utf8')).replace('"rusa"', '"rusa",,')
    await writeFile(rusaPath(), broken)
    const res = await app.request('/api/vault')
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.quarantine).toHaveLength(1)
    expect(body.quarantine[0]).toMatchObject({ path: 'lexemes/id/lex.id.rusa.json', kind: 'lexeme', text: broken })
    expect(body.quarantine[0].issues[0].message).toMatch(/第 \d+ 行：JSON 語法錯誤/)
    expect(body.content.lexemes.map((l: { id: string }) => l.id)).toEqual(['lex.id.kijang'])
  })

  it('指向待修正內容的參照先隱藏，不刪；寫入時補回檔案', async () => {
    await writeFile(rusaPath(), '{ "lexeme": {} }')
    const content = await vault.loadContent()
    expect(content.relations).toEqual([])
    expect(content.questions[0].senseIds).toEqual(['sense.id.kijang'])

    // 其他寫入照常（例：改 kijang 的定義），隱藏的關係與題目參照要留在檔案裡
    const res = await post('/api/import', {
      file: { ...file, lexemes: [file.lexemes[1]], senses: [{ ...file.senses[1], definition: 'kijang' }], relations: [], questions: [] },
      defaultResolution: 'incoming',
    })
    expect(res.status, JSON.stringify(res.json)).toBe(200)
    const kijang = JSON.parse(await readFile(kijangPath(), 'utf8'))
    expect(kijang.senses[0].definition).toBe('kijang')
    expect(kijang.relations).toEqual([{ from: 'sense.id.kijang', to: 'sense.id.rusa', type: 'synonym' }])
    const q = JSON.parse(await readFile(path.join(dir, 'questions', 'q.rusa.json'), 'utf8'))
    expect(q.question.senseIds.sort()).toEqual(['sense.id.kijang', 'sense.id.rusa'])
  })

  it('寫入時不刪除、不覆蓋待修正的檔', async () => {
    await writeFile(rusaPath(), 'half edited')
    await vault.loadContent()
    // 刪掉 kijang：會重寫整個 lexemes/id/，rusa 的壞檔要留著
    expect((await post('/api/senses/delete', { senseId: 'sense.id.kijang' })).status).toBe(200)
    expect(await readFile(rusaPath(), 'utf8')).toBe('half edited')
    // 匯入同一個詞（會覆蓋那個檔）被擋下
    const res = await post('/api/import', { file: { ...file, lexemes: [file.lexemes[0]], senses: [file.senses[0]], relations: [], questions: [] } })
    expect(res.status).toBe(500)
    expect(res.json.issues[0].path).toBe('lexemes/id/lex.id.rusa.json')
    expect(await readFile(rusaPath(), 'utf8')).toBe('half edited')
  })

  it('修好後寫入，參照恢復；還有問題就不寫', async () => {
    const good = await readFile(rusaPath(), 'utf8')
    await writeFile(rusaPath(), good.replace('"hewan"', '1'))
    await vault.loadContent()

    const bad = await post('/api/quarantine/fix', { path: 'lexemes/id/lex.id.rusa.json', text: good.replace('"rusa"', '') })
    expect(bad.status).toBe(400)
    expect((await vault.loadQuarantine())).toHaveLength(1)

    const fixed = await post('/api/quarantine/fix', { path: 'lexemes/id/lex.id.rusa.json', text: good })
    expect(fixed.status, JSON.stringify(fixed.json)).toBe(200)
    expect(await vault.loadQuarantine()).toEqual([])
    const content = await vault.loadContent()
    expect(content.relations).toHaveLength(1)
    expect(content.questions[0].senseIds.sort()).toEqual(['sense.id.kijang', 'sense.id.rusa'])
  })

  it('放棄：刪掉那個檔；待修正區清空後，接不上的參照在下次寫入時清掉', async () => {
    await writeFile(rusaPath(), '{')
    await vault.loadContent()
    expect((await post('/api/quarantine/discard', { path: 'lexemes/id/lex.id.rusa.json' })).status).toBe(200)
    await expect(stat(rusaPath())).rejects.toThrow()
    expect(await vault.loadQuarantine()).toEqual([])
    // 任何一次寫入（例：改 kijang）後，關係與題目裡指向 rusa 的參照就不再保留
    await post('/api/import', { file: { ...file, lexemes: [file.lexemes[1]], senses: [{ ...file.senses[1], definition: 'x' }], relations: [], questions: [] }, defaultResolution: 'incoming' })
    const kijang = JSON.parse(await readFile(kijangPath(), 'utf8'))
    expect(kijang.relations).toBeUndefined()
    const q = JSON.parse(await readFile(path.join(dir, 'questions', 'q.rusa.json'), 'utf8'))
    expect(q.question.senseIds).toEqual(['sense.id.kijang'])
  })

  it('不在待修正區的檔不能用修正或放棄的 API', async () => {
    const text = await readFile(rusaPath(), 'utf8')
    expect((await post('/api/quarantine/fix', { path: 'lexemes/id/lex.id.rusa.json', text })).status).toBe(404)
    expect((await post('/api/quarantine/discard', { path: 'lexemes/id/lex.id.rusa.json' })).status).toBe(404)
    expect(await readFile(rusaPath(), 'utf8')).toBe(text)
  })

  it('vault.json 壞掉仍然拒絕啟動', async () => {
    await writeFile(path.join(dir, 'vault.json'), '{"format":"nope"}')
    await expect(new Vault(dir).init()).rejects.toThrow('不是支援的 Noema Vault 版本')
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

describe('agent 檢查回報（review/）', () => {
  const reviewPath = () => path.join(dir, 'review', 'lex.id.rusa.json')
  const report = {
    lexemeId: 'lex.id.rusa',
    checkedAt: now,
    by: 'test',
    findings: [
      { senseId: 'sense.id.rusa', field: 'definition', current: 'hewan', suggestion: 'hewan pemamah biak bertanduk', reason: '太籠統' },
      { senseId: 'sense.id.rusa', field: 'relation', relation: { action: 'retype', to: 'sense.id.kijang', type: 'synonym', newType: 'contrast' }, reason: '鹿和麂不同' },
      { field: 'other', reason: '要不要補發音？' },
    ],
  }
  async function writeReport(value: unknown) {
    await import('node:fs/promises').then((fs) => fs.mkdir(path.join(dir, 'review'), { recursive: true }))
    await writeFile(reviewPath(), JSON.stringify(value))
  }

  it('讀得到回報，不進內容；壞掉的回報進「待修正」', async () => {
    await writeReport(report)
    const body = (await (await app.request('/api/vault')).json()) as any
    expect(body.reviews).toHaveLength(1)
    expect(body.reviews[0].findings[0].confidence).toBe('medium')
    const exported = (await (await app.request('/api/export')).json()) as any
    expect(JSON.stringify(exported)).not.toContain('太籠統')

    await writeReport({ ...report, findings: [{ field: 'definition', reason: 'x' }] })
    const q = await vault.loadQuarantine()
    expect(q[0]).toMatchObject({ path: 'review/lex.id.rusa.json', kind: 'review' })
    expect(q[0].issues.map((i) => i.message)).toContain('definition 要指定 senseId')
  })

  it('套用改內容並拿掉那一筆；忽略只拿掉；全部處理完刪檔', async () => {
    await writeReport(report)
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
    await expect(stat(reviewPath())).rejects.toThrow()
  })

  it('對象已經改過時不套用、不動回報', async () => {
    await writeReport({ ...report, findings: [{ senseId: 'sense.id.rusa', field: 'example', index: 3, suggestion: 'x', reason: 'r' }] })
    const res = await post('/api/reviews/resolve', { lexemeId: 'lex.id.rusa', index: 0, apply: true })
    expect(res.status).toBe(409)
    expect(res.json.error).toContain('例句不存在')
    expect((await vault.loadReviews())[0].findings).toHaveLength(1)
  })
})
