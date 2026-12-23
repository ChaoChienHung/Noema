import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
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

describe('佔位卡（未註冊的詞）與自動接上', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  const post = (url: string, body: unknown) =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-ph-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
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
    vault.close()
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

  it('未註冊的詞讀回來仍是同一個佔位詞，並保留兩條關係', async () => {
    const content = await vault.loadContent()
    expect(content.lexemes.filter((l) => l.lang === 'zh-Hant').map((l) => [l.id, l.form])).toEqual([[DA.lexemeId, '強大']])
    expect(content.relations.filter((r) => r.to === DA.senseId || r.from === DA.senseId)).toHaveLength(2)
  })

  it('使用者自己新增、還沒寫內容的詞是已註冊的鎖定卡', async () => {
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
    const graph = new ContentGraph(await vault.loadContent())
    expect(graph.isUnregistered('l.zh.ruo')).toBe(false)
    expect(graph.isUnregistered(DA.lexemeId)).toBe(true)
  })

  it('註冊（新增同拼法、只有一個意思的詞）：連結全部自動接到新詞，未註冊的詞消失', async () => {
    expect((await register([{ id: 's.qiangda', definition: '力量很大' }])).status).toBe(200)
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
    expect((await post('/api/placeholders/adopt', { placeholderSenseId: 's.qd.1', senseId: 's.qd.2' })).status).toBe(404)
  })

  it('待確認：逐條選意思，只接選的那一條；全部選完未註冊的詞才消失', async () => {
    await register([{ id: 's.qd.1', definition: '力量很大' }, { id: 's.qd.2', definition: '勢力大' }])
    let content = await vault.loadContent()
    expect(new ContentGraph(content).unsureWord(DA.lexemeId)?.id).toBe('l.zh.qiangda')
    // 不知道是哪個意思：不推薦
    const third = {
      ...content,
      lexemes: [...content.lexemes, { ...content.lexemes[0], id: 'l.en.robust', lang: 'en', form: 'robust' }],
      senses: [...content.senses, { ...content.senses.find((s) => s.id === 's.powerful')!, id: 's.robust', lexemeId: 'l.en.robust' }],
      relations: [...content.relations, { from: 's.powerful', type: 'synonym' as const, to: 's.robust' }],
    }
    expect(new ContentGraph(third).recommend('s.robust', 'translation', 'zh-Hant')).toEqual([])
    const relationOf = (id: string) => content.relations.find((r) => [r.from, r.to].includes(id) && [r.from, r.to].includes(DA.senseId))
    const adopt = (relation: unknown, senseId: string) => post('/api/placeholders/adopt', { placeholderSenseId: DA.senseId, senseId, relation })
    const formidable = relationOf('s.formidable')
    expect((await adopt(relationOf('s.powerful'), 's.qd.1')).status).toBe(200)
    content = await vault.loadContent()
    const linked = (a: string, b: string) => content.relations.some((r) => [r.from, r.to].includes(a) && [r.from, r.to].includes(b))
    expect(linked('s.powerful', 's.qd.1')).toBe(true)
    expect(linked('s.formidable', DA.senseId)).toBe(true)
    expect(content.relations).toHaveLength(2)
    expect((await adopt({ from: 's.powerful', type: 'synonym', to: DA.senseId }, 's.qd.1')).status).toBe(404)
    expect((await adopt(formidable, 's.qd.2')).status).toBe(200)
    content = await vault.loadContent()
    expect(linked('s.formidable', 's.qd.2')).toBe(true)
    expect(content.lexemes.some((l) => l.id === DA.lexemeId)).toBe(false)
  })

  it('匯入待確認的關係：不在已有的詞底下多加空的意思；只有一個意思的詞直接接上', async () => {
    await register([{ id: 's.qd.1', definition: '力量很大' }, { id: 's.qd.2', definition: '勢力大' }])
    const mighty = placeholderIds('en', 'powerful')
    const res = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        lexemes: [lex('l.en.strong', 'en', 'strong'), lex(DA.lexemeId, 'zh-Hant', '強大'), lex(mighty.lexemeId, 'en', 'powerful')],
        senses: [
          { id: 's.strong', lexemeId: 'l.en.strong', definitionTranslations: { 'zh-Hant': '強壯的' } },
          { id: DA.senseId, lexemeId: DA.lexemeId, source: 'ai' },
          { id: mighty.senseId, lexemeId: mighty.lexemeId, source: 'ai' },
        ],
        relations: [
          { from: 's.strong', type: 'synonym', to: DA.senseId },
          { from: 's.strong', type: 'synonym', to: mighty.senseId },
        ],
      },
    })
    expect(res.status).toBe(200)
    const content = await vault.loadContent()
    const graph = new ContentGraph(content)
    expect(graph.sensesOf('l.zh.qiangda')).toHaveLength(2)
    expect(graph.sensesOf('l.en.powerful')).toHaveLength(1)
    expect(graph.synonyms('s.strong').map((w) => w.sense.id)).toEqual(['s.powerful'])
    expect(graph.neighbors('s.strong').some((n) => n.lexeme.id === DA.lexemeId)).toBe(true)
  })

  it('最後一條關係刪掉，未註冊的詞跟著消失', async () => {
    const content = await vault.loadContent()
    content.relations = []
    await vault.saveContent(content)
    const again = await vault.loadContent()
    expect(again.lexemes.map((l) => l.id).sort()).toEqual(['l.en.formidable', 'l.en.powerful'])
  })

  it('舊版 JSON Vault 2 遷移至 SQLite：舊空殼詞轉成標準佔位 ID，舊檔移至 legacy-json-backup', async () => {
    const old = await mkdtemp(path.join(tmpdir(), 'noema-ph-old-'))
    const v = new Vault(old)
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
      await v.init()
      expect(v.sqliteMigration?.backup).toBe('legacy-json-backup')
      expect(await readdir(old)).toContain('noema.db')
      expect(await readdir(old)).toContain('legacy-json-backup')
      const content = await v.loadContent()
      expect(content.lexemes.find((l) => l.lang === 'zh-Hant')?.id).toBe(placeholderIds('zh-Hant', '大').lexemeId)
      expect(content.relations).toHaveLength(1)
    } finally {
      v.close()
      await rm(old, { recursive: true, force: true })
    }
  })

  it('舊版 JSON Vault 3 遷移至 SQLite：建立 noema.db 並備份舊檔', async () => {
    const v3 = await mkdtemp(path.join(tmpdir(), 'noema-ph-v3-'))
    const v = new Vault(v3)
    try {
      await writeFile(path.join(v3, 'vault.json'), JSON.stringify({ format: 'noema-vault', version: 3 }))
      await v.init()
      expect(v.sqliteMigration?.backup).toBe('legacy-json-backup')
      expect(await readdir(v3)).toContain('noema.db')
      expect(await readdir(path.join(v3, 'legacy-json-backup'))).toEqual(['vault.json'])
    } finally {
      v.close()
      await rm(v3, { recursive: true, force: true })
    }
  })

  it('不支援的舊版 JSON Vault（version 5）不能開', async () => {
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
