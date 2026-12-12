import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

const samplePath = path.resolve('content/sample-food.json')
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
    expect(res.json.report.added.concepts).toBe(8)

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

  it('概念與詞分檔：關係、字卡跟著概念；詞義跟著詞，依語言分資料夾', async () => {
    await post('/api/import', { file: await sampleFile() })
    expect((await readdir(path.join(dir, 'concepts'))).length).toBe(8)
    expect((await readdir(path.join(dir, 'lexemes'))).sort()).toEqual(['en', 'id', 'ko', 'zh-Hant'])
    const cooked = JSON.parse(await readFile(path.join(dir, 'concepts', 'concept.cooked_rice.json'), 'utf8'))
    expect(cooked.relations).toHaveLength(2)
    const rice = JSON.parse(await readFile(path.join(dir, 'lexemes', 'en', 'lex.en.rice.json'), 'utf8'))
    expect(rice.senses).toHaveLength(3)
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
    expect(res.json.report.unchanged.concepts).toBe(8)
    expect((await stat(target)).mtimeMs).toBe(before)
  })

  it('驗證失敗或參照錯誤時不寫入任何檔案', async () => {
    const bad = await post('/api/import', { file: { format: 'noema', version: 1, concepts: [{ id: 'x' }] } })
    expect(bad.status).toBe(400)
    expect(bad.json.issues[0].path).toBe('concepts[0].gloss')

    const orphan = await post('/api/import', {
      file: { format: 'noema', version: 1, senses: [{ id: 's1', lexemeId: 'nope', conceptId: 'nope' }] },
    })
    expect(orphan.status).toBe(400)
    expect(await readdir(dir)).toEqual(['vault.json'])
  })

  it('dryRun 只回報告不寫入', async () => {
    const res = await post('/api/import', { file: await sampleFile(), dryRun: true })
    expect(res.json.report.added.concepts).toBe(8)
    expect((await vault.loadContent()).concepts).toEqual([])
  })

  it('匯出內容不含進度；進度另外匯出', async () => {
    await post('/api/import', { file: await sampleFile() })
    await post('/api/review', { itemType: 'concept', itemId: 'concept.cooked_rice', lang: 'id', rating: 4 })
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

describe('複習', () => {
  it('更新進度檔', async () => {
    await post('/api/import', { file: await sampleFile() })
    const res = await post('/api/review', { itemType: 'concept', itemId: 'concept.cooked_rice', lang: 'id', rating: 4 })
    expect(res.json.repetitions).toBe(1)
    expect(await vault.loadProgress()).toHaveLength(1)
  })

  it('同一個概念在不同語言的進度分開記', async () => {
    await post('/api/import', { file: await sampleFile() })
    await post('/api/review', { itemType: 'concept', itemId: 'concept.cooked_rice', lang: 'id', rating: 4 })
    await post('/api/review', { itemType: 'concept', itemId: 'concept.cooked_rice', lang: 'en', rating: 1 })
    const states = await vault.loadProgress()
    expect(states.map((s) => [s.lang, s.repetitions])).toEqual([
      ['en', 0],
      ['id', 1],
    ])
  })

  it('不存在的項目、或該語言沒有詞的概念回 404', async () => {
    await post('/api/import', { file: await sampleFile() })
    expect((await post('/api/review', { itemType: 'concept', itemId: 'nope', lang: 'id', rating: 4 })).status).toBe(404)
    expect((await post('/api/review', { itemType: 'concept', itemId: 'concept.rice', lang: 'id', rating: 4 })).status).toBe(404)
    expect((await post('/api/review', { itemType: 'concept', itemId: 'concept.water', rating: 4 })).status).toBe(400)
  })
})
