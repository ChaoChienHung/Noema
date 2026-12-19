import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Vault } from '../server/vault.ts'

const TS = '2026-12-14T00:00:00.000Z'
let dir: string
let vault: Vault

const lexemeFile = (id: string) =>
  JSON.stringify(
    { lexeme: { id, lang: 'en', form: id, tags: [], createdAt: TS, updatedAt: TS }, senses: [{ id: `${id}.s`, lexemeId: id }] },
    null,
    2,
  )

async function waitFor(check: () => Promise<boolean>, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return true
    await new Promise((r) => setTimeout(r, 25))
  }
  return false
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-cache-'))
  vault = new Vault(dir, { cache: true })
  await vault.init()
})

afterEach(async () => {
  vault.close()
  await rm(dir, { recursive: true, force: true })
})

describe('Vault 記憶體快取', () => {
  it('預設不快取；開啟後 caching 為 true', () => {
    expect(new Vault(dir).caching).toBe(false)
    expect(vault.caching).toBe(true)
  })

  it('自己寫入後馬上讀得到；回傳的是複本，改它不會汙染快取', async () => {
    const content = await vault.loadContent()
    expect(content.lexemes).toHaveLength(0)
    content.lexemes.push({ id: 'l.apple', lang: 'en', form: 'apple', tags: [], createdAt: TS, updatedAt: TS })
    content.senses.push({ id: 's.apple', lexemeId: 'l.apple', tags: [], examples: [], source: 'manual' })
    expect((await vault.loadContent()).lexemes).toHaveLength(0)

    await vault.saveContent(content)
    const again = await vault.loadContent()
    expect(again.lexemes.map((l) => l.id)).toEqual(['l.apple'])
    again.lexemes.length = 0
    expect((await vault.loadContent()).lexemes).toHaveLength(1)
  })

  it('外部改動（例：git pull、手動編輯）由監看偵測，下一次讀取就看得到', async () => {
    expect((await vault.loadContent()).lexemes).toHaveLength(0)
    await mkdir(path.join(dir, 'lexemes', 'en'), { recursive: true })
    await writeFile(path.join(dir, 'lexemes', 'en', 'l.pear.json'), lexemeFile('l.pear'))
    const seen = await waitFor(async () => (await vault.loadContent()).lexemes.some((l) => l.id === 'l.pear'))
    expect(seen).toBe(true)
  })

  it('逐檔快取：外部改了已經讀過的檔，只要監看回報就讀到新內容', async () => {
    await mkdir(path.join(dir, 'lexemes', 'en'), { recursive: true })
    const file = path.join(dir, 'lexemes', 'en', 'l.pear.json')
    await writeFile(file, lexemeFile('l.pear'))
    expect(await waitFor(async () => (await vault.loadContent()).lexemes.some((l) => l.id === 'l.pear'))).toBe(true)
    await writeFile(file, lexemeFile('l.pear').replace('"form": "l.pear"', '"form": "pear"'))
    expect(await waitFor(async () => (await vault.loadContent()).lexemes.find((l) => l.id === 'l.pear')?.form === 'pear')).toBe(true)
  })

  it('逐檔快取：存檔改的、刪的檔，下一次讀取立刻反映（不等監看事件）', async () => {
    const content = await vault.loadContent()
    for (const id of ['l.a', 'l.b']) {
      content.lexemes.push({ id, lang: 'en', form: id, tags: [], createdAt: TS, updatedAt: TS })
      content.senses.push({ id: `${id}.s`, lexemeId: id, tags: [], examples: [], source: 'manual' })
    }
    await vault.saveContent(content)
    const loaded = await vault.loadContent()
    loaded.lexemes = loaded.lexemes.filter((l) => l.id !== 'l.b')
    loaded.senses = loaded.senses.filter((s) => s.lexemeId !== 'l.b')
    loaded.lexemes[0].form = 'apple'
    await vault.saveContent(loaded)
    const again = await vault.loadContent()
    expect(again.lexemes.map((l) => [l.id, l.form])).toEqual([['l.a', 'apple']])
  })

  it('invalidate() 讓下一次讀取重讀磁碟', async () => {
    await vault.loadProgress()
    vault.close() // 停止監看：之後的外部改動只能靠 invalidate
    await mkdir(path.join(dir, 'progress'), { recursive: true })
    await writeFile(
      path.join(dir, 'progress', 'review-states.json'),
      JSON.stringify([{ itemType: 'question', itemId: 'q.1', easeFactor: 2.5, intervalDays: 1, repetitions: 1, dueDate: '2026-12-15' }]),
    )
    vault.invalidate()
    expect(await vault.loadProgress()).toHaveLength(1)
  })
})
