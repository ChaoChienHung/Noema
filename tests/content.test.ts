import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkReferences, parseExchangeFile } from '../shared/exchange.ts'

/** content/ 裡的每個內容包都必須能直接匯入。 */
describe('content/ 內容包', async () => {
  const files = (await readdir('content')).filter((f) => f.endsWith('.json'))

  it.each(files)('%s 通過驗證與參照檢查', async (file) => {
    const parsed = parseExchangeFile(JSON.parse(await readFile(path.join('content', file), 'utf8')))
    expect(parsed.ok ? [] : parsed.issues).toEqual([])
    if (parsed.ok) expect(checkReferences(parsed.value)).toEqual([])
  })
})
