import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

const samplePath = path.resolve('tests/fixtures/sample-food.json')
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
  it('背景評分重送只寫一次，過期的另一筆回 409', async () => {
    await post('/api/import', { file: await sampleFile() })
    const body = { itemType: 'sense', itemId: 'sense.id.nasi.cooked', grade: 3,
      guard: { at: '2026-12-20T12:30:00.000Z', previous: null } }
    const first = await post('/api/review', body)
    expect(first.json.lastReviewedAt).toBe(body.guard.at)
    expect(await post('/api/review', body)).toEqual(first)
    body.guard.at = '2026-12-21T12:30:00.000Z'
    expect((await post('/api/review', body)).status).toBe(409)
    expect(await vault.loadReviewLog()).toHaveLength(1)
  })

  it('複習逐筆記錄日期、評分與首次學習，且不進內容匯出', async () => {
    await post('/api/import', { file: await sampleFile() })
    const item = { itemType: 'sense', itemId: 'sense.id.nasi.cooked' }
    expect((await post('/api/review', { ...item, grade: 3 })).status).toBe(200)
    expect((await post('/api/review', { ...item, grade: 1 })).status).toBe(200)
    const log = await (await app.request('/api/review-log')).json() as Array<{ date: string; grade: number; firstReview: boolean }>
    expect(log).toHaveLength(2)
    expect(log.map((e) => [e.grade, e.firstReview])).toEqual([[3, true], [1, false]])
    expect(log[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect((await readFile(path.join(dir, 'progress', 'review-log.jsonl'), 'utf8')).trim().split('\n')).toHaveLength(2)
    const exported = await (await app.request('/api/export')).json()
    expect(exported).not.toHaveProperty('reviewLog')
  })

  it('舊的複習狀態不被算作第一次，損壞的紀錄不會改變進度', async () => {
    await post('/api/import', { file: await sampleFile() })
    const item = { itemType: 'sense' as const, itemId: 'sense.id.nasi.cooked' }
    await vault.saveProgress([{ ...item, difficulty: 5, intervalDays: 1, reps: 1, dueDate: '2026-01-01', lastReviewedAt: '2025-12-31T00:00:00.000Z' }])
    expect((await post('/api/review', { ...item, grade: 3 })).status).toBe(200)
    expect((await vault.loadReviewLog())[0].firstReview).toBe(false)
    const before = await vault.loadProgress()
    await writeFile(path.join(dir, 'progress', 'review-log.jsonl'), '{壞掉}\n')
    expect((await post('/api/review', { ...item, grade: 3 })).status).toBeGreaterThanOrEqual(400)
    expect(await vault.loadProgress()).toEqual(before)
  })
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
    await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.cooked', grade: 3 })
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
    // 壞檔只隔離自己：其他照常載入，壞的放進待修正區
    const res = await app.request('/api/vault')
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.quarantine[0].path).toBe('lexemes/id/lex.id.air.json')
    expect(body.quarantine[0].issues[0].path).toBe('lexemes/id/lex.id.air.json:senses[0].register')
    expect(body.content.lexemes.some((l: { id: string }) => l.id === 'lex.id.air')).toBe(false)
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
    expect((await vault.loadQuarantine()).map((q) => q.issues[0].path)).toEqual(['languages/ko/symbols.json:symbols[0].lang'])
    expect((await vault.loadContent()).symbols).toEqual([])
  })
})

describe('複習', () => {
  it('更新進度檔', async () => {
    await post('/api/import', { file: await sampleFile() })
    const res = await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.cooked', grade: 3 })
    expect(res.json).toMatchObject({ reps: 1, intervalDays: 3 })
    expect(await vault.loadProgress()).toHaveLength(1)
  })

  it('同一個詞的不同詞義各是一張卡，進度分開記', async () => {
    await post('/api/import', { file: await sampleFile() })
    await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.cooked', grade: 3 })
    await post('/api/review', { itemType: 'sense', itemId: 'sense.id.nasi.meal', grade: 1 })
    const states = await vault.loadProgress()
    expect(states.map((s) => [s.itemId, s.reps, s.intervalDays])).toEqual([
      ['sense.id.nasi.cooked', 1, 3],
      ['sense.id.nasi.meal', 1, 1],
    ])
  })

  it('複習字母', async () => {
    await post('/api/import', { file: await koCourse() })
    expect((await post('/api/review', { itemType: 'symbol', itemId: 'sym.ko.g', grade: 3 })).status).toBe(200)
    expect((await vault.loadProgress()).map((s) => [s.itemType, s.itemId])).toEqual([['symbol', 'sym.ko.g']])
    expect((await post('/api/review', { itemType: 'symbol', itemId: 'sym.ko.nope', grade: 3 })).status).toBe(404)
  })

  it('封存（排程保留）、取消封存接著原本的進度', async () => {
    await post('/api/import', { file: await sampleFile() })
    const item = { itemType: 'sense', itemId: 'sense.id.nasi.cooked' }
    await post('/api/review', { ...item, grade: 3 })
    const before = (await post('/api/review', { ...item, grade: 3 })).json
    expect((await post('/api/progress/archived', { ...item, archived: true })).json).toEqual({ ...before, archived: true })
    expect((await post('/api/progress/archived', { ...item, archived: false })).json).toEqual(before)
    expect((await post('/api/progress/archived', { ...item, itemId: 'nope', archived: true })).status).toBe(404)
    expect((await post('/api/review', { ...item, grade: 5 })).status).toBe(400)
  })

  it('封存的卡一次加入複習：新卡今天開始、手動封存的接著進度；複習中的不動', async () => {
    await post('/api/import', { file: await sampleFile() })
    const reviewed = { itemType: 'sense', itemId: 'sense.id.nasi.cooked' }
    await post('/api/review', { ...reviewed, grade: 3 })
    const res = await post('/api/progress/start', { items: [reviewed, { itemType: 'sense', itemId: 'sense.id.nasi.meal' }] })
    expect(res.json.started).toBe(1)
    const states = await vault.loadProgress()
    expect(states.find((s) => s.itemId === 'sense.id.nasi.cooked')!.reps).toBe(1)
    expect(states.find((s) => s.itemId === 'sense.id.nasi.meal')).toMatchObject({ reps: 0 })
    expect((await post('/api/progress/start', { items: [{ itemType: 'sense', itemId: 'nope' }] })).status).toBe(404)
  })

  it('多選：一次封存（只動複習中的），再一次加入複習', async () => {
    await post('/api/import', { file: await sampleFile() })
    const reviewing = { itemType: 'sense', itemId: 'sense.id.nasi.cooked' }
    const unstarted = { itemType: 'sense', itemId: 'sense.id.nasi.meal' }
    await post('/api/review', { ...reviewing, grade: 3 })
    expect((await post('/api/progress/archive', { items: [reviewing, unstarted] })).json.changed).toBe(1)
    let states = await vault.loadProgress()
    expect(states.find((s) => s.itemId === reviewing.itemId)).toMatchObject({ archived: true, reps: 1 })
    expect(states.find((s) => s.itemId === unstarted.itemId)).toBeUndefined()
    expect((await post('/api/progress/start', { items: [reviewing, unstarted] })).json.started).toBe(2)
    states = await vault.loadProgress()
    expect(states.find((s) => s.itemId === reviewing.itemId)).toMatchObject({ reps: 1 })
    expect(states.some((s) => s.archived)).toBe(false)
  })

  it('不存在的項目回 404；舊的 concept 類型回 400', async () => {
    await post('/api/import', { file: await sampleFile() })
    expect((await post('/api/review', { itemType: 'sense', itemId: 'nope', grade: 3 })).status).toBe(404)
    expect((await post('/api/review', { itemType: 'concept', itemId: 'concept.water', grade: 3 })).status).toBe(400)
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

describe('舊版 Vault', () => {
  it('version 1 的 Vault 不再自動升級：拒絕啟動，不動檔案', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'noema-v1-'))
    try {
      await writeFile(path.join(root, 'vault.json'), JSON.stringify({ format: 'noema-vault', version: 1 }))
      await expect(new Vault(root).init()).rejects.toThrow('不是支援的 Noema Vault 版本')
      expect(await readdir(root)).toEqual(['vault.json'])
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
        { itemType: 'sense', itemId: 's.zh', difficulty: 5, intervalDays: 1, reps: 1, dueDate: '2026-12-20' },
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
