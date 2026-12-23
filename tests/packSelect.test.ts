import { describe, expect, it } from 'vitest'
import sample from './fixtures/sample-food.json' with { type: 'json' }
import { addedItems, existingIdsOf, pickFromPack, remainingCounts } from '../shared/packSelect.ts'
import { checkReferences, parseExchangeFile } from '../shared/exchange.ts'

const none = existingIdsOf({ lexemes: [], senses: [], symbols: [], questions: [], passages: [] })
const empty = { senses: new Set<string>(), symbols: new Set<string>(), questions: new Set<string>() }

describe('內容包挑選匯入', () => {
  it('挑一張卡：帶上它的詞，關係只帶兩端都在的', () => {
    const out = pickFromPack(sample, { ...empty, senses: new Set(['sense.id.nasi.cooked']) }, none)
    expect((out.senses as { id: string }[]).map((s) => s.id)).toEqual(['sense.id.nasi.cooked'])
    expect((out.lexemes as { id: string }[]).map((l) => l.id)).toEqual(['lex.id.nasi'])
    expect(out.relations).toEqual([])
    const parsed = parseExchangeFile(out)
    expect(parsed.ok ? [] : parsed.issues).toEqual([])
    if (parsed.ok) expect(checkReferences(parsed.value)).toEqual([])
  })

  it('挑題目：題目用到、Vault 沒有的卡一起帶上；已在 Vault 的詞不覆蓋', () => {
    const existing = existingIdsOf({ lexemes: [{ id: 'lex.id.nasi' }], senses: [], symbols: [], questions: [], passages: [] })
    const out = pickFromPack(sample, { ...empty, questions: new Set(['q.rice.nasi']) }, existing)
    expect((out.questions as unknown[]).length).toBe(1)
    expect((out.senses as { id: string }[]).map((s) => s.id)).toContain('sense.id.nasi.cooked')
    expect((out.lexemes as { id: string }[]).map((l) => l.id)).not.toContain('lex.id.nasi')
  })

  it('已加入的項目另外列、不能再挑，摘要數字跟著扣掉', () => {
    const all = remainingCounts(sample, none)
    const existing = existingIdsOf({ lexemes: [], senses: [{ id: 'sense.id.nasi.cooked' }], symbols: [], questions: [{ id: 'q.rice.nasi' }], passages: [] })
    const left = remainingCounts(sample, existing)
    expect(left.left.senses.length).toBe(all.left.senses.length - 1)
    expect(left.left.questions.length).toBe(all.left.questions.length - 1)
    expect(addedItems(sample, existing).senses.map((s) => s.id)).toEqual(['sense.id.nasi.cooked'])
    expect(pickFromPack(sample, { ...empty, senses: new Set(['sense.id.nasi.cooked']) }, existing).senses).toEqual([])
  })
})
