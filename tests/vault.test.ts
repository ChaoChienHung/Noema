import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { placeholderIds } from '../shared/placeholders.ts'

const samplePath = path.resolve('tests/fixtures/sample-food.json')
const koCoursePath = path.resolve('content/languages/ko/course.json')
const storyPath = path.resolve('content/stories/semester.json')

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
  vault.close()
  await rm(dir, { recursive: true, force: true })
})

describe('Vault 匯入/匯出', () => {
  it('背景評分重送只寫一次，過期的另一筆回 409', async () => {
    await post('/api/import', { file: await sampleFile() })
    const body = {
      itemType: 'sense',
      itemId: 'sense.id.nasi.cooked',
      grade: 3,
      guard: { at: '2026-12-20T12:30:00.000Z', previous: null },
    }
    const first = await post('/api/review', body)
    expect(first.json.lastReviewedAt).toBe(body.guard.at)
    expect(await post('/api/review', body)).toEqual(first)
    body.guard.at = '2026-12-21T12:30:00.000Z'
    expect((await post('/api/review', body)).status).toBe(409)
    expect(await vault.loadReviewLog()).toHaveLength(1)
  })

  it('題目評分在同一次寫入更新連到的單字；重送結果相同；還沒到期又答對的只留紀錄與作答時間、不更新意思', async () => {
    const file = await sampleFile()
    const sense = 'sense.id.nasi.cooked'
    await post('/api/import', { file: { ...file, questions: [...(file.questions ?? []), { id: 'q.link', type: 'fill_in_blank', lang: 'id', prompt: 'Saya makan {{nasi}}.', senseIds: [sense] }] } })
    await post('/api/progress/start', { items: [{ itemType: 'sense', itemId: sense }] })
    const body = { itemType: 'question', itemId: 'q.link', grade: 3, guard: { at: new Date().toISOString(), previous: null } }
    const first = await post('/api/review', body)
    expect(first.json.linked).toMatchObject([{ itemType: 'sense', itemId: sense, reps: 1 }])
    expect(first.json.linked[0].archived).toBeUndefined()
    expect(await post('/api/review', body)).toEqual(first)
    const senses = async () => (await vault.loadProgress()).filter((s) => s.itemType === 'sense')
    const before = await senses()
    const again = await post('/api/review', { itemType: 'question', itemId: 'q.link', grade: 3 })
    expect(again.json.linked).toBeUndefined()
    expect(again.json).toEqual({ ...first.json, linked: undefined, lastReviewedAt: again.json.lastReviewedAt })
    expect(await senses()).toEqual(before)
    expect(await vault.loadReviewLog()).toHaveLength(2)
    // 帶 guard 重送不重複記
    const early = { itemType: 'question', itemId: 'q.link', grade: 3, guard: { at: new Date(Date.now() + 1000).toISOString(), previous: again.json.lastReviewedAt } }
    expect(await post('/api/review', early)).toEqual(await post('/api/review', early))
    expect(await senses()).toEqual(before)
    const log = await vault.loadReviewLog()
    expect(log.map((e) => [e.grade, e.firstReview])).toEqual([[3, true], [3, false], [3, false]])
    // 字卡提前答對不記
    await post('/api/review', { itemType: 'sense', itemId: sense, grade: 3 })
    expect(await vault.loadReviewLog()).toHaveLength(3)
    const wrong = await post('/api/review', { itemType: 'question', itemId: 'q.link', grade: 1 })
    expect(wrong.json.linked[0].dueDate <= first.json.linked[0].dueDate).toBe(true)
    const { answers } = (await (await app.request('/api/vault')).json()) as { answers: unknown[] }
    expect(answers).toContainEqual({ itemType: 'question', itemId: 'q.link', attempts: 4, wrong: 1, last: expect.any(String) })
  })

  it('複習逐筆記錄日期、評分與首次學習，且不進內容匯出', async () => {
    await post('/api/import', { file: await sampleFile() })
    const item = { itemType: 'sense', itemId: 'sense.id.nasi.cooked' }
    expect((await post('/api/review', { ...item, grade: 3 })).status).toBe(200)
    expect((await post('/api/review', { ...item, grade: 1 })).status).toBe(200)
    const log = (await (await app.request('/api/review-log')).json()) as Array<{ date: string; grade: number; firstReview: boolean }>
    expect(log).toHaveLength(2)
    expect(log.map((e) => [e.grade, e.firstReview])).toEqual([
      [3, true],
      [1, false],
    ])
    expect(log[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(await vault.loadReviewLog()).toHaveLength(2)
    const exported = await (await app.request('/api/export')).json()
    expect(exported).not.toHaveProperty('reviewLog')
  })

  it('舊的複習狀態不被算作第一次', async () => {
    await post('/api/import', { file: await sampleFile() })
    const item = { itemType: 'sense' as const, itemId: 'sense.id.nasi.cooked' }
    await vault.saveProgress([{ ...item, difficulty: 5, intervalDays: 1, reps: 1, dueDate: '2026-01-01', lastReviewedAt: '2025-12-31T00:00:00.000Z' }])
    expect((await post('/api/review', { ...item, grade: 3 })).status).toBe(200)
    expect((await vault.loadReviewLog())[0].firstReview).toBe(false)
  })

  it('round-trip：匯入 → 匯出 → 匯入到新的 Vault，內容相同', async () => {
    const res = await post('/api/import', { file: await sampleFile() })
    expect(res.status).toBe(200)
    expect(res.json.report.added.senses).toBe(31)

    const exported = await (await app.request('/api/export')).json()
    const dir2 = await mkdtemp(path.join(tmpdir(), 'noema-vault-'))
    const vault2 = new Vault(dir2)
    try {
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
      vault2.close()
      await rm(dir2, { recursive: true, force: true })
    }
  })

  it('SQLite 儲存詞、詞義與對稱去重關係，換語言或重複匯入維持一致', async () => {
    const file = await sampleFile()
    await post('/api/import', { file })
    const content = await vault.loadContent()
    expect(content.lexemes).toHaveLength(26)
    expect(content.senses.filter((s) => s.lexemeId === 'lex.en.rice')).toHaveLength(3)
    expect(content.relations).toHaveLength(55)

    // 換語言後正確反映
    content.lexemes = content.lexemes.map((l) => (l.id === 'lex.en.meal' ? { ...l, lang: 'id' } : l))
    await vault.saveContent(content)
    expect((await vault.loadContent()).lexemes.find((l) => l.id === 'lex.en.meal')?.lang).toBe('id')

    // 重複匯入完全相同內容，unchanged 筆數一致
    const res = await post('/api/import', { file: await (await app.request('/api/export')).json() })
    expect(res.json.report.unchanged.senses).toBe(31)
    expect(res.json.report.unchanged.relations).toBe(55)
  })

  it('驗證失敗或參照錯誤時不寫入任何資料', async () => {
    const bad = await post('/api/import', { file: { format: 'noema', version: 2, lexemes: [{ id: 'x', lang: 'en', form: '' }] } })
    expect(bad.status).toBe(400)
    expect(bad.json.issues[0].path).toBe('lexemes[0].form')

    const orphan = await post('/api/import', {
      file: { format: 'noema', version: 2, senses: [{ id: 's1', lexemeId: 'nope' }] },
    })
    expect(orphan.status).toBe(400)
    expect((await vault.loadContent()).lexemes).toEqual([])
    expect((await vault.loadContent()).senses).toEqual([])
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
})

describe('學習路線', () => {
  it('字母依學習順序排序，可 round-trip', async () => {
    const file = await koCourse()
    expect((await post('/api/import', { file: { ...file, symbols: [...file.symbols].reverse() } })).status).toBe(200)
    const loaded = await vault.loadContent()
    expect(loaded.symbols.map((s) => s.symbol).slice(0, 3)).toEqual(['ㅏ', 'ㅑ', 'ㅓ'])
    expect(loaded.symbols).toHaveLength(file.symbols.length)
    expect((await post('/api/import', { file })).json.report.unchanged.symbols).toBe(file.symbols.length)
  })

  it('故事可 round-trip', async () => {
    const file = await koCourse()
    expect((await post('/api/import', { file })).status).toBe(200)
    expect((await vault.loadContent()).stories[0].id).toBe('semester')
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
})

describe('複習', () => {
  it('更新進度', async () => {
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
    expect((await post('/api/relations/delete', { from: 'sense.en.meal', type: 'contrast', to: 'sense.en.water' })).status).toBe(200)
    const content = await vault.loadContent()
    expect(content.relations.some((r) => r.type === 'contrast')).toBe(false)
    expect((await post('/api/relations/delete', { from: 'sense.en.meal', type: 'contrast', to: 'sense.en.water' })).status).toBe(404)
  })

  it('刪關係不刪卡：已註冊的卡（含還沒寫內容的）與進度都留著；未註冊的詞到最後一條關係刪掉才消失', async () => {
    const at = '2026-12-25T00:00:00.000Z'
    const ghost = placeholderIds('en', 'zzghost')
    const lexeme = (id: string, form: string) => ({ id, lang: 'en', form, tags: [], createdAt: at, updatedAt: at })
    const sense = (id: string, lexemeId: string, zh?: string) => ({ id, lexemeId, examples: [], tags: [], source: 'manual', ...(zh ? { definitions: { 'zh-Hant': zh } } : {}) })
    const relations = [
      { from: 'sense.en.a', type: 'synonym', to: 'sense.en.b' },
      { from: 'sense.en.a', type: 'synonym', to: 'sense.en.blank' },
      { from: 'sense.en.a', type: 'synonym', to: ghost.senseId },
      { from: 'sense.en.b', type: 'synonym', to: ghost.senseId },
    ]
    const imported = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [lexeme('lex.en.a', 'zza'), lexeme('lex.en.b', 'zzb'), lexeme('lex.en.blank', 'zzblank'), lexeme(ghost.lexemeId, 'zzghost')],
        senses: [sense('sense.en.a', 'lex.en.a', '甲'), sense('sense.en.b', 'lex.en.b', '乙'), sense('sense.en.blank', 'lex.en.blank'), sense(ghost.senseId, ghost.lexemeId)],
        relations,
      },
    })
    expect(imported.status).toBe(200)
    await post('/api/review', { itemType: 'sense', itemId: 'sense.en.b', grade: 3 })
    const ids = async () => (await vault.loadContent()).senses.map((s) => s.id).sort()
    const cards = ['sense.en.a', 'sense.en.b', 'sense.en.blank']
    for (const relation of relations.slice(0, 3)) {
      expect((await post('/api/relations/delete', relation)).status).toBe(200)
      expect(await ids()).toEqual([...cards, ghost.senseId].sort())
    }
    expect((await post('/api/relations/delete', relations[3])).status).toBe(200)
    expect(await ids()).toEqual(cards)
    expect((await vault.loadProgress()).map((p) => p.itemId)).toEqual(['sense.en.b'])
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

describe('舊版 JSON 遷移時拆開多個詞寫在一起的詞', () => {
  it('遷移至 SQLite 時拆開、保留 legacy-json-backup、進度跟著走；再 init 不會重拆', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'noema-split-'))
    const TS = '2026-12-10T00:00:00.000Z'
    const write = async (rel: string, value: unknown) => {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true })
      await writeFile(path.join(root, rel), JSON.stringify(value, null, 2))
    }
    const v = new Vault(root)
    const again = new Vault(root)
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
      await v.init()
      expect(v.splitForms).toEqual({ lexemes: 1, backup: 'legacy-json-backup' })
      expect(await readdir(root)).toContain('legacy-json-backup')
      expect(await readdir(root)).toContain('noema.db')
      const content = await v.loadContent()
      expect(content.lexemes.map((l) => l.form).sort()).toEqual(['appealing', '吸引人的', '有魅力的'])
      expect(content.relations).toHaveLength(2)
      expect((await v.loadProgress()).map((s) => s.itemId)).toEqual(['s.zh'])
      v.close()
      await again.init()
      expect(again.splitForms).toBeUndefined()
      expect(again.sqliteMigration).toBeUndefined()
    } finally {
      v.close()
      again.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
