import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { Vault } from '../server/vault.ts'
import { mergeSenses, type SenseMergeResult } from '../shared/mergeSenses.ts'
import { emptyContent, type ContentData, type Sense } from '../shared/model.ts'
import { senseIdsOf, senseLinks } from '../shared/questionLinks.ts'

const TS = '2026-12-10T00:00:00.000Z'
const lex = (id: string, lang: string, form: string) => ({ id, lang, form, tags: [], createdAt: TS, updatedAt: TS })
const sense = (id: string, lexemeId: string, extra: Partial<Sense> = {}): Sense => ({
  id,
  lexemeId,
  examples: [],
  tags: [],
  source: 'manual',
  ...extra,
})

function fixture(): ContentData {
  return {
    ...emptyContent(),
    lexemes: [lex('l.en.light', 'en', 'light'), lex('l.en.bright', 'en', 'bright'), lex('l.zh.liang', 'zh-Hant', '亮'), lex('l.en.dark', 'en', 'dark')],
    senses: [
      // 留下的意思：有定義、一個讀音、一個中文定義
      sense('s.light.1', 'l.en.light', {
        definition: 'having a lot of light',
        definitionTranslations: { 'zh-Hant': '明亮的' },
        collocations: ['light room'],
        examples: [{ text: 'The room is light.', translations: { 'zh-Hant': '房間很亮。' } }],
        tags: ['A'],
      }),
      // 拿掉的意思：定義衝突（不覆蓋），補上空的欄位與新語言
      sense('s.light.2', 'l.en.light', {
        definition: 'pale in colour',
        definitionTranslations: { 'zh-Hant': '淺色的', ko: '밝은' },
        note: 'often of rooms',
        partOfSpeech: 'adjective',
        register: 'neutral',
        collocations: ['light room', 'light blue'],
        examples: [
          { text: 'The room is light.', translations: { 'zh-Hant': '不該蓋過', ko: '방이 밝다.' } },
          { text: 'Light blue suits you.' },
        ],
        tags: ['B', 'A'],
      }),
      sense('s.light.3', 'l.en.light'),
      sense('s.bright', 'l.en.bright'),
      sense('s.liang', 'l.zh.liang'),
      sense('s.dark', 'l.en.dark'),
    ],
    relations: [
      { from: 's.bright', type: 'synonym', to: 's.light.1' },
      // 改指後和上一條重複
      { from: 's.bright', type: 'synonym', to: 's.light.2' },
      // 改指後變成自己連自己
      { from: 's.light.1', type: 'contrast', to: 's.light.2' },
      { from: 's.light.2', type: 'synonym', to: 's.liang' },
      { from: 's.dark', type: 'antonym', to: 's.light.2' },
    ],
    questions: [
      { id: 'q1', type: 'fill_in_blank', lang: 'en', prompt: 'A {{light}} room.', links: senseLinks(['s.light.1', 's.light.2']), source: 'manual', tags: [] },
      { id: 'q2', type: 'fill_in_blank', lang: 'en', prompt: '{{Light}} blue.', links: senseLinks(['s.light.2', 's.dark']), source: 'manual', tags: [] },
    ] as ContentData['questions'],
    passages: [{ id: 'p1', lang: 'en', title: 'Rooms', body: 'A light room.', senseIds: ['s.light.2'], tags: [] }],
  }
}

const state = (itemId: string) => ({ itemType: 'sense' as const, itemId, due: '2026-12-20', interval: 1, ease: 2.5, reps: 1, lapses: 0 }) as never

describe('合併同一個詞的兩個意思（shared/mergeSenses.ts）', () => {
  const run = () => {
    const result = mergeSenses(fixture(), [state('s.light.1'), state('s.light.2'), state('s.dark')], [], [], 's.light.2', 's.light.1', TS)
    if (typeof result === 'string') throw new Error(result)
    return result as SenseMergeResult
  }

  it('留下的意思保留自己的單值欄位，空的才補上', () => {
    const { content, impact } = run()
    const kept = content.senses.find((s) => s.id === 's.light.1')!
    expect(kept.definition).toBe('having a lot of light')
    expect(kept.definitionTranslations).toEqual({ 'zh-Hant': '明亮的', ko: '밝은' })
    expect(kept.note).toBe('often of rooms')
    expect(kept.partOfSpeech).toBe('adjective')
    expect(kept.register).toBe('neutral')
    expect(kept.pronunciation).toBeUndefined()
    expect(impact.filled.sort()).toEqual(['definitionTranslations.ko', 'note', 'partOfSpeech', 'register'])
    expect(content.senses.some((s) => s.id === 's.light.2')).toBe(false)
  })

  it('搭配詞、例句、標籤合併並去重（同一句例句只補缺的翻譯語言）', () => {
    const { content, impact } = run()
    const kept = content.senses.find((s) => s.id === 's.light.1')!
    expect(kept.collocations).toEqual(['light room', 'light blue'])
    expect(kept.examples).toEqual([
      { text: 'The room is light.', translations: { 'zh-Hant': '房間很亮。', ko: '방이 밝다.' } },
      { text: 'Light blue suits you.' },
    ])
    expect(kept.tags).toEqual(['A', 'B'])
    expect(impact).toMatchObject({ collocations: 1, examples: 1, tags: 1 })
  })

  it('關係改指向留下的意思：去重、不出現自己連自己', () => {
    const { content, impact } = run()
    const keys = content.relations.map((r) => `${r.from}:${r.type}:${r.to}`).sort()
    expect(keys).toEqual(['s.bright:synonym:s.light.1', 's.dark:antonym:s.light.1', 's.liang:synonym:s.light.1'])
    expect(content.relations.every((r) => r.from !== r.to && r.from <= r.to)).toBe(true)
    // 留下的意思原本有 2 條（bright、自連的 contrast），之後 3 條
    expect(impact.relations).toBe(1)
  })

  it('題目與文章的參照改指向留下的意思（不重複），拿掉的進度刪掉、留下的不動', () => {
    const { content, progress, impact } = run()
    expect(content.questions.map(senseIdsOf)).toEqual([['s.light.1'], ['s.light.1', 's.dark']])
    expect(content.passages[0].senseIds).toEqual(['s.light.1'])
    expect(progress.map((s) => s.itemId)).toEqual(['s.light.1', 's.dark'])
    expect(impact).toMatchObject({ questions: 2, passages: 1, reviewStates: 1 })
  })

  it('不同詞、同一個意思、找不到都拒絕', () => {
    expect(mergeSenses(fixture(), [], [], [], 's.light.2', 's.bright')).toBe('lexeme')
    expect(mergeSenses(fixture(), [], [], [], 's.light.2', 's.light.2')).toBe('same')
    expect(mergeSenses(fixture(), [], [], [], 's.none', 's.light.1')).toBe('missing')
  })

  it('指向拿掉的意思的檢查建議刪掉，其他保留', () => {
    const report = {
      lexemeId: 'l.en.light',
      checkedAt: TS,
      findings: [
        { senseId: 's.light.2', field: 'definition' as const, reason: 'x', confidence: 'medium' as const },
        { senseId: 's.light.1', field: 'note' as const, reason: 'y', confidence: 'medium' as const },
      ],
    }
    const result = mergeSenses(fixture(), [], [], [report], 's.light.2', 's.light.1') as SenseMergeResult
    expect(result.report?.findings.map((f) => f.reason)).toEqual(['y'])
    expect(result.impact.findings).toBe(1)
    const none = mergeSenses(fixture(), [], [], [{ ...report, findings: [report.findings[0]] }], 's.light.2', 's.light.1') as SenseMergeResult
    expect(none.report).toBeNull()
    expect((mergeSenses(fixture(), [], [], [], 's.light.2', 's.light.1') as SenseMergeResult).report).toBeUndefined()
  })
})

describe('/api/senses/merge', () => {
  let dir: string
  let vault: Vault
  let app: ReturnType<typeof createApp>
  const post = (url: string, body: unknown) =>
    app.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'noema-merge-sense-'))
    vault = new Vault(dir)
    await vault.init()
    app = createApp(vault)
    const { lexemes, senses, relations, questions, passages } = fixture()
    const res = await post('/api/import', { file: { format: 'noema', version: 2, lexemes, senses, relations, questions, passages } })
    expect(res.status).toBe(200)
    await post('/api/review', { itemType: 'sense', itemId: 's.light.1', grade: 3 })
    await post('/api/review', { itemType: 'sense', itemId: 's.light.2', grade: 3 })
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('dryRun 只回傳影響，不寫入', async () => {
    const res = await post('/api/senses/merge', { sourceId: 's.light.2', targetId: 's.light.1', dryRun: true })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { impact: Record<string, unknown> }
    expect(body.impact).toMatchObject({ form: 'light', questions: 2, passages: 1, reviewStates: 1 })
    expect((await vault.loadContent()).senses.some((s) => s.id === 's.light.2')).toBe(true)
    expect(await vault.loadProgress()).toHaveLength(2)
  })

  it('確認後寫入：拿掉的意思消失、關係與參照改指、進度只留下留下的', async () => {
    const before = (await vault.loadProgress()).find((s) => s.itemId === 's.light.1')
    expect((await post('/api/senses/merge', { sourceId: 's.light.2', targetId: 's.light.1' })).status).toBe(200)
    const content = await vault.loadContent()
    expect(content.senses.map((s) => s.id).filter((id) => id.startsWith('s.light')).sort()).toEqual(['s.light.1', 's.light.3'])
    expect(content.relations.some((r) => r.from === 's.light.2' || r.to === 's.light.2')).toBe(false)
    expect(content.questions.flatMap(senseIdsOf)).not.toContain('s.light.2')
    const progress = await vault.loadProgress()
    expect(progress.map((s) => s.itemId)).toEqual(['s.light.1'])
    expect(progress[0]).toEqual(before)
  })

  it('不同詞的意思回 400，找不到回 404', async () => {
    expect((await post('/api/senses/merge', { sourceId: 's.light.2', targetId: 's.bright' })).status).toBe(400)
    expect((await post('/api/senses/merge', { sourceId: 's.none', targetId: 's.light.1' })).status).toBe(404)
  })
})

describe('合併後的欄位順序', () => {
  it('補上的欄位照 schema 順序排，不排到最後', () => {
    const result = mergeSenses(fixture(), [], [], [], 's.light.2', 's.light.1', TS) as SenseMergeResult
    const kept = result.content.senses.find((s) => s.id === 's.light.1')!
    expect(Object.keys(kept)).toEqual([
      'id',
      'lexemeId',
      'definition',
      'definitionTranslations',
      'note',
      'partOfSpeech',
      'register',
      'collocations',
      'examples',
      'tags',
      'source',
    ])
  })
})
