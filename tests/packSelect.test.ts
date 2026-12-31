import { describe, expect, it } from 'vitest'
import sample from './fixtures/sample-food.json' with { type: 'json' }
import { addedItems, existingIdsOf, packUnregistered, pickFromPack, remainingCounts } from '../shared/packSelect.ts'
import { checkReferences, mergeContent, parseExchangeFile } from '../shared/exchange.ts'
import { emptyContent } from '../shared/model.ts'
import { adoptPlaceholders, placeholderIds } from '../shared/placeholders.ts'

const none = existingIdsOf({ lexemes: [], senses: [], symbols: [], questions: [], passages: [], grammar: [] })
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
    const existing = existingIdsOf({ lexemes: [{ id: 'lex.id.nasi' }], senses: [], symbols: [], questions: [], passages: [], grammar: [] })
    const out = pickFromPack(sample, { ...empty, questions: new Set(['q.rice.nasi']) }, existing)
    expect((out.questions as unknown[]).length).toBe(1)
    expect((out.senses as { id: string }[]).map((s) => s.id)).toContain('sense.id.nasi.cooked')
    expect((out.lexemes as { id: string }[]).map((l) => l.id)).not.toContain('lex.id.nasi')
  })

  it('已加入的項目另外列、不能再挑，摘要數字跟著扣掉', () => {
    const all = remainingCounts(sample, none)
    const existing = existingIdsOf({ lexemes: [], senses: [{ id: 'sense.id.nasi.cooked' }], symbols: [], questions: [{ id: 'q.rice.nasi' }], passages: [], grammar: [] })
    const left = remainingCounts(sample, existing)
    expect(left.left.senses.length).toBe(all.left.senses.length - 1)
    expect(left.left.questions.length).toBe(all.left.questions.length - 1)
    expect(addedItems(sample, existing).senses.map((s) => s.id)).toEqual(['sense.id.nasi.cooked'])
    expect(pickFromPack(sample, { ...empty, senses: new Set(['sense.id.nasi.cooked']) }, existing).senses).toEqual([])
  })
})

describe('內容包連到包外的詞', () => {
  const big = placeholderIds('en', 'big')
  const time = { createdAt: '2026-12-24T00:00:00.000Z', updatedAt: '2026-12-24T00:00:00.000Z' }
  // 原始 JSON 可以省略 tags、examples
  const pack = {
    format: 'noema', version: 2,
    lexemes: [{ id: 'l.enormous', lang: 'en', form: 'enormous', ...time }, { id: big.lexemeId, lang: 'en', form: 'big', ...time }],
    senses: [{ id: 's.enormous', lexemeId: 'l.enormous', definition: 'very big', source: 'ai' }, { id: big.senseId, lexemeId: big.lexemeId, source: 'ai' }],
    relations: [{ from: 's.enormous', type: 'synonym', to: big.senseId }],
  }
  const content = (data: object) => {
    const parsed = parseExchangeFile(data)
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
    return parsed.value
  }
  const own = (...ids: string[]) => ({
    lexemes: [{ id: 'l.big', lang: 'en', form: 'Big', ...time }],
    senses: ids.map((id) => ({ id, lexemeId: 'l.big', definition: id, source: 'manual' })),
  })

  it('不列成卡、不計數；挑到連著它的卡時一起帶上', () => {
    expect([...packUnregistered(pack)]).toEqual([big.lexemeId])
    const { left, words } = remainingCounts(pack, none)
    expect([left.senses.map((s) => s.id), words]).toEqual([['s.enormous'], 1])
    const vault = existingIdsOf(content(pack))
    expect(addedItems(pack, vault).senses.map((s) => s.id)).toEqual(['s.enormous'])
    const out = content(pickFromPack(pack, { ...empty, senses: new Set(['s.enormous']) }, none))
    expect(checkReferences(out)).toEqual([])
    expect(out.relations).toHaveLength(1)
    expect(out.lexemes.map((l) => l.form).sort()).toEqual(['big', 'enormous'])
  })

  it('卡庫有同拼法、單一意思的詞就接上；有好幾個意思時留給使用者選', () => {
    const add = (vault: object) => adoptPlaceholders(mergeContent(content({ format: 'noema', version: 2, ...vault }), content(pack)).result).content
    const one = add(own('s.big'))
    expect(one.lexemes.map((l) => l.id).sort()).toEqual(['l.big', 'l.enormous'])
    expect([one.relations[0].from, one.relations[0].to].sort()).toEqual(['s.big', 's.enormous'])
    expect(add(own('s.big.1', 's.big.2')).senses.map((s) => s.id)).toContain(big.senseId)
  })

  it('同一個未註冊的詞來源或大小寫不同不算衝突，也不蓋掉已補的內容', () => {
    const vault = content(pack)
    const lexeme = vault.lexemes.find((l) => l.id === big.lexemeId)!
    const sense = vault.senses.find((s) => s.id === big.senseId)!
    const before = { ...emptyContent(), lexemes: [{ ...lexeme, form: 'Big' }], senses: [{ ...sense, source: 'manual' as const, definition: 'large' }] }
    const { result, report } = mergeContent(before, vault, {}, 'incoming')
    expect(report.conflicts).toEqual([])
    expect(result.senses.find((s) => s.id === big.senseId)?.definition).toBe('large')
  })
})
