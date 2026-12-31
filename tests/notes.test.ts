import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import type { Note } from '../shared/model.ts'
import { markdownPreview, titleFromContent } from '../shared/notes.ts'

let dir: string
let vault: Vault
let app: ReturnType<typeof createApp>

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-notes-'))
  vault = new Vault(dir)
  await vault.init()
  app = createApp(vault)
})

afterEach(async () => {
  vault.close()
  await rm(dir, { recursive: true, force: true })
})

describe('個人筆記 API 與 SQLite 持久化', () => {
  it('支援建立、列出（置頂優先）、更新、刪除，且不進內容匯出', async () => {
    const req = (url: string, init?: RequestInit) => app.request(url, init)
    const json = (method: string, url: string, body: unknown) =>
      req(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

    // 空標題拒絕
    expect((await json('POST', '/api/notes', { title: '   ', content: 'x' })).status).toBe(400)

    const r1 = await json('POST', '/api/notes', { title: '第一篇', content: '## 重點\n- A', pinned: false })
    expect(r1.status).toBe(201)
    const n1 = (await r1.json()) as Note

    const r2 = await json('POST', '/api/notes', { title: '第二篇', content: '置頂筆記', pinned: true })
    expect(r2.status).toBe(201)
    const n2 = (await r2.json()) as Note

    const listed = (await (await req('/api/notes')).json()) as Note[]
    expect(listed.map((n) => n.id)).toEqual([n2.id, n1.id])

    // 更新內容與置頂狀態
    const upd = await json('PUT', `/api/notes/${n1.id}`, { title: '第一篇（已改）', pinned: true })
    expect(upd.status).toBe(200)
    expect(((await upd.json()) as Note).title).toBe('第一篇（已改）')

    // 個人筆記不進入內容匯出檔
    const exported = await (await req('/api/export')).json()
    expect(JSON.stringify(exported)).not.toContain('第一篇')

    // 重開資料庫後仍保留
    vault.close()
    const reopened = new Vault(dir)
    await reopened.init()
    expect((await reopened.loadNotes()).map((n) => n.title)).toContain('第一篇（已改）')
    reopened.close()

    // 刪除與 404
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
    expect((await req(`/api/notes/${n2.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await req(`/api/notes/${n2.id}`, { method: 'DELETE' })).status).toBe(404)
    expect((await json('PUT', '/api/notes/note.missing', { title: 'x' })).status).toBe(404)
  })
})

describe('筆記摘要預覽', () => {
  it('去掉 Markdown 符號產出乾淨單行預覽並截斷超長文字', () => {
    expect(markdownPreview('## 標題\n- **粗體** [連結](https://a.com)\n`code`')).toBe('標題 粗體 連結 code')
    expect(markdownPreview('a'.repeat(150), 20)).toBe(`${'a'.repeat(20)}…`)
  })
})

describe('沒填標題', () => {
  it('用內容第一行有字的當標題，去掉 Markdown 符號', () => {
    expect(titleFromContent('\n---\n## 易混詞 **整理**\n內文')).toBe('易混詞 整理')
    expect(titleFromContent('```js\ncode()\n```')).toBe('code()')
    expect(titleFromContent('  \n ')).toBe('')
    expect(titleFromContent('字'.repeat(300)).length).toBeLessThanOrEqual(61)
  })
})
