import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { parseExchangeFile, type MergeRemap } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { SYNC_VERSION, type ReviewLogEntry, type ReviewState, type SyncBatch } from '../shared/model.ts'
import { applyBatch, buildBatch, localOnly, mergeState, mergeWords, remapOp, selfContained, withPendingReviews, type OfflineOp } from '../shared/offlineSync.ts'
import { placeholderIds } from '../shared/placeholders.ts'

const parse = (raw: object) => {
  const parsed = parseExchangeFile({ format: 'noema', version: 3, ...raw })
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return parsed.value
}
const word = (id: string, form: string, definition?: string, relations: object[] = []) =>
  parse({
    lexemes: [{ id: `l.${id}`, lang: 'en', form }],
    senses: [{ id: `s.${id}`, lexemeId: `l.${id}`, ...(definition ? { definition } : {}) }],
    relations,
  })
const synonym = (from: string, to: string) => ({ from, type: 'synonym', to })
const state = (itemId: string, day: number, due: string, extra: Partial<ReviewState> = {}): ReviewState => ({
  itemType: 'sense', itemId, stability: day, difficulty: 5, intervalDays: 3, reps: day, dueDate: due,
  lastReviewedAt: `2026-12-${String(day).padStart(2, '0')}T08:00:00.000Z`, ...extra,
})
const fresh = (itemId: string): ReviewState => ({ itemType: 'sense', itemId, intervalDays: 0, reps: 0, dueDate: '2026-12-01' })
const entry = (itemId: string, date = '2026-12-20') => ({ date, itemType: 'sense' as const, itemId, grade: 3, firstReview: true })

describe('兩邊的複習進度合併', () => {
  const before = state('a', 1, '2026-12-10')
  const phone = state('a', 20, '2027-01-10')

  it('只有手機複習過用手機的；封存與說的熟練度一律用電腦的', () => {
    expect(mergeState(before, { before, after: phone })).toEqual(phone)
    expect(mergeState({ ...before, archived: true, speaking: 2 }, { before, after: { ...phone, speaking: 5 } })).toEqual({ ...phone, archived: true, speaking: 2 })
    expect(mergeState(undefined, { before: null, after: phone })).toEqual(phone)
    expect(mergeState(fresh('a'), { before: null, after: phone })).toEqual(phone)
  })

  it('兩邊都複習過用較近的複習日，記憶資料整組拿；同一天用較晚複習的', () => {
    const near = state('a', 18, '2027-01-02')
    const far = state('a', 21, '2027-02-02')
    expect(mergeState(near, { before, after: phone })).toEqual(near)
    expect(mergeState(far, { before, after: phone })).toEqual(phone)
    expect(mergeState(state('a', 19, '2027-01-10'), { before, after: phone })).toEqual(phone)
    expect(mergeState(state('a', 21, '2027-01-10'), { before, after: phone }).reps).toBe(21)
  })

  it('電腦把熟練度歸零算電腦改過；只開始、沒複習過的不蓋掉電腦的進度', () => {
    expect(mergeState({ ...fresh('a'), dueDate: '2026-12-20' }, { before, after: phone }).reps).toBe(0)
    expect(mergeState(before, { before: null, after: fresh('a') })).toEqual(before)
  })
})

describe('離線新增的單字合併', () => {
  const vault = word('big', 'big', 'large')

  it('同拼法的詞加成新的意思；定義相同就用原本的，並回報 id 對照', () => {
    const other = mergeWords(vault, [word('p', 'Big', 'important')])
    if (!other.ok) throw new Error('failed')
    expect(other.content.lexemes).toHaveLength(1)
    expect(other.content.senses.map((s) => s.lexemeId)).toEqual(['l.big', 'l.big'])
    const same = mergeWords(vault, [word('p', 'big', 'large')])
    if (!same.ok) throw new Error('failed')
    expect(same.content.senses).toHaveLength(1)
    expect(same.remap).toEqual({ lexemes: { 'l.p': 'l.big' }, senses: { 's.p': 's.big' } })
  })

  it('前一次新增的詞併走時，後一次加在它底下的意思跟著過去', () => {
    const second = parse({ lexemes: [{ id: 'l.p', lang: 'en', form: 'big' }], senses: [{ id: 's.q', lexemeId: 'l.p', definition: 'generous' }] })
    const merged = mergeWords(vault, [word('p', 'big', 'important'), second])
    if (!merged.ok) throw new Error('failed')
    expect(merged.content.lexemes.map((l) => l.id)).toEqual(['l.big'])
    expect(merged.content.senses).toHaveLength(3)
  })

  it('連到已刪除的卡：略過關係、單字照樣新增；只補缺的詞源', () => {
    const merged = mergeWords(vault, [word('huge', 'huge', 'very large', [synonym('s.huge', 's.gone'), synonym('s.huge', 's.big')])])
    if (!merged.ok) throw new Error('failed')
    expect(merged.content.relations).toHaveLength(1)
    const file = parse({ lexemes: [{ id: 'l.big', lang: 'en', form: 'big', etymology: 'phone' }] })
    const filled = mergeWords(vault, [file])
    expect(filled.ok && filled.content.lexemes[0].etymology).toBe('phone')
    const kept = mergeWords({ ...vault, lexemes: [{ ...vault.lexemes[0], etymology: 'computer' }] }, [file])
    expect(kept.ok && kept.content.lexemes[0].etymology).toBe('computer')
  })

  it('連到未註冊的詞：檔案自帶那個詞，電腦已經註冊它時接到那張卡', () => {
    const p = placeholderIds('en', 'large')
    const local = parse({
      ...vault,
      lexemes: [...vault.lexemes, { id: p.lexemeId, lang: 'en', form: 'large' }],
      senses: [...vault.senses, { id: p.senseId, lexemeId: p.lexemeId }],
      relations: [synonym('s.big', p.senseId)],
    })
    const file = selfContained(new ContentGraph(local), word('huge', 'huge', 'very large', [synonym('s.huge', p.senseId)]))
    expect(file.senses.map((s) => s.id)).toContain(p.senseId)
    const computer = mergeWords(vault, [word('large', 'large', 'big in size')])
    if (!computer.ok) throw new Error('failed')
    const merged = mergeWords(computer.content, [file])
    if (!merged.ok) throw new Error('failed')
    expect(merged.content.relations).toEqual([expect.objectContaining({ from: 's.huge', to: 's.large' })])
  })
})

it('一批裡同一張卡只留最早的之前與最後的之後；試算畫面套用全部；改指後面的紀錄', () => {
  const [a, b, c] = [fresh('s.p'), state('s.p', 2, '2026-12-05'), state('s.p', 5, '2026-12-15')]
  const ops: OfflineOp[] = [
    { kind: 'review', states: [{ before: a, after: b }], log: entry('s.p') },
    { kind: 'review', states: [{ before: b, after: c }], log: { ...entry('s.p'), grade: 1, firstReview: false } },
  ]
  expect(buildBatch('x', ops).states).toEqual([{ before: a, after: c }])
  const view = withPendingReviews({ progress: [a], answers: [], log: [] }, ops)
  expect(view.progress).toEqual([c])
  expect(view.answers).toEqual([{ itemType: 'sense', itemId: 's.p', attempts: 2, wrong: 1, last: '2026-12-20' }])
  const remap = { lexemes: { 'l.p': 'l.big' }, senses: { 's.p': 's.big' } }
  expect(remapOp(ops[0], remap)).toMatchObject({ states: [{ before: { itemId: 's.big' }, after: { itemId: 's.big' } }], log: { itemId: 's.big' } })
  expect(remapOp({ kind: 'word', file: word('p', 'big', 'x', [synonym('s.p', 's.z')]) }, remap)).toMatchObject({ file: { lexemes: [{ id: 'l.big' }], senses: [{ lexemeId: 'l.big' }] } })
})

type SyncReply = { remap: MergeRemap; progress: ReviewState[]; log: ReviewLogEntry[]; contentHash: string; content?: unknown }

describe('POST /api/sync', () => {
  let root: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'noema-sync-'))
    vault = new Vault(root)
    await vault.init()
    await vault.saveContent(word('big', 'big', 'large'))
    app = createApp(vault)
  })
  afterEach(async () => {
    vault.close()
    await rm(root, { recursive: true, force: true })
  })
  const post = async (body: object) => {
    const res = await app.request('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: SYNC_VERSION, ...body }) })
    return { status: res.status, body: (await res.json()) as SyncReply }
  }
  const batch = (extra: Partial<SyncBatch> = {}): SyncBatch => ({ id: randomUUID(), words: [], states: [], log: [], ...extra })

  it('重送同一批只套用一次，第二次回傳相同的對照；內容沒變就不附內容', async () => {
    const b = batch({
      words: [word('p', 'big', 'large')],
      states: [{ before: null, after: state('s.p', 20, '2027-01-01') }],
      log: [entry('s.p')],
    })
    const first = await post({ batch: b })
    expect(first.status).toBe(200)
    expect(first.body.remap.senses).toEqual({ 's.p': 's.big' })
    expect(first.body.progress).toEqual([state('s.big', 20, '2027-01-01')])
    const again = await post({ batch: b, contentHash: first.body.contentHash })
    expect(again.body.remap).toEqual(first.body.remap)
    expect(again.body.log).toHaveLength(1)
    expect(again.body.content).toBeUndefined()
  })

  it('電腦上已刪除的卡：不加回進度，仍留複習紀錄；第一次複習的標記以電腦的紀錄為準', async () => {
    await vault.appendReviewLog(entry('s.big', '2026-12-01'))
    const res = await post({ batch: batch({ states: [{ before: null, after: state('s.gone', 20, '2027-01-01') }], log: [entry('s.gone'), entry('s.big')] }) })
    expect(res.body.progress).toEqual([])
    expect(res.body.log.map((l) => l.firstReview)).toEqual([true, true, false])
  })

  it('有一步失敗就全部不寫入，同一批之後還能重送；版本不同回 409', async () => {
    const bad = batch({ words: [word('new', 'new', 'x'), { format: 'other' }], log: [entry('s.big')] })
    expect((await post({ batch: bad })).status).toBe(400)
    const invalid = { content: { ...word('q', 'q', 'q'), lexemes: [] }, progress: [], log: [entry('s.big')], remap: { lexemes: {}, senses: {} } }
    await expect(vault.saveSyncBatch(bad.id, invalid)).rejects.toThrow()
    expect(await vault.loadReviewLog()).toEqual([])
    expect(await vault.loadSyncBatch(bad.id)).toBeUndefined()
    expect((await vault.loadContent()).senses).toHaveLength(1)
    expect((await post({ version: SYNC_VERSION + 1, batch: { future: true } })).status).toBe(409)
  })
})

describe('手機第一次和電腦同步', () => {
  const content = (...parts: ReturnType<typeof word>[]) => ({ ...parts[0], lexemes: parts.flatMap((p) => p.lexemes), senses: parts.flatMap((p) => p.senses), relations: parts.flatMap((p) => p.relations) })

  it('只送電腦沒有的單字與進度，電腦較新的內容不會被舊檔案蓋掉', () => {
    const mine = { content: content(word('a', 'apple', '舊的定義'), word('b', 'bear', '熊')), progress: [state('s.a', 1, '2026-12-10'), state('s.b', 2, '2026-12-11')] }
    const theirs = { content: word('a', 'apple', '新的定義'), progress: [state('s.a', 20, '2027-01-10')] }
    const { ops, blocked } = localOnly(mine, theirs)
    expect(blocked).toBe(0)
    const batch = buildBatch('x', ops)
    const result = applyBatch({ ...theirs, log: [] }, batch)
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.content!.senses.map((s) => s.definition).sort()).toEqual(['新的定義', '熊'].sort())
    expect(result.progress.find((s) => s.itemId === 's.a')).toEqual(theirs.progress[0])
    expect(result.progress.find((s) => s.itemId === 's.b')).toEqual(mine.progress[1])
    // 已經送過就沒有東西要再送
    expect(localOnly(mine, { content: result.content!, progress: result.progress }).ops).toEqual([])
  })

  it('題目等送不過去的內容只在手機時，回報有幾筆', () => {
    const questions = parse({ questions: [{ id: 'q.1', lang: 'en', type: 'mcq', prompt: 'x', options: ['a', 'b'], answer: 'a' }] })
    expect(localOnly({ content: questions, progress: [] }, { content: word('a', 'apple'), progress: [] }).blocked).toBe(1)
    expect(localOnly({ content: questions, progress: [] }, { content: questions, progress: [] }).blocked).toBe(0)
  })
})
