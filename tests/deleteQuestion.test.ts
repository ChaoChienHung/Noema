import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'

describe('刪除題目', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  const post = (url: string, body: unknown) =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-delq-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
    const res = await post('/api/import', {
      file: {
        format: 'noema',
        version: 2,
        questions: [
          { id: 'q1', type: 'fill_in_blank', lang: 'id', prompt: 'Rumah itu {{besar}}.', source: 'manual' },
          { id: 'q2', type: 'transform', lang: 'id', prompt: 'Saya makan.', answer: 'Saya tidak makan.', source: 'manual' },
        ],
      },
    })
    expect(res.status).toBe(200)
    await post('/api/review', { itemType: 'question', itemId: 'q1', grade: 3 })
    await post('/api/review', { itemType: 'question', itemId: 'q2', grade: 3 })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('dryRun 只回傳影響，不寫入', async () => {
    const res = await post('/api/questions/delete', { questionIds: ['q1'], dryRun: true })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { impact: Record<string, unknown> }
    expect(body.impact).toMatchObject({ questionIds: ['q1'], reviewStates: 1 })
    expect((await vault.loadContent()).questions).toHaveLength(2)
  })

  it('刪掉題目：題目檔與進度一起刪，其他題目保留', async () => {
    expect((await post('/api/questions/delete', { questionIds: ['q1'] })).status).toBe(200)
    expect((await vault.loadContent()).questions.map((q) => q.id)).toEqual(['q2'])
    expect(await readdir(path.join(dir, 'questions'))).toEqual(['q2.json'])
    expect((await vault.loadProgress()).map((s) => s.itemId)).toEqual(['q2'])
  })

  it('有找不到的 ID 整批不刪', async () => {
    expect((await post('/api/questions/delete', { questionIds: ['q1', 'none'] })).status).toBe(404)
    expect((await vault.loadContent()).questions).toHaveLength(2)
  })
})
