import { describe, expect, it } from 'vitest'
import { checkReferences, parseExchangeFile, parseProgressFile } from '../shared/exchange.ts'
import { emptyReport, migrateContentV1, migrateProgressV1 } from '../shared/migrate.ts'

const v1 = {
  format: 'noema',
  version: 1,
  concepts: [
    { id: 'c.cooked', gloss: 'cooked rice', tags: ['food'] },
    { id: 'c.rice', gloss: 'rice' },
    { id: 'c.big' },
    { id: 'c.small' },
    { id: 'c.large' },
  ],
  relations: [
    { from: 'c.cooked', type: 'is_a', to: 'c.rice' },
    { from: 'c.big', type: 'opposite_of', to: 'c.small' },
    { from: 'c.big', type: 'contrasts_with', to: 'c.large' },
    { from: 'c.cooked', type: 'relates_to', to: 'c.big' },
  ],
  lexemes: [
    { id: 'l.zh.fan', lang: 'zh-Hant', form: '飯' },
    { id: 'l.en.rice', lang: 'en', form: 'rice' },
    { id: 'l.id.nasi', lang: 'id', form: 'nasi' },
    { id: 'l.en.big', lang: 'en', form: 'big' },
    { id: 'l.zh.da', lang: 'zh-Hant', form: '大' },
    { id: 'l.en.small', lang: 'en', form: 'small' },
    { id: 'l.en.large', lang: 'en', form: 'large' },
  ],
  senses: [
    { id: 's.fan', lexemeId: 'l.zh.fan', conceptId: 'c.cooked' },
    { id: 's.rice', lexemeId: 'l.en.rice', conceptId: 'c.cooked' },
    { id: 's.nasi', lexemeId: 'l.id.nasi', conceptId: 'c.cooked' },
    { id: 's.big', lexemeId: 'l.en.big', conceptId: 'c.big' },
    { id: 's.da', lexemeId: 'l.zh.da', conceptId: 'c.big' },
    { id: 's.small', lexemeId: 'l.en.small', conceptId: 'c.small' },
    { id: 's.large', lexemeId: 'l.en.large', conceptId: 'c.large' },
  ],
  questions: [{ id: 'q1', type: 'fill_in_blank', lang: 'en', prompt: 'some {{rice}}', conceptIds: ['c.cooked', 'c.rice'], source: 'manual' }],
}

describe('v1 → v2 遷移', () => {
  it('同一個概念上的詞義兩兩互為 synonym（跨語言的就是翻譯）', () => {
    const { file } = migrateContentV1(structuredClone(v1))
    const relations = (file.relations as { from: string; type: string; to: string }[]).map((r) => `${r.from} ${r.type} ${r.to}`)
    expect(relations).toEqual(
      expect.arrayContaining(['s.fan synonym s.rice', 's.fan synonym s.nasi', 's.nasi synonym s.rice', 's.big synonym s.da']),
    )
  })

  it('opposite_of 與 contrasts_with 只連同語言；其他關係捨棄並計數', () => {
    const report = emptyReport()
    const { file } = migrateContentV1(structuredClone(v1), report)
    const relations = (file.relations as { from: string; type: string; to: string }[]).filter((r) => r.type !== 'synonym')
    // 大（中文）和 small（英文）不同語言，不連反義
    expect(relations).toEqual([
      { from: 's.big', type: 'antonym', to: 's.small' },
      { from: 's.big', type: 'contrast', to: 's.large' },
    ])
    expect(report.droppedRelations).toEqual({ is_a: 1, relates_to: 1 })
  })

  it('概念的 tags 併進詞；題目的 conceptIds 換成同語言的詞義', () => {
    const report = emptyReport()
    const { file } = migrateContentV1(structuredClone(v1), report)
    const lexemes = file.lexemes as { id: string; tags?: string[] }[]
    expect(lexemes.find((l) => l.id === 'l.en.rice')?.tags).toEqual(['food'])
    expect(lexemes.find((l) => l.id === 'l.en.big')?.tags).toBeUndefined()
    expect((file.questions as { senseIds: string[] }[])[0].senseIds).toEqual(['s.rice'])
    // c.rice 沒有任何詞義
    expect(report.droppedConceptRefs).toBe(1)
  })

  it('遷移結果是合法、參照完整的 v2 檔案', () => {
    const parsed = parseExchangeFile(structuredClone(v1))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.version).toBe(2)
    expect(checkReferences(parsed.value)).toEqual([])
    expect(parsed.migration?.droppedRelations).toEqual({ is_a: 1, relates_to: 1 })
  })

  it('進度：concept:<id>:<lang> 換成那個概念在該語言的每個詞義', () => {
    const { map } = migrateContentV1(structuredClone(v1))
    const report = emptyReport()
    const state = { easeFactor: 2.5, intervalDays: 6, repetitions: 2, dueDate: '2026-12-20', lastReviewedAt: '2026-12-14T00:00:00.000Z' }
    const progress = migrateProgressV1(
      {
        format: 'noema-progress',
        version: 1,
        reviewStates: [
          { itemType: 'concept', itemId: 'c.cooked', lang: 'en', ...state },
          { itemType: 'concept', itemId: 'c.big', lang: 'ko', ...state },
          { itemType: 'question', itemId: 'q1', ...state },
        ],
        practiceSessions: [
          { id: 'p1', mode: 'reading', lang: 'zh-Hant', title: 't', conceptIds: ['c.big'], createdAt: '2026-12-14T00:00:00.000Z' },
        ],
      },
      map,
      report,
    )
    const parsed = parseProgressFile(progress)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.reviewStates.map((s) => `${s.itemType}:${s.itemId}`)).toEqual(['sense:s.rice', 'question:q1'])
    expect(parsed.value.practiceSessions[0].senseIds).toEqual(['s.da'])
    expect(report.droppedReviewStates).toBe(1)
  })
})
