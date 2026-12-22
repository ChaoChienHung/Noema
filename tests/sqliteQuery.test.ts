import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

const TS = '2026-12-22T00:00:00.000Z'
let dir: string
let vault: Vault
let app: ReturnType<typeof createApp>

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-query-'))
  vault = new Vault(dir)
  await vault.init()
  app = createApp(vault)
  await app.request('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file: {
        format: 'noema',
        version: 2,
        lexemes: [
          { id: 'l.en.alpha', lang: 'en', form: 'alpha', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: TS },
          { id: 'l.en.beta', lang: 'en', form: 'beta', createdAt: '2026-12-21T00:00:00.000Z', updatedAt: TS },
          { id: 'l.id.nasi', lang: 'id', form: 'nasi', createdAt: '2026-12-22T00:00:00.000Z', updatedAt: TS },
        ],
        senses: [
          { id: 's.alpha', lexemeId: 'l.en.alpha', definition: 'first letter', definitionTranslations: { 'zh-Hant': '第一個字母' }, tags: ['GRE'] },
          { id: 's.beta', lexemeId: 'l.en.beta', definition: 'second letter', definitionTranslations: { 'zh-Hant': '第二個字母' }, tags: ['TOEFL'] },
          { id: 's.nasi', lexemeId: 'l.id.nasi', definition: 'beras yang sudah dimasak', definitionTranslations: { 'zh-Hant': '煮熟的飯' }, tags: ['食物'] },
        ],
        questions: [
          { id: 'q.1', type: 'fill_in_blank', lang: 'en', prompt: 'The {{alpha}} version is ready.', senseIds: ['s.alpha'], source: 'manual' },
          { id: 'q.2', type: 'mcq', lang: 'en', prompt: 'Choose beta.', options: ['a', 'b'], answer: 'b', senseIds: ['s.beta'], source: 'manual' },
          { id: 'q.3', type: 'fill_in_blank', lang: 'id', prompt: 'Saya makan {{nasi}}.', senseIds: ['s.nasi'], source: 'manual' },
        ],
      },
    }),
  })
})

afterEach(async () => {
  vault.close()
  await rm(dir, { recursive: true, force: true })
})

describe('SQLite FTS5 與後端分頁查詢', () => {
  it('GET /api/library 支援分頁、排序、語言篩選、英文 FTS5 與中文短字搜尋', async () => {
    const p1 = (await (await app.request('/api/library?page=1&pageSize=2&sort=alpha')).json()) as {
      items: { lexeme: { id: string } }[]
      total: number
    }
    expect(p1.total).toBe(3)
    expect(p1.items.map((x) => x.lexeme.id)).toEqual(['l.en.alpha', 'l.en.beta'])

    const p2 = (await (await app.request('/api/library?page=2&pageSize=2&sort=alpha')).json()) as {
      items: { lexeme: { id: string } }[]
    }
    expect(p2.items.map((x) => x.lexeme.id)).toEqual(['l.id.nasi'])

    // FTS5 trigram（>=3 字）搜英文與中文定義
    const ftsEn = (await (await app.request('/api/library?q=first')).json()) as { items: { lexeme: { id: string } }[] }
    expect(ftsEn.items.map((x) => x.lexeme.id)).toEqual(['l.en.alpha'])

    const ftsZh = (await (await app.request('/api/library?q=煮熟的飯')).json()) as { items: { lexeme: { id: string } }[] }
    expect(ftsZh.items.map((x) => x.lexeme.id)).toEqual(['l.id.nasi'])

    // 短字（<3 字）fallback LIKE 搜尋
    const shortZh = (await (await app.request('/api/library?q=飯')).json()) as { items: { lexeme: { id: string } }[] }
    expect(shortZh.items.map((x) => x.lexeme.id)).toEqual(['l.id.nasi'])

    // 語言篩選
    const byLang = (await (await app.request('/api/library?langs=en&sort=recent')).json()) as {
      items: { lexeme: { id: string } }[]
    }
    expect(byLang.items.map((x) => x.lexeme.id)).toEqual(['l.en.beta', 'l.en.alpha'])
  })

  it('GET /api/questions 支援分頁、題型、語言與 FTS5 全文搜尋', async () => {
    const res = (await (await app.request('/api/questions?langs=en&types=fill_in_blank')).json()) as {
      items: { id: string }[]
      total: number
    }
    expect(res.total).toBe(1)
    expect(res.items.map((q) => q.id)).toEqual(['q.1'])

    const search = (await (await app.request('/api/questions?q=makan')).json()) as { items: { id: string }[] }
    expect(search.items.map((q) => q.id)).toEqual(['q.3'])
  })
})
