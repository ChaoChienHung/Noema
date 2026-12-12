import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkReferences, parseExchangeFile } from '../shared/exchange.ts'

/**
 * content/ 裡的每個內容包都必須能直接匯入。
 * 語言課程（languages/<lang>/course.json）的練習指向故事的單元，匯入時會連同 stories/ 一起帶上，這裡也一樣。
 */
describe('content/ 內容包', async () => {
  const files = (await readdir('content', { recursive: true })).filter((f) => f.endsWith('.json')).sort()
  const read = async (file: string) => JSON.parse(await readFile(path.join('content', file), 'utf8'))
  const stories = (await Promise.all(files.filter((f) => f.startsWith('stories')).map(read))).flatMap((f) => f.stories ?? [])

  it.each(files)('%s 通過驗證與參照檢查', async (file) => {
    const raw = await read(file)
    const withStories = file.startsWith('languages') ? { ...raw, stories: [...(raw.stories ?? []), ...stories] } : raw
    const parsed = parseExchangeFile(withStories)
    expect(parsed.ok ? [] : parsed.issues).toEqual([])
    if (parsed.ok) expect(checkReferences(parsed.value)).toEqual([])
  })
})
