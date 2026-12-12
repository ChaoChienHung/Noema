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
    expect(res.json.report.added.concepts).toBe(4)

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

  it('依概念分檔儲存，詞與拆分放在概念檔裡', async () => {
    await post('/api/import', { file: await sampleFile() })
    expect((await readdir(path.join(dir, 'concepts'))).sort()).toEqual([
      'concept.big.json',
      'concept.rice.json',
      'concept.small.json',
      'concept.water.json',
    ])
    const rice = JSON.parse(await readFile(path.join(dir, 'concepts', 'concept.rice.json'), 'utf8'))
    expect(rice.lexemes).toHaveLength(7)
    expect(rice.splits).toHaveLength(2)
  })

  it('重複匯入相同內容不會改動檔案', async () => {
    const file = await sampleFile()
    await post('/api/import', { file })
    const target = path.join(dir, 'concepts', 'concept.rice.json')
    const before = (await stat(target)).mtimeMs
    await new Promise((r) => setTimeout(r, 20))
    const res = await post('/api/import', { file })
    expect(res.json.report.unchanged.concepts).toBe(4)
    expect((await stat(target)).mtimeMs).toBe(before)
  })

  it('驗證失敗或參照錯誤時不寫入任何檔案', async () => {
    const bad = await post('/api/import', { file: { format: 'noema', version: 1, concepts: [{ id: 'x' }] } })
    expect(bad.status).toBe(400)
    expect(bad.json.issues[0].path).toBe('concepts[0].gloss')

    const orphan = await post('/api/import', {
      file: { format: 'noema', version: 1, lexemes: [{ id: 'l1', conceptId: 'nope', lang: 'en', form: 'x' }] },
    })
    expect(orphan.status).toBe(400)
    expect(await readdir(dir)).toEqual(['vault.json'])
  })

  it('dryRun 只回報告不寫入', async () => {
    const res = await post('/api/import', { file: await sampleFile(), dryRun: true })
    expect(res.json.report.added.concepts).toBe(4)
    expect((await vault.loadContent()).concepts).toEqual([])
  })

  it('匯出內容不含進度；進度另外匯出', async () => {
    await post('/api/import', { file: await sampleFile() })
    await post('/api/review', { itemType: 'card', itemId: 'card.rice.zh-id', rating: 4 })
    const exported = await (await app.request('/api/export')).json()
    expect(JSON.stringify(exported)).not.toContain('easeFactor')
    const progress = (await (await app.request('/api/export/progress')).json()) as any
    expect(progress.reviewStates).toHaveLength(1)
  })

  it('Vault 裡手改壞的檔案會回報檔名與欄位', async () => {
    await post('/api/import', { file: await sampleFile() })
    const target = path.join(dir, 'concepts', 'concept.water.json')
    const json = JSON.parse(await readFile(target, 'utf8'))
    json.lexemes[0].lang = 'xx'
    await writeFile(target, JSON.stringify(json))
    const res = await app.request('/api/vault')
    expect(res.status).toBe(500)
    const body = (await res.json()) as any
    expect(body.issues[0].path).toBe('concepts/concept.water.json:lexemes[0].lang')
  })
})

describe('複習', () => {
  it('更新進度檔', async () => {
    await post('/api/import', { file: await sampleFile() })
    const res = await post('/api/review', { itemType: 'card', itemId: 'card.rice.zh-id', rating: 4 })
    expect(res.json.repetitions).toBe(1)
    expect(await vault.loadProgress()).toHaveLength(1)
  })

  it('不存在的項目回 404', async () => {
    const res = await post('/api/review', { itemType: 'card', itemId: 'nope', rating: 4 })
    expect(res.status).toBe(404)
  })
})
