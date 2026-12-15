import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

const samplePath = path.resolve('content/sample-food.json')
const koCoursePath = path.resolve('content/languages/ko/course.json')
const storyPath = path.resolve('content/stories/semester.json')

/** 韓文課程連同故事（課程的 episodeId 指向故事的集） */
async function koCourse() {
  const course = JSON.parse(await readFile(koCoursePath, 'utf8'))
  const story = JSON.parse(await readFile(storyPath, 'utf8'))
  return { ...course, stories: story.stories }
}
let dir: string
let vault: Vault
let app: ReturnType<typeof createApp>

async function sampleFile() {
  return JSON.parse(await readFile(samplePath, 'utf8'))
}

async function post(url: string, body: unknown) {
  const res = await app.request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, json: (await res.json()) as any }
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-vault-'))
  vault = new Vault(dir)
  await vault.init()
  app = createApp(vault)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('Vault 匯入/匯出', () => {
  it('round-trip：匯入 → 匯出 → 匯入到新的 Vault，內容相同', async () => {
    const res = await post('/api/import', { file: await sampleFile() })
    expect(res.status).toBe(200)
    expect(res.json.report.added.senses).toBe(31)

    const exported = await (await app.request('/api/export')).json()
    const dir2 = await mkdtemp(path.join(tmpdir(), 'noema-vault-'))
    try {
      const vault2 = new Vault(dir2)
      await vault2.init()
      const app2 = createApp(vault2)
      const res2 = await app2.request('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: exported }),
      })
      expect(res2.status).toBe(200)
      expect(await vault2.loadContent()).toEqual(await vault.loadContent())
    } finally {
      await rm(dir2, { recursive: true, force: true })
    }
  })

  it('一個詞一個檔：詞義跟著詞，關係存在排序後 from 那一端的詞檔，依語言分資料夾', async () => {
    await post('/api/import', { file: await sampleFile() })
    expect(await readdir(dir)).not.toContain('concepts')
    expect((await readdir(path.join(dir, 'lexemes'))).sort()).toEqual(['en', 'id', 'ko', 'zh-Hant'])
    const rice = JSON.parse(await readFile(path.join(dir, 'lexemes', 'en', 'lex.en.rice.json'), 'utf8'))
    expect(rice.senses).toHaveLength(3)
    // 每條關係只存一次，而且存在 from 所屬的詞檔
    const content = await vault.loadContent()
    expect(content.relations).toHaveLength(55)
    for (const r of rice.relations) expect(rice.senses.map((s: { id: string }) => s.id)).toContain(r.from)
    // 沒有關係的詞檔不寫 relations
    const rawDaomi = await readFile(path.join(dir, 'lexemes', 'zh-Hant', 'lex.zh.daomi.json'), 'utf8')
    expect(rawDaomi).not.toContain('relations')
  })

  it('刪除或換語言的詞，舊檔案會被移除', async () => {
    await post('/api/import', { file: await sampleFile() })
    const content = await vault.loadContent()
    content.lexemes = content.lexemes.map((l) => (l.id === 'lex.en.meal' ? { ...l, lang: 'id' } : l))
    await vault.saveContent(content)
    expect(await readdir(path.join(dir, 'lexemes', 'en'))).not.toContain('lex.en.meal.json')
    expect(await readdir(path.join(dir, 'lexemes', 'id'))).toContain('lex.en.meal.json')
  })

  it('重複匯入相同內容不會改動檔案', async () => {
    const file = await sampleFile()
    await post('/api/import', { file })
    const target = path.join(dir, 'lexemes', 'en', 'lex.en.rice.json')
    const before = (await stat(target)).mtimeMs
    await new Promise((r) => setTimeout(r, 20))
    const res = await post('/api/import', { file })
    expect(res.json.report.unchanged.senses).toBe(31)
    expect(res.json.report.unchanged.relations).toBe(55)
    expect((await stat(target)).mtimeMs).toBe(before)
  })

  it('驗證失敗或參照錯誤時不寫入任何檔案', async () => {
    const bad = await post('/api/import', { file: { format: 'noema', version: 2, lexemes: [{ id: 'x', lang: 'en', form: '' }] } })
    expect(bad.status).toBe(400)
    expect(bad.json.issues[0].path).toBe('lexemes[0].form')

    const orphan = await post('/api/import', {
      file: { format: 'noema', version: 2, senses: [{ id: 's1', lexemeId: 'nope' }] },
    })
    expect(orphan.status).toBe(400)
    expect(await readdir(dir)).toEqual(['vault.json'])
  })

  it('dryRun 只回報告不寫入', async () => {
    const res = await post('/api/import', { file: await sampleFile(), dryRun: true })
    expect(res.json.report.added.lexemes).toBe(26)
    expect((await vault.loadContent()).lexemes).toEqual([])
  })

  it('匯出內容不含進度；進度另外匯出', async () => {
    await post('/api/import', { file: await sampleFile() })
    await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.cooked', rating: 4 })
    const exported = await (await app.request('/api/export')).json()
    expect(JSON.stringify(exported)).not.toContain('easeFactor')
    const progress = (await (await app.request('/api/export/progress')).json()) as any
    expect(progress.reviewStates).toHaveLength(1)
  })

  it('Vault 裡手改壞的檔案會回報檔名與欄位', async () => {
    await post('/api/import', { file: await sampleFile() })
    const target = path.join(dir, 'lexemes', 'id', 'lex.id.air.json')
    const json = JSON.parse(await readFile(target, 'utf8'))
    json.senses[0].register = 'casual'
    await writeFile(target, JSON.stringify(json))
    const res = await app.request('/api/vault')
    expect(res.status).toBe(500)
    const body = (await res.json()) as any
    expect(body.issues[0].path).toBe('lexemes/id/lex.id.air.json:senses[0].register')
  })
})

describe("學習路線", () => {
  it('字母存在 languages/<lang>/symbols.json，依學習順序排序，可 round-trip', async () => {
    const file = await koCourse()
    expect((await post('/api/import', { file: { ...file, symbols: [...file.symbols].reverse() } })).status).toBe(200)
    const saved = JSON.parse(await readFile(path.join(dir, 'languages', 'ko', 'symbols.json'), 'utf8'))
    expect(saved.symbols.map((s: { symbol: string }) => s.symbol).slice(0, 3)).toEqual(['ㅏ', 'ㅑ', 'ㅓ'])
    expect((await vault.loadContent()).symbols).toHaveLength(file.symbols.length)
    expect((await post('/api/import', { file })).json.report.unchanged.symbols).toBe(file.symbols.length)
  })

  it('故事存在 stories/<storyId>.json，可 round-trip', async () => {
    const file = await koCourse()
    expect((await post('/api/import', { file })).status).toBe(200)
    const saved = JSON.parse(await readFile(path.join(dir, 'stories', 'semester.json'), 'utf8'))
    expect(saved.story.id).toBe('semester')
    expect((await post('/api/import', { file })).json.report.unchanged.stories).toBe(1)
  })

  it('匯入找不到的集時不寫入', async () => {
    const file = await koCourse()
    file.symbols[0].episodeId = 'ko.nope'
    const res = await post('/api/import', { file })
    expect(res.status).toBe(400)
    expect(res.json.issues.map((i: { path: string }) => i.path)).toEqual(['symbols[0].episodeId'])
    expect((await vault.loadContent()).stories).toEqual([])
  })

  it('字母的 lang 與資料夾不一致時回報', async () => {
    await post('/api/import', { file: await koCourse() })
    const target = path.join(dir, 'languages', 'ko', 'symbols.json')
    const saved = JSON.parse(await readFile(target, 'utf8'))
    saved.symbols[0].lang = 'id'
    await writeFile(target, JSON.stringify(saved))
    await expect(vault.loadContent()).rejects.toMatchObject({
      issues: [{ path: 'languages/ko/symbols.json:symbols[0].lang' }],
    })
  })
})

describe('複習', () => {
  it('更新進度檔', async () => {
    await post('/api/import', { file: await sampleFile() })
    const res = await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.cooked', rating: 4 })
    expect(res.json.repetitions).toBe(1)
    expect(await vault.loadProgress()).toHaveLength(1)
  })

  it('同一個詞的不同詞義各是一張卡，進度分開記', async () => {
    await post('/api/import', { file: await sampleFile() })
    await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.cooked', rating: 4 })
    await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.meal', rating: 1 })
    const states = await vault.loadProgress()
    expect(states.map((s) => [s.itemId, s.repetitions])).toEqual([
      ['sense.id.nasi.cooked', 1],
      ['sense.id.nasi.meal', 0],
    ])
  })

  it('複習字母', async () => {
    await post('/api/import', { file: await koCourse() })
    expect((await post('/api/review', { itemType: 'symbol', itemId: 'sym.ko.g', rating: 4 })).status).toBe(200)
    expect((await vault.loadProgress()).map((s) => [s.itemType, s.itemId])).toEqual([['symbol', 'sym.ko.g']])
    expect((await post('/api/review', { itemType: 'symbol', itemId: 'sym.ko.nope', rating: 4 })).status).toBe(404)
  })

  it('標成已熟練、取消時接續或重新計算', async () => {
    await post('/api/import', { file: await sampleFile() })
    const item = { itemType: 'sense', itemId: 'sense.id.nasi.cooked' }
    await post('/api/review', { ...item, rating: 4 })
    await post('/api/review', { ...item, rating: 4 })
    expect((await post('/api/progress/mastered', { ...item, mastered: true })).json.mastered).toBe(true)
    const kept = (await post('/api/progress/mastered', { ...item, mastered: false })).json
    expect([kept.repetitions, kept.mastered]).toEqual([2, undefined])
    await post('/api/progress/mastered', { ...item, mastered: true })
    const restarted = (await post('/api/progress/mastered', { ...item, mastered: false, restart: true })).json
    expect([restarted.repetitions, restarted.intervalDays]).toEqual([0, 0])
    expect((await post('/api/progress/mastered', { ...item, itemId: 'nope', mastered: true })).status).toBe(404)
  })

  it('不存在的項目回 404；舊的 concept 類型回 400', async () => {
    await post('/api/import', { file: await sampleFile() })
    expect((await post('/api/review', { itemType: 'sense', itemId: 'nope', rating: 4 })).status).toBe(404)
    expect((await post('/api/review', { itemType: 'concept', itemId: 'concept.water', rating: 4 })).status).toBe(400)
  })
})

describe('詞義關係', () => {
  it('新增走匯入；刪除時兩個方向都算同一條，兩邊一起消失', async () => {
    await post('/api/import', { file: await sampleFile() })
    const added = await post('/api/import', {
      file: { format: 'noema', version: 2, relations: [{ from: 'sense.en.water', type: 'contrast', to: 'sense.en.meal' }] },
    })
    expect(added.json.report.added.relations).toBe(1)
    // 反方向刪除
    expect((await post('/api/relations/delete', { from: 'sense.en.meal', type: 'contrast', to: 'sense.en.water' })).status).toBe(200)
    const content = await vault.loadContent()
    expect(content.relations.some((r) => r.type === 'contrast')).toBe(false)
    expect((await post('/api/relations/delete', { from: 'sense.en.meal', type: 'contrast', to: 'sense.en.water' })).status).toBe(404)
  })

  it('反義只能連同一個語言：跨語言的反義不寫入', async () => {
    await post('/api/import', { file: await sampleFile() })
    const res = await post('/api/import', {
      file: { format: 'noema', version: 2, relations: [{ from: 'sense.en.big', type: 'antonym', to: 'sense.zh.xiao' }] },
    })
    expect(res.status).toBe(400)
  })
})

describe('從 version 1 升級', () => {
  const TS = '2026-12-10T00:00:00.000Z'
  async function writeV1(root: string) {
    const write = async (rel: string, value: unknown) => {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true })
      await writeFile(path.join(root, rel), JSON.stringify(value, null, 2))
    }
    await write('vault.json', { format: 'noema-vault', version: 1 })
    await write('concepts/c.big.json', {
      concept: { id: 'c.big', tags: ['adj'], createdAt: TS, updatedAt: TS },
      relations: [{ from: 'c.big', type: 'opposite_of', to: 'c.small' }],
    })
    await write('concepts/c.small.json', { concept: { id: 'c.small', tags: [], createdAt: TS, updatedAt: TS }, relations: [] })
    const lex = (id: string, lang: string, form: string, senseId: string, conceptId: string) =>
      write(`lexemes/${lang}/${id}.json`, {
        lexeme: { id, lang, form, createdAt: TS, updatedAt: TS },
        senses: [{ id: senseId, lexemeId: id, conceptId, definitionTranslations: { 'zh-Hant': form } }],
      })
    await lex('l.en.big', 'en', 'big', 's.big', 'c.big')
    await lex('l.zh.da', 'zh-Hant', '大', 's.da', 'c.big')
    await lex('l.en.small', 'en', 'small', 's.small', 'c.small')
    await write('progress/review-states.json', [
      { itemType: 'concept', itemId: 'c.big', lang: 'en', easeFactor: 2.5, intervalDays: 6, repetitions: 2, dueDate: '2026-12-20' },
    ])
  }

  it('init 時自動遷移內容與進度，留下備份，移除 concepts/', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'noema-v1-'))
    try {
      await writeV1(root)
      const v = new Vault(root)
      await v.init()
      expect(v.upgraded?.backup).toBe('migration-backup-v1.json')
      expect(JSON.parse(await readFile(path.join(root, 'vault.json'), 'utf8')).version).toBe(2)
      const files = await readdir(root)
      expect(files).not.toContain('concepts')
      expect(files).toContain('migration-backup-v1.json')
      const content = await v.loadContent()
      expect(content.relations.map((r) => `${r.from} ${r.type} ${r.to}`).sort()).toEqual(['s.big antonym s.small', 's.big synonym s.da'])
      expect(content.lexemes.find((l) => l.id === 'l.en.big')?.tags).toEqual(['adj'])
      expect((await v.loadProgress()).map((s) => `${s.itemType}:${s.itemId}`)).toEqual(['sense:s.big'])
      // 再 init 一次不會重複升級
      const again = new Vault(root)
      await again.init()
      expect(again.upgraded).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('舊資料驗證失敗時拒絕啟動，不動 Vault', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'noema-v1-'))
    try {
      await writeV1(root)
      await writeFile(
        path.join(root, 'lexemes', 'en', 'l.en.big.json'),
        JSON.stringify({ lexeme: { id: 'l.en.big', lang: 'xx', form: 'big', createdAt: TS, updatedAt: TS }, senses: [] }),
      )
      await expect(new Vault(root).init()).rejects.toThrow('升級失敗')
      expect(JSON.parse(await readFile(path.join(root, 'vault.json'), 'utf8')).version).toBe(1)
      expect(await readdir(root)).toContain('concepts')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('拆開多個詞寫在一起的詞', () => {
  it('init 時拆開、留下備份、進度跟著走；再 init 不會重拆', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'noema-split-'))
    const TS = '2026-12-10T00:00:00.000Z'
    const write = async (rel: string, value: unknown) => {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true })
      await writeFile(path.join(root, rel), JSON.stringify(value, null, 2))
    }
    try {
      await write('vault.json', { format: 'noema-vault', version: 2 })
      await write('lexemes/en/l.en.appealing.json', {
        lexeme: { id: 'l.en.appealing', lang: 'en', form: 'appealing', createdAt: TS, updatedAt: TS },
        senses: [{ id: 's.en', lexemeId: 'l.en.appealing', definition: 'attractive' }],
        relations: [{ from: 's.en', type: 'synonym', to: 's.zh' }],
      })
      await write('lexemes/zh-Hant/l.zh.x.json', {
        lexeme: { id: 'l.zh.x', lang: 'zh-Hant', form: '吸引人的、有魅力的', createdAt: TS, updatedAt: TS },
        senses: [{ id: 's.zh', lexemeId: 'l.zh.x' }],
      })
      await write('progress/review-states.json', [
        { itemType: 'sense', itemId: 's.zh', easeFactor: 2.5, intervalDays: 1, repetitions: 1, dueDate: '2026-12-20' },
      ])
      const v = new Vault(root)
      await v.init()
      expect(v.splitForms).toEqual({ lexemes: 1, backup: 'split-backup.json' })
      expect(await readdir(root)).toContain('split-backup.json')
      const content = await v.loadContent()
      expect(content.lexemes.map((l) => l.form).sort()).toEqual(['appealing', '吸引人的', '有魅力的'])
      expect(content.relations).toHaveLength(2)
      expect((await v.loadProgress()).map((s) => s.itemId)).toEqual(['s.zh'])
      const again = new Vault(root)
      await again.init()
      expect(again.splitForms).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
