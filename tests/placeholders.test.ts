import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent } from '../shared/model.ts'
import { pendingPlaceholdersFor, placeholderIds } from '../shared/placeholders.ts'

const TS = '2026-12-10T00:00:00.000Z'
const lex = (id: string, lang: string, form: string) => ({ id, lang, form, createdAt: TS, updatedAt: TS })
const DA = placeholderIds('zh-Hant', '強大')

describe('佔位卡（只有拼法的鎖定卡）不另存詞檔', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  const post = (url: string, body: unknown) =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const files = async (lang: string) => (await readdir(path.join(dir, 'lexemes', lang)).catch(() => [] as string[])).sort()

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-ph-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
    // 兩個詞的翻譯都是「強大」：新增時順帶建立的詞（未註冊），id 由語言＋拼法推出
    const res = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [lex('l.en.powerful', 'en', 'powerful'), lex('l.en.formidable', 'en', 'formidable'), lex(DA.lexemeId, 'zh-Hant', '強大')],
        senses: [
          { id: 's.powerful', lexemeId: 'l.en.powerful', definitionTranslations: { 'zh-Hant': '有力量的' } },
          { id: 's.formidable', lexemeId: 'l.en.formidable', definitionTranslations: { 'zh-Hant': '令人敬畏的' } },
          { id: DA.senseId, lexemeId: DA.lexemeId, source: 'ai' },
        ],
        relations: [
          { from: 's.powerful', type: 'synonym', to: DA.senseId },
          { from: 's.formidable', type: 'synonym', to: DA.senseId },
        ],
      },
    })
    expect(res.status).toBe(200)
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const register = (senses: { id: string; definition: string }[]) =>
    post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [lex('l.zh.qiangda', 'zh-Hant', '強大')],
        senses: senses.map((s) => ({ ...s, lexemeId: 'l.zh.qiangda' })),
      },
    })

  it('未註冊的詞不建詞檔，存在連到它的詞檔的 links；讀回來是同一個詞', async () => {
    expect(await files('zh-Hant')).toEqual([])
    const powerful = JSON.parse(await readFile(path.join(dir, 'lexemes', 'en', 'l.en.powerful.json'), 'utf8'))
    expect(powerful.links).toEqual([{ sense: 's.powerful', type: 'synonym', lang: 'zh-Hant', form: '強大' }])
    expect(powerful.relations).toBeUndefined()

    const content = await vault.loadContent()
    expect(content.lexemes.filter((l) => l.lang === 'zh-Hant').map((l) => [l.id, l.form])).toEqual([[DA.lexemeId, '強大']])
    expect(content.relations.filter((r) => r.to === DA.senseId || r.from === DA.senseId)).toHaveLength(2)
  })

  it('使用者自己新增、還沒寫內容的詞是已註冊的鎖定卡，照樣有詞檔', async () => {
    const res = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [lex('l.zh.ruo', 'zh-Hant', '弱')],
        senses: [{ id: 's.ruo', lexemeId: 'l.zh.ruo' }],
        relations: [{ from: 's.powerful', type: 'synonym', to: 's.ruo' }],
      },
    })
    expect(res.status).toBe(200)
    expect(await files('zh-Hant')).toEqual(['l.zh.ruo.json'])
  })

  it('註冊（新增同拼法、只有一個意思的詞）：連結全部自動接到新詞，未註冊的詞消失', async () => {
    expect((await register([{ id: 's.qiangda', definition: '力量很大' }])).status).toBe(200)
    expect(await files('zh-Hant'), JSON.stringify(await files('zh-Hant'))).toEqual(['l.zh.qiangda.json'])
    const powerful = JSON.parse(await readFile(path.join(dir, 'lexemes', 'en', 'l.en.powerful.json'), 'utf8'))
    expect(powerful.links).toBeUndefined()
    const content = await vault.loadContent()
    expect(content.lexemes.some((l) => l.id === DA.lexemeId)).toBe(false)
    expect(content.relations.filter((r) => r.to === 's.qiangda' || r.from === 's.qiangda')).toHaveLength(2)
  })

  it('註冊的詞有好幾個意思：不自動接，選了意思才接上', async () => {
    expect((await register([{ id: 's.qd.1', definition: '力量很大' }, { id: 's.qd.2', definition: '勢力大' }])).status).toBe(200)
    let content = await vault.loadContent()
    expect(content.lexemes.some((l) => l.id === DA.lexemeId)).toBe(true)
    expect((await post('/api/placeholders/adopt', { placeholderSenseId: DA.senseId, senseId: 's.qd.2' })).status).toBe(200)
    content = await vault.loadContent()
    expect(content.lexemes.some((l) => l.id === DA.lexemeId)).toBe(false)
    expect(content.relations.filter((r) => r.to === 's.qd.2' || r.from === 's.qd.2')).toHaveLength(2)
    // 只能把未註冊詞接到已註冊的意思
    expect((await post('/api/placeholders/adopt', { placeholderSenseId: 's.qd.1', senseId: 's.qd.2' })).status).toBe(404)
  })

  it('最後一條關係刪掉，未註冊的詞跟著消失', async () => {
    const content = await vault.loadContent()
    content.relations = []
    await vault.saveContent(content)
    const again = await vault.loadContent()
    expect(again.lexemes.map((l) => l.id).sort()).toEqual(['l.en.formidable', 'l.en.powerful'])
  })

  it('Vault 2 升到最新：啟動時先備份，再把舊的空殼詞檔收成連結', async () => {
    const old = await mkdtemp(path.join(tmpdir(), 'noema-ph-old-'))
    try {
      await writeFile(path.join(old, 'vault.json'), JSON.stringify({ format: 'noema-vault', version: 2 }))
      await mkdir(path.join(old, 'lexemes', 'en'), { recursive: true })
      await mkdir(path.join(old, 'lexemes', 'zh-Hant'), { recursive: true })
      await writeFile(
        path.join(old, 'lexemes', 'en', 'l.en.big.json'),
        JSON.stringify({
          lexeme: lex('l.en.big', 'en', 'big'),
          senses: [{ id: 's.big', lexemeId: 'l.en.big', definition: 'large' }],
          relations: [{ from: 's.big', type: 'synonym', to: 's.zh.big' }],
        }),
      )
      await writeFile(
        path.join(old, 'lexemes', 'zh-Hant', 'l.zh.big.json'),
        JSON.stringify({ lexeme: { ...lex('l.zh.big', 'zh-Hant', '大'), tags: ['ai-made'] }, senses: [{ id: 's.zh.big', lexemeId: 'l.zh.big', source: 'ai' }] }),
      )
      const v = new Vault(old)
      await v.init()
      expect(v.placeholderUpgrade).toEqual({ lexemes: 1, backup: 'placeholder-backup.json' })
      expect(JSON.parse(await readFile(path.join(old, 'vault.json'), 'utf8')).version).toBe(4)
      expect(await readdir(path.join(old, 'lexemes', 'zh-Hant'))).toEqual([])
      const backup = JSON.parse(await readFile(path.join(old, 'placeholder-backup.json'), 'utf8'))
      expect(backup.lexemes).toHaveLength(2)
      const content = await v.loadContent()
      expect(content.lexemes.find((l) => l.lang === 'zh-Hant')?.id).toBe(placeholderIds('zh-Hant', '大').lexemeId)
      expect(content.relations).toHaveLength(1)
    } finally {
      await rm(old, { recursive: true, force: true })
    }
  })

  it('Vault 3 升到 4（多了同詞族）：資料不動，只更新版本號', async () => {
    const v3 = await mkdtemp(path.join(tmpdir(), 'noema-ph-v3-'))
    try {
      await writeFile(path.join(v3, 'vault.json'), JSON.stringify({ format: 'noema-vault', version: 3 }))
      await new Vault(v3).init()
      expect(JSON.parse(await readFile(path.join(v3, 'vault.json'), 'utf8')).version).toBe(4)
      expect((await readdir(v3)).sort()).toEqual(['vault.json'])
    } finally {
      await rm(v3, { recursive: true, force: true })
    }
  })

  it('新版 Vault（4）以後的版本不能開', async () => {
    const future = await mkdtemp(path.join(tmpdir(), 'noema-ph-future-'))
    try {
      await writeFile(path.join(future, 'vault.json'), JSON.stringify({ format: 'noema-vault', version: 5 }))
      await expect(new Vault(future).init()).rejects.toThrow('不是支援的 Noema Vault 版本')
    } finally {
      await rm(future, { recursive: true, force: true })
    }
  })
})

describe('未註冊＝推出來的 id 而且沒有內容', () => {
  it('舊版補了內容的佔位卡（保留 p- id）算已註冊：卡庫列它、膠囊不標未新增、不等著被接上', () => {
    const filled = placeholderIds('en', 'libel')
    const empty = placeholderIds('en', 'slander')
    const graph = new ContentGraph({
      ...emptyContent(),
      lexemes: [lex(filled.lexemeId, 'en', 'libel'), lex(empty.lexemeId, 'en', 'slander'), lex('l.en.libel', 'en', 'libel')].map((l) => ({ ...l, tags: [] })),
      senses: [
        { id: filled.senseId, lexemeId: filled.lexemeId, tags: [], definition: 'a published false statement', examples: [], source: 'ai' },
        { id: empty.senseId, lexemeId: empty.lexemeId, tags: [], examples: [], source: 'ai' },
        { id: 's.libel', lexemeId: 'l.en.libel', tags: [], definition: 'a false statement', examples: [], source: 'manual' },
      ],
    })
    expect(graph.isUnregistered(filled.lexemeId)).toBe(false)
    expect(graph.isUnregistered(empty.lexemeId)).toBe(true)
    expect(pendingPlaceholdersFor(graph.content, graph.lexeme('l.en.libel')!)).toEqual([])
  })
})
