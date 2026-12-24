import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readLibrary } from '../server/contentLibrary.ts'
import { checkReferences, parseExchangeFile } from '../shared/exchange.ts'
import { emptyContent } from '../shared/model.ts'
import { formKey, unregisteredIds } from '../shared/placeholders.ts'
import { packBuilder } from '../shared/packLibrary.ts'

/**
 * content/ 裡的每個內容包都必須能直接匯入。
 * 語言課程（languages/<lang>/course.json）的練習指向故事的集，匯入時會連同 stories/ 一起帶上，這裡也一樣。
 * 內建擴充包（library/ 加 packs/）組成一包之後再檢查。
 */
describe('content/ 內容包', async () => {
  const files = (await readdir('content', { recursive: true })).filter((f) => f.endsWith('.json') && !/^(library|packs)\//.test(f)).sort()
  const read = async (file: string) => JSON.parse(await readFile(path.join('content', file), 'utf8'))
  const stories = (await Promise.all(files.filter((f) => f.startsWith('stories')).map(read))).flatMap((f) => f.stories ?? [])

  it.each(files)('%s 通過驗證與參照檢查', async (file) => {
    const raw = await read(file)
    const withStories = file.startsWith('languages') ? { ...raw, stories: [...(raw.stories ?? []), ...stories] } : raw
    const parsed = parseExchangeFile(withStories)
    expect(parsed.ok ? [] : parsed.issues).toEqual([])
    if (parsed.ok) expect(checkReferences(parsed.value)).toEqual([])
  })

  const library = await readLibrary('content')
  it.each(library.packs.map((p) => p.id))('內建包 %s 可以單獨匯入', (id) => {
    const pack = library.packs.find((p) => p.id === id)!
    const { data } = packBuilder(library, emptyContent(), 'zh-Hant')(pack)
    const parsed = parseExchangeFile(data)
    expect(parsed.ok ? [] : parsed.issues).toEqual([])
    if (parsed.ok) expect(checkReferences(parsed.value)).toEqual([])
    expect(data.senses.filter((s) => pack.senses.includes(s.id)).every((s) => s.tags.includes(pack.tag))).toBe(true)
  })

  it('字庫裡一個拼法只有一個詞，標籤不寫死在卡上', () => {
    const outside = unregisteredIds(library.content)
    const forms = library.content.lexemes.filter((l) => !outside.has(l.id)).map((l) => `${l.lang}:${formKey(l.form)}`)
    expect(forms.filter((f, i) => forms.indexOf(f) !== i)).toEqual([])
    const tags = new Set(library.packs.map((p) => p.tag))
    expect(library.content.senses.filter((s) => s.tags.some((t) => tags.has(t)))).toEqual([])
  })
})
