import { describe, expect, it } from 'vitest'
import { checkReferences, filterContent, mergeContent, parseExchangeFile } from '../shared/exchange.ts'
import { emptyContent, type ContentData } from '../shared/model.ts'

const NOW = '2026-12-11T00:00:00.000Z'

function sample(): ContentData {
  const parsed = parseExchangeFile(
    {
      format: 'noema',
      version: 1,
      concepts: [
        { id: 'c.rice', gloss: 'rice', tags: ['food'] },
        { id: 'c.cooked', gloss: 'cooked rice', tags: ['food'] },
        { id: 'c.big', gloss: 'big' },
      ],
      relations: [{ from: 'c.cooked', type: 'is_a', to: 'c.rice' }],
      lexemes: [
        { id: 'l.zh.fan', lang: 'zh-Hant', form: '飯' },
        { id: 'l.id.nasi', lang: 'id', form: 'nasi' },
        { id: 'l.en.big', lang: 'en', form: 'big' },
      ],
      senses: [
        { id: 's1', lexemeId: 'l.zh.fan', conceptId: 'c.cooked' },
        { id: 's2', lexemeId: 'l.id.nasi', conceptId: 'c.cooked' },
        { id: 's3', lexemeId: 'l.en.big', conceptId: 'c.big' },
      ],
    },
    NOW,
  )
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  const { format: _f, version: _v, exportedAt: _e, ...content } = parsed.value
  return content
}

describe('parseExchangeFile', () => {
  it('補上缺少的 id、時間戳與 source', () => {
    const parsed = parseExchangeFile(
      {
        format: 'noema',
        version: 1,
        concepts: [{ gloss: 'x' }],
        questions: [{ type: 'fill_in_blank', lang: 'id', prompt: 'Minta {{air}}' }],
      },
      NOW,
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.concepts[0].id).toMatch(/^[0-9a-f-]{36}$/)
    expect(parsed.value.concepts[0].createdAt).toBe(NOW)
    expect(parsed.value.questions[0].source).toBe('import')
  })

  it('回報錯誤的位置與欄位', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 1,
      lexemes: [{ id: 'l1', lang: 'xx', form: 'a' }],
    })
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues).toContainEqual({ path: 'lexemes[0].lang', message: '不在語言註冊表中的語言代碼' })
  })

  it('其他語言寫的定義：鍵要是註冊的語言', () => {
    const file = (sense: Record<string, unknown>) => ({
      format: 'noema',
      version: 1,
      concepts: [{ id: 'c1' }],
      lexemes: [{ id: 'l1', lang: 'id', form: 'kaldu' }],
      senses: [{ id: 's1', lexemeId: 'l1', conceptId: 'c1', ...sense }],
    })
    expect(parseExchangeFile(file({ definition: 'air rebusan daging', definitionTranslations: { 'zh-Hant': '燉肉的湯' } })).ok).toBe(true)
    expect(parseExchangeFile(file({ definition: 'air rebusan daging', definitionTranslations: { xx: '?' } })).ok).toBe(false)
    // 只有其他語言的定義、沒有詞本身語言的定義也可以
    expect(parseExchangeFile(file({ definitionTranslations: { 'zh-Hant': '燉肉的湯' } })).ok).toBe(true)
  })

  it('拒絕不安全的 ID（會被當成檔名）', () => {
    const parsed = parseExchangeFile({ format: 'noema', version: 1, concepts: [{ id: '../evil', gloss: 'x' }] })
    expect(parsed.ok).toBe(false)
  })

  it('拒絕不支援的版本', () => {
    expect(parseExchangeFile({ format: 'noema', version: 2 }).ok).toBe(false)
  })

  it('選擇題答案必須在選項中、填空題要有空格', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 1,
      questions: [
        { id: 'q1', type: 'mcq', lang: 'id', prompt: 'p', options: ['a', 'b'], answer: 'c', source: 'manual' },
        { id: 'q2', type: 'fill_in_blank', lang: 'id', prompt: 'no blank', source: 'manual' },
      ],
    })
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues.map((i) => i.path)).toEqual(['questions[0].answer', 'questions[1].prompt'])
  })

  it('同一份檔案內重複的識別鍵', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 1,
      concepts: [{ id: 'a', gloss: 'x' }, { id: 'a', gloss: 'y' }],
    })
    expect(parsed.ok).toBe(false)
  })
})

describe('checkReferences', () => {
  it('完整資料沒有問題', () => {
    expect(checkReferences(sample())).toEqual([])
  })

  it('找出懸空參照、沒有詞義的詞與重複的詞義', () => {
    const content = sample()
    content.senses.push({ id: 's4', lexemeId: 'l.none', conceptId: 'c.none', examples: [] })
    content.senses.push({ id: 's5', lexemeId: 'l.zh.fan', conceptId: 'c.cooked', examples: [] })
    content.lexemes.push({ ...content.lexemes[0], id: 'l.orphan' })
    const paths = checkReferences(content).map((i) => i.path)
    expect(paths).toEqual(['senses[3].lexemeId', 'senses[3].conceptId', 'senses[4]', 'lexemes[3]'])
  })

  it('同一個語言的字母不能重複', () => {
    const content = sample()
    const sym = { lang: 'ko', symbol: 'ㄱ', group: '子音', readings: {}, examples: [], order: 1, tags: [] }
    content.symbols.push({ ...sym, id: 'sym.a' }, { ...sym, id: 'sym.b' }, { ...sym, id: 'sym.c', lang: 'zh-Hant' })
    expect(checkReferences(content).map((i) => i.path)).toEqual(['symbols[1]'])
  })

  it('is_a 不能形成循環', () => {
    const content = sample()
    content.relations.push({ from: 'c.rice', type: 'is_a', to: 'c.cooked' })
    expect(checkReferences(content).map((i) => i.message)).toEqual(['is_a 關係形成循環：c.cooked → c.rice → c.cooked'])
  })

  it('對稱關係 a↔b 與 b↔a 視為重複', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 1,
      relations: [
        { from: 'a', type: 'opposite_of', to: 'b' },
        { from: 'b', type: 'opposite_of', to: 'a' },
      ],
    })
    expect(parsed.ok).toBe(false)
  })
})

describe('mergeContent', () => {
  it('新的加入、相同的略過（忽略時間戳）、不同的列為衝突', () => {
    const existing = sample()
    const incoming = sample()
    incoming.concepts[0] = { ...incoming.concepts[0], updatedAt: '2027-01-01T00:00:00.000Z' }
    incoming.concepts[2] = { ...incoming.concepts[2], gloss: 'large' }
    incoming.concepts.push({ ...incoming.concepts[2], id: 'c.new' })

    const { result, report } = mergeContent(existing, incoming)
    expect(report.added.concepts).toBe(1)
    expect(report.unchanged.concepts).toBe(2)
    expect(report.conflicts).toHaveLength(1)
    expect(report.conflicts[0].key).toBe('c.big')
    expect(result.concepts.find((c) => c.id === 'c.big')?.gloss).toBe('big')

    const taken = mergeContent(existing, incoming, { 'concepts:c.big': 'incoming' })
    expect(taken.result.concepts.find((c) => c.id === 'c.big')?.gloss).toBe('large')
    expect(taken.report.replaced.concepts).toBe(1)
  })

  it('匯入到空的資料等於原內容', () => {
    const { result } = mergeContent(emptyContent(), sample())
    expect(result).toEqual(sample())
  })
})

describe('filterContent', () => {
  it('依語言篩選時只留該語言的詞與詞義', () => {
    const filtered = filterContent(sample(), { lang: 'id' })
    expect(filtered.lexemes.map((l) => l.id)).toEqual(['l.id.nasi'])
    expect(filtered.senses.map((s) => s.id)).toEqual(['s2'])
    expect(checkReferences(filtered)).toEqual([])
  })

  it('依標籤篩選，結果仍然參照完整', () => {
    const filtered = filterContent(sample(), { tag: 'food' })
    expect(filtered.concepts.map((c) => c.id)).toEqual(['c.rice', 'c.cooked'])
    expect(filtered.relations).toHaveLength(1)
    expect(filtered.lexemes.map((l) => l.id)).toEqual(['l.zh.fan', 'l.id.nasi'])
    expect(checkReferences(filtered)).toEqual([])
  })
})
