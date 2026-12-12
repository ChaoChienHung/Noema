import { describe, expect, it } from 'vitest'
import { checkReferences, filterContent, mergeContent, parseExchangeFile } from '../shared/exchange.ts'
import { emptyContent, type ContentData } from '../shared/model.ts'

const NOW = '2026-12-11T00:00:00.000Z'

function sample(): ContentData {
  const parsed = parseExchangeFile(
    {
      format: 'noema',
      version: 1,
      concepts: [{ id: 'c.rice', gloss: 'rice', tags: ['food'] }, { id: 'c.big', gloss: 'big' }],
      lexemes: [
        { id: 'l.zh.mi', conceptId: 'c.rice', lang: 'zh-Hant', form: '米' },
        { id: 'l.zh.fan', conceptId: 'c.rice', lang: 'zh-Hant', form: '飯' },
        { id: 'l.id.nasi', conceptId: 'c.rice', lang: 'id', form: 'nasi' },
        { id: 'l.en.big', conceptId: 'c.big', lang: 'en', form: 'big' },
      ],
      splits: [{ conceptId: 'c.rice', lang: 'zh-Hant', note: '生的 vs 熟的', lexemeIds: ['l.zh.mi', 'l.zh.fan'] }],
      cards: [{ id: 'k1', conceptId: 'c.rice', frontLang: 'zh-Hant', backLang: 'id' }],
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
      lexemes: [{ id: 'l1', conceptId: 'c1', lang: 'xx', form: 'a' }],
    })
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues).toContainEqual({ path: 'lexemes[0].lang', message: '不在語言註冊表中的語言代碼' })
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

  it('找出懸空參照與不屬於該概念的拆分', () => {
    const content = sample()
    content.lexemes.push({ ...content.lexemes[0], id: 'l.orphan', conceptId: 'c.none' })
    content.splits.push({ conceptId: 'c.rice', lang: 'id', note: 'x', lexemeIds: ['l.id.nasi', 'l.zh.mi'] })
    const paths = checkReferences(content).map((i) => i.path)
    expect(paths).toContain('lexemes[4].conceptId')
    expect(paths).toContain('splits[1].lexemeIds[1]')
  })
})

describe('mergeContent', () => {
  it('新的加入、相同的略過（忽略時間戳）、不同的列為衝突', () => {
    const existing = sample()
    const incoming = sample()
    incoming.concepts[0] = { ...incoming.concepts[0], updatedAt: '2027-01-01T00:00:00.000Z' }
    incoming.concepts[1] = { ...incoming.concepts[1], gloss: 'large' }
    incoming.concepts.push({ ...incoming.concepts[1], id: 'c.new' })

    const { result, report } = mergeContent(existing, incoming)
    expect(report.added.concepts).toBe(1)
    expect(report.unchanged.concepts).toBe(1)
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
  it('依語言篩選時只留該語言的詞與拆分', () => {
    const filtered = filterContent(sample(), { lang: 'id' })
    expect(filtered.lexemes.map((l) => l.id)).toEqual(['l.id.nasi'])
    expect(filtered.splits).toEqual([])
    expect(filtered.cards).toHaveLength(1)
  })

  it('依標籤篩選，結果仍然參照完整', () => {
    const filtered = filterContent(sample(), { tag: 'food' })
    expect(filtered.concepts.map((c) => c.id)).toEqual(['c.rice'])
    expect(checkReferences(filtered)).toEqual([])
  })
})
