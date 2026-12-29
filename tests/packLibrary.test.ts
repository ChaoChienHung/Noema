import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import type { ContentData, PackList, Sense } from '../shared/model.ts'
import { existingFor, fillResolutions, type PackSummary, type PackView } from '../shared/packLibrary.ts'
import { pickEverything, pickFromPack } from '../shared/packSelect.ts'
import { ContentGraph } from '../shared/graph.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

const TS = { createdAt: '2026-12-24T00:00:00.000Z', updatedAt: '2026-12-24T00:00:00.000Z' }
const zh = 'zh-Hant'
const lexeme = (form: string, id = `en.${form}`) => ({ id, lang: 'en', form, tags: [], ...TS })
const sense = (id: string, lexemeId: string, text: string, more: Partial<Sense> = {}): Sense =>
  ({ id, lexemeId, definitionTranslations: { [zh]: text }, examples: [], tags: [], source: 'ai', ...more })
const list = (id: string, tag: string, senses: string[]): PackList => ({ format: 'noema-pack', version: 1, id, label: { en: id }, lang: 'en', tag, senses })

const library = {
  lexemes: ['big', 'enormous', 'bank', 'money'].map((f) => lexeme(f)),
  senses: [
    sense('s.big', 'en.big', '大', { partOfSpeech: 'adjective', examples: [{ text: 'A big dog.' }] }),
    sense('s.enormous', 'en.enormous', '巨大'),
    sense('s.bank.0', 'en.bank', '銀行'), sense('s.bank.1', 'en.bank', '河岸'),
    sense('s.money', 'en.money', '錢'),
  ],
  relations: [
    { from: 's.big', type: 'synonym', to: 's.enormous' },
    { from: 's.bank.0', type: 'contrast', to: 's.money' },
  ],
  questions: [{ id: 'q.big', type: 'mcq', lang: 'en', prompt: 'x', options: ['big', 'bank'], answer: 'big', senseIds: ['s.big'], tags: [], source: 'ai' }],
}
const packs = [
  list('junior', '國中', ['s.big', 's.bank.0', 's.bank.1']),
  list('toefl', 'TOEFL', ['s.big', 's.enormous', 's.money']),
  list('river', '河', ['s.bank.1']),
]

let dir: string
let vault: Vault
let app: ReturnType<typeof createApp>
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'noema-library-'))
  mkdirSync(join(dir, 'content/library/en'), { recursive: true })
  mkdirSync(join(dir, 'content/packs'))
  writeFileSync(join(dir, 'content/library/en/all.json'), JSON.stringify(library))
  for (const p of packs) writeFileSync(join(dir, `content/packs/${p.id}.json`), JSON.stringify(p))
  vault = new Vault(join(dir, 'vault'))
  await vault.init()
  app = createApp(vault, { contentDir: join(dir, 'content') })
})
afterEach(() => {
  vault.close()
  rmSync(dir, { recursive: true, force: true })
})

const get = async <T>(url: string) => {
  const res = await app.request(url, { headers: { 'X-Noema-Lang': zh } })
  expect(res.status).toBe(200)
  return (await res.json()) as T
}
const post = async (url: string, body: object) => {
  const res = await app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  expect(res.status).toBe(200)
  return res
}
/** 刪除預覽裡，和擴充包原版不同的卡數 */
const packChanged = async (res: Response) => ((await res.json()) as { impact: { packChanged: number } }).impact.packChanged
const changed = async (senseId: string) => packChanged(await post('/api/senses/delete', { senseId, dryRun: true }))
const summary = async (id: string) => (await get<PackSummary[]>('/api/packs')).find((p) => p.id === id)!
const send = async (file: object, resolutions = {}) => {
  const res = await app.request('/api/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file, resolutions }),
  })
  expect(await res.clone().json()).not.toHaveProperty('issues')
  expect(res.status).toBe(200)
}
/** 和畫面一樣：只挑 senses，或全部加入 */
const add = async (id: string, senses?: string[]) => {
  const { data, fill } = await get<PackView>(`/api/packs/${id}`)
  const existing = existingFor(await vault.loadContent(), fill)
  const none = new Set<string>()
  await send(senses ? pickFromPack(data, { senses: new Set(senses), symbols: none, questions: none }, existing) : pickEverything(data, existing), fillResolutions(fill))
}
const own = (content: Partial<ContentData>) => send({ format: 'noema', version: 2, ...content })
const linked = async (senseId: string) => new ContentGraph(await vault.loadContent()).neighbors(senseId).map((n) => n.lexeme.form)

describe('內建擴充包', () => {
  it('同一張卡在兩包裡：加入第一包後，第二包就是已加入，Vault 只有一張，帶兩包的標籤', async () => {
    expect(await summary('toefl')).toMatchObject({ status: 'new', left: { words: 3, senses: 3, questions: 1 } })
    await add('junior')
    expect(await summary('junior')).toMatchObject({ status: 'added' })
    expect(await summary('toefl')).toMatchObject({ status: 'partial', left: { senses: 2, questions: 0 } })
    const { senses, questions } = await vault.loadContent()
    expect(senses.filter((s) => s.id === 's.big').map((s) => s.tags)).toEqual([['國中', 'TOEFL']])
    expect(questions[0].tags).toEqual(['國中', 'TOEFL'])
  })

  it('另一端不在這一包：先留拼法；之後加入時依字庫接到正確的意思，不用再確認', async () => {
    await add('toefl')
    const before = new ContentGraph(await vault.loadContent())
    expect(before.registeredForms('en', 'bank')).toEqual([])
    expect(await linked('s.money')).toEqual(['bank'])
    await add('junior')
    const graph = new ContentGraph(await vault.loadContent())
    expect(graph.neighbors('s.money').map((n) => n.sense.id)).toEqual(['s.bank.0'])
    expect(graph.content.lexemes.filter((l) => l.form === 'bank')).toHaveLength(1)
  })

  it('自己的卡只有一個意思：當成已加入，內容不變，關係與題目連到自己的卡', async () => {
    await own({ lexemes: [lexeme('Big', 'lex.mine')], senses: [sense('mine', 'lex.mine', '很大', { tags: ['我的'] })] })
    const { data, fill, twins } = await get<PackView>('/api/packs/toefl')
    expect(fill).toEqual([])
    expect(twins.mine.id).toBe('s.big')
    expect(senseIdsOf(data.questions[0])).toEqual(['mine'])
    await add('toefl')
    const content = await vault.loadContent()
    expect(content.senses.map((s) => s.id).sort()).toEqual(expect.arrayContaining(['mine', 's.enormous', 's.money']))
    expect(content.senses.some((s) => s.id === 's.big')).toBe(false)
    expect(content.senses.find((s) => s.id === 'mine')).toMatchObject({ definitionTranslations: { [zh]: '很大' }, tags: ['我的'] })
    expect(await linked('mine')).toEqual(['enormous'])
    expect(await summary('toefl')).toMatchObject({ status: 'added' })
  })

  it('仍要加入：字庫那張變成同一個詞的新意思，連同關係', async () => {
    await own({ lexemes: [lexeme('big', 'lex.mine')], senses: [sense('mine', 'lex.mine', '重要')] })
    await add('toefl')
    const { contextSenses: _, ...file } = (await get<PackView>('/api/packs/toefl?only=s.big')).data
    await send(pickEverything(file, existingFor(await vault.loadContent(), [])))
    const content = await vault.loadContent()
    expect(content.senses.filter((s) => s.lexemeId === 'lex.mine').map((s) => s.id).sort()).toEqual(['mine', 's.big'])
    expect(await linked('s.big')).toEqual(['enormous'])
    expect((await get<PackView>('/api/packs/toefl')).twins).toEqual({})
    expect((await app.request('/api/packs/toefl?only=s.bank.0')).status).toBe(404)
  })

  it('字庫有好幾個意思：自己只有「銀行」時，河岸不算已加入；定義相同的才算', async () => {
    await own({ lexemes: [lexeme('bank', 'lex.mine')], senses: [sense('mine', 'lex.mine', '銀行')] })
    expect(await summary('river')).toMatchObject({ status: 'new', left: { senses: 1 } })
    expect(await summary('junior')).toMatchObject({ status: 'partial', left: { senses: 2 } })
    await add('river')
    expect((await vault.loadContent()).senses.filter((s) => s.lexemeId === 'lex.mine').map((s) => s.id).sort()).toEqual(['mine', 's.bank.1'])
  })

  it('加入後改過的卡刪掉：擴充包裡仍是原版，重新加入也是原版，改過的內容與進度不留', async () => {
    await add('toefl')
    const card = (await vault.loadContent()).senses.find((s) => s.id === 's.big')!
    await send({ format: 'noema', version: 2, senses: [{ ...card, definitionTranslations: { [zh]: '我改過的' }, tags: ['我的'] }] }, { 'senses:s.big': 'incoming' })
    const inPack = async () => (await get<PackView>('/api/packs/toefl')).data.senses.find((s) => s.id === 's.big')!
    expect((await inPack()).definitionTranslations).toEqual({ [zh]: '我改過的' })
    await post('/api/progress/start', { items: [{ itemType: 'sense', itemId: 's.big' }] })
    expect(await vault.loadProgress()).toHaveLength(1)

    expect(await changed('s.big')).toBe(1)
    await post('/api/senses/delete', { senseId: 's.big' })
    expect(await vault.loadProgress()).toEqual([])
    expect((await inPack()).definitionTranslations).toEqual({ [zh]: '大' })
    await add('toefl', ['s.big'])
    expect((await vault.loadContent()).senses.find((s) => s.id === 's.big')).toMatchObject({ definitionTranslations: { [zh]: '大' }, tags: ['國中', 'TOEFL'] })
  })

  it('刪除前提醒：沒改過的包內卡、自己新增的卡不提醒；多加標籤要提醒；批次只算有不同的', async () => {
    await add('toefl')
    await own({ lexemes: [lexeme('mine', 'lex.mine')], senses: [sense('mine', 'lex.mine', '我的')] })
    expect(await changed('s.big')).toBe(0)
    expect(await changed('mine')).toBe(0)
    const card = (await vault.loadContent()).senses.find((s) => s.id === 's.big')!
    await send({ format: 'noema', version: 2, senses: [{ ...card, tags: [...card.tags, '我的'] }] }, { 'senses:s.big': 'incoming' })
    expect(await changed('s.big')).toBe(1)
    const res = await post('/api/senses/delete-many', { senseIds: ['s.big', 's.enormous', 'mine'], dryRun: true })
    expect(await packChanged(res)).toBe(1)
  })

  it('自己的卡沒有定義：不算已加入，加入時只補空的欄位', async () => {
    await own({ lexemes: [lexeme('big', 'lex.mine')], senses: [sense('mine', 'lex.mine', '', { definitionTranslations: {}, note: '我的筆記', partOfSpeech: 'noun', tags: ['我的'] })] })
    expect((await get<PackView>('/api/packs/toefl')).fill).toEqual(['mine'])
    expect(await summary('toefl')).toMatchObject({ status: 'new', left: { senses: 3 } })
    await add('toefl', ['mine'])
    const mine = (await vault.loadContent()).senses.find((s) => s.id === 'mine')
    expect(mine).toMatchObject({ definitionTranslations: { [zh]: '大' }, note: '我的筆記', partOfSpeech: 'noun', examples: [{ text: 'A big dog.' }], tags: ['我的'] })
    expect((await get<PackView>('/api/packs/toefl')).fill).toEqual([])
  })

  it('名單指到字庫沒有的卡、或 id 和檔名不同，會說出哪個檔；修好後不用重開', async () => {
    const file = join(dir, 'content/packs/river.json')
    writeFileSync(file, JSON.stringify(list('river', '河', ['s.nope'])))
    const res = await app.request('/api/packs')
    expect(res.status).toBe(500)
    expect(((await res.json()) as { error: string }).error).toContain('s.nope')
    writeFileSync(file, JSON.stringify(packs[2]))
    expect(await get<PackSummary[]>('/api/packs')).toHaveLength(3)
  })
})
