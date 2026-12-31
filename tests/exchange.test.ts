import { describe, expect, it } from 'vitest'
import { checkReferences, filterContent, mergeContent, parseExchangeFile, parseProgressFile } from '../shared/exchange.ts'
import { emptyContent, type ContentData } from '../shared/model.ts'
import { senseLinks } from '../shared/questionLinks.ts'

const NOW = '2026-12-11T00:00:00.000Z'

function sample(): ContentData {
  const parsed = parseExchangeFile(
    {
      format: 'noema',
      version: 2,
      lexemes: [
        { id: 'l.zh.fan', lang: 'zh-Hant', form: '飯', tags: ['food'] },
        { id: 'l.id.nasi', lang: 'id', form: 'nasi', tags: ['food'] },
        { id: 'l.en.big', lang: 'en', form: 'big' },
        { id: 'l.en.small', lang: 'en', form: 'small' },
      ],
      senses: [
        { id: 's1', lexemeId: 'l.zh.fan' },
        { id: 's2', lexemeId: 'l.id.nasi' },
        { id: 's3', lexemeId: 'l.en.big' },
        { id: 's4', lexemeId: 'l.en.small' },
      ],
      relations: [
        { from: 's2', type: 'synonym', to: 's1' },
        { from: 's3', type: 'antonym', to: 's4' },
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
        version: 2,
        lexemes: [{ lang: 'id', form: 'air' }],
        questions: [{ type: 'fill_in_blank', lang: 'id', prompt: 'Minta {{air}}' }],
      },
      NOW,
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.lexemes[0].id).toMatch(/^[0-9a-f-]{36}$/)
    expect(parsed.value.lexemes[0].createdAt).toBe(NOW)
    expect(parsed.value.questions[0].source).toBe('import')
  })

  it('關係一律存成排序後的方向', () => {
    expect(sample().relations).toEqual([
      { from: 's1', type: 'synonym', to: 's2' },
      { from: 's3', type: 'antonym', to: 's4' },
    ])
  })

  it('詞義沒寫 source 時補 import', () => {
    expect(sample().senses.every((s) => s.source === 'import')).toBe(true)
  })

  it('回報錯誤的位置與欄位', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 2,
      lexemes: [{ id: 'l1', lang: 'xx', form: 'a' }],
    })
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.issues).toContainEqual({ path: 'lexemes[0].lang', message: '不在語言註冊表中的語言代碼' })
  })

  it('其他語言寫的定義：鍵要是註冊的語言', () => {
    const file = (sense: Record<string, unknown>) => ({
      format: 'noema',
      version: 2,
      lexemes: [{ id: 'l1', lang: 'id', form: 'kaldu' }],
      senses: [{ id: 's1', lexemeId: 'l1', ...sense }],
    })
    expect(parseExchangeFile(file({ definition: 'air rebusan daging', definitionTranslations: { 'zh-Hant': '燉肉的湯' } })).ok).toBe(true)
    expect(parseExchangeFile(file({ definition: 'air rebusan daging', definitionTranslations: { xx: '?' } })).ok).toBe(false)
    // 只有其他語言的定義、沒有詞本身語言的定義也可以
    expect(parseExchangeFile(file({ definitionTranslations: { 'zh-Hant': '燉肉的湯' } })).ok).toBe(true)
  })

  it('拒絕不安全的 ID（會被當成檔名）', () => {
    const parsed = parseExchangeFile({ format: 'noema', version: 2, lexemes: [{ id: '../evil', lang: 'en', form: 'x' }] })
    expect(parsed.ok).toBe(false)
  })

  it('拒絕不支援的版本；version 1 給看得懂的錯誤', () => {
    expect(parseExchangeFile({ format: 'noema', version: 5 }).ok).toBe(false)
    const v1 = parseExchangeFile({ format: 'noema', version: 1, concepts: [{ id: 'c1' }] })
    expect(!v1.ok && v1.issues[0]).toEqual({ path: 'version', message: 'version 1 的舊格式已不支援，只接受 version 2–4' })
  })

  it('不接受舊的概念關係類型與指向自己的關係', () => {
    expect(parseExchangeFile({ format: 'noema', version: 2, relations: [{ from: 'a', type: 'is_a', to: 'b' }] }).ok).toBe(false)
    expect(parseExchangeFile({ format: 'noema', version: 2, relations: [{ from: 'a', type: 'synonym', to: 'a' }] }).ok).toBe(false)
  })

  it('選擇題答案必須在選項中、填空題要有空格', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 2,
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
      version: 2,
      lexemes: [
        { id: 'a', lang: 'en', form: 'x' },
        { id: 'a', lang: 'en', form: 'y' },
      ],
    })
    expect(parsed.ok).toBe(false)
  })

  it('對稱關係 a↔b 與 b↔a 視為重複', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 2,
      relations: [
        { from: 'a', type: 'antonym', to: 'b' },
        { from: 'b', type: 'antonym', to: 'a' },
      ],
    })
    expect(parsed.ok).toBe(false)
  })
})

describe('parseProgressFile', () => {
  it('version 1 的進度檔不再支援', () => {
    const parsed = parseProgressFile({ format: 'noema-progress', version: 1, reviewStates: [] })
    expect(parsed.ok).toBe(false)
  })
})

describe('checkReferences', () => {
  it('完整資料沒有問題', () => {
    expect(checkReferences(sample())).toEqual([])
  })

  it('找出懸空參照與沒有詞義的詞', () => {
    const content = sample()
    content.senses.push({ id: 's9', lexemeId: 'l.none', tags: [], examples: [], source: 'manual' })
    content.lexemes.push({ ...content.lexemes[0], id: 'l.orphan' })
    content.relations.push({ from: 's1', type: 'synonym', to: 's.none' })
    const paths = checkReferences(content).map((i) => i.path)
    expect(paths).toEqual(['senses[4].lexemeId', 'lexemes[4]', 'relations[2].to'])
  })

  it('反義、容易混淆與同詞族只能連同一個語言；同義（翻譯）可以跨語言', () => {
    const content = sample()
    content.relations.push(
      { from: 's1', type: 'antonym', to: 's3' },
      { from: 's1', type: 'contrast', to: 's3' },
      { from: 's1', type: 'synonym', to: 's3' },
      { from: 's1', type: 'family', to: 's3' },
    )
    expect(checkReferences(content).map((i) => i.path)).toEqual(['relations[2]', 'relations[3]', 'relations[5]'])
  })

  it('同一個語言的字母不能重複', () => {
    const content = sample()
    const sym = { lang: 'ko', symbol: 'ㄱ', group: '子音', readings: {}, examples: [], order: 1, tags: [] }
    content.symbols.push({ ...sym, id: 'sym.a' }, { ...sym, id: 'sym.b' }, { ...sym, id: 'sym.c', lang: 'zh-Hant' })
    expect(checkReferences(content).map((i) => i.path)).toEqual(['symbols[1]'])
  })

  it('題目連到的意思與文章必須存在', () => {
    const content = sample()
    content.questions.push({
      id: 'q1',
      type: 'fill_in_blank',
      lang: 'id',
      prompt: 'Minta {{nasi}}',
      links: [...senseLinks(['s2', 's.none']), { type: 'passage', id: 'p.none' }],
      source: 'manual',
      tags: [],
    })
    expect(checkReferences(content).map((i) => i.path)).toEqual(['questions[0].links[1]', 'questions[0].links[2]'])
  })
})

describe('mergeContent', () => {
  it('新的加入、相同的略過（忽略時間戳）、不同的列為衝突', () => {
    const existing = sample()
    const incoming = sample()
    incoming.lexemes[0] = { ...incoming.lexemes[0], updatedAt: '2027-01-01T00:00:00.000Z' }
    incoming.lexemes[2] = { ...incoming.lexemes[2], etymology: 'from Middle English' }
    incoming.lexemes.push({ ...incoming.lexemes[2], id: 'l.new', form: 'huge' })

    const { result, report } = mergeContent(existing, incoming)
    expect(report.added.lexemes).toBe(1)
    expect(report.unchanged.lexemes).toBe(3)
    expect(report.conflicts).toHaveLength(1)
    expect(report.conflicts[0].key).toBe('l.en.big')
    expect(result.lexemes.find((l) => l.id === 'l.en.big')?.etymology).toBeUndefined()

    const taken = mergeContent(existing, incoming, { 'lexemes:l.en.big': 'incoming' })
    expect(taken.result.lexemes.find((l) => l.id === 'l.en.big')?.etymology).toBe('from Middle English')
    expect(taken.report.replaced.lexemes).toBe(1)
  })

  it('同一條關係反方向再匯入一次視為相同', () => {
    const incoming = parseExchangeFile({ format: 'noema', version: 2, relations: [{ from: 's4', type: 'antonym', to: 's3' }] })
    if (!incoming.ok) throw new Error('parse')
    const { report } = mergeContent(sample(), incoming.value)
    expect(report.unchanged.relations).toBe(1)
    expect(report.added.relations).toBe(0)
  })

  it('匯入到空的資料等於原內容', () => {
    const { result } = mergeContent(emptyContent(), sample())
    expect(result).toEqual(sample())
  })

  it('舊格式 lexeme.pronunciation 讀入時自動下放到未標讀音的 senses', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 2,
      lexemes: [{ id: 'l.en.lead', lang: 'en', form: 'lead', pronunciation: '/liːd/', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }],
      senses: [
        { id: 's.lead.1', lexemeId: 'l.en.lead', definition: 'to guide' },
        { id: 's.lead.2', lexemeId: 'l.en.lead', definition: 'a heavy metal', pronunciation: '/lɛd/' },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect('pronunciation' in parsed.value.lexemes[0]).toBe(false)
    expect(parsed.value.senses.find((s) => s.id === 's.lead.1')?.pronunciation).toBe('/liːd/')
    expect(parsed.value.senses.find((s) => s.id === 's.lead.2')?.pronunciation).toBe('/lɛd/')
  })

  it('跨來源匯入同語言同拼寫（不同 ID）：併進既有詞條，不同定義當成新意思，缺詞源則補上、已有則保留舊的', () => {
    const existing = sample()
    const incoming: ContentData = {
      ...emptyContent(),
      lexemes: [
        { id: 'l.en.big.other', lang: 'en', form: 'Big', etymology: 'Middle English bigge', tags: [], createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' },
      ],
      senses: [{ id: 's.big.2', lexemeId: 'l.en.big.other', tags: [], definition: 'important or serious', examples: [], source: 'import' }],
    }
    const { result, report } = mergeContent(existing, incoming)
    expect(result.lexemes.filter((l) => l.lang === 'en' && l.form.toLowerCase() === 'big')).toHaveLength(1)
    expect(result.lexemes.find((l) => l.id === 'l.en.big')?.etymology).toBe('Middle English bigge')
    expect(result.senses.filter((s) => s.lexemeId === 'l.en.big').map((s) => s.id)).toEqual(['s3', 's.big.2'])
    expect(report.unchanged.lexemes).toBe(1)
    expect(report.added.senses).toBe(1)
    expect(checkReferences(result)).toEqual([])

    // 再匯入一次帶不同詞源的同詞條：既有詞源保留不被覆蓋
    const second = mergeContent(result, {
      ...emptyContent(),
      lexemes: [
        { id: 'l.en.big.third', lang: 'en', form: 'big', etymology: 'should-not-overwrite', tags: [], createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' },
      ],
    })
    expect(second.result.lexemes.find((l) => l.id === 'l.en.big')?.etymology).toBe('Middle English bigge')
  })

  it('跨來源匯入同詞且定義完全相同：復用既有詞義並重導關係與題目參照', () => {
    const existing = sample()
    existing.senses[2] = { ...existing.senses[2], definition: 'of considerable size' }
    const incoming: ContentData = {
      ...emptyContent(),
      lexemes: [
        { id: 'l.en.big.dup', lang: 'en', form: 'big', tags: [], createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' },
        { id: 'l.en.large', lang: 'en', form: 'large', tags: [], createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z' },
      ],
      senses: [
        { id: 's.big.dup', lexemeId: 'l.en.big.dup', tags: [], definition: 'of considerable size', examples: [], source: 'import' },
        { id: 's.large', lexemeId: 'l.en.large', tags: [], definition: 'of great size', examples: [], source: 'import' },
      ],
      relations: [{ from: 's.big.dup', type: 'synonym', to: 's.large' }],
      questions: [{ id: 'q.big', type: 'fill_in_blank', lang: 'en', prompt: 'a {{big}} house', links: senseLinks(['s.big.dup']), source: 'import', tags: [] }],
    }
    const { result, report } = mergeContent(existing, incoming)
    expect(result.lexemes.filter((l) => l.form === 'big')).toHaveLength(1)
    expect(result.senses.filter((s) => s.lexemeId === 'l.en.big').map((s) => s.id)).toEqual(['s3'])
    expect(report.unchanged.senses).toBe(1)
    expect(result.relations).toContainEqual({ from: 's.large', type: 'synonym', to: 's3' })
    expect(result.questions.find((q) => q.id === 'q.big')?.links).toEqual(senseLinks(['s3']))
    expect(checkReferences(result)).toEqual([])
  })
})

describe('filterContent', () => {
  it('依語言篩選時只留該語言的詞與詞義；跨語言的翻譯不帶出去', () => {
    const filtered = filterContent(sample(), { lang: 'id' })
    expect(filtered.lexemes.map((l) => l.id)).toEqual(['l.id.nasi'])
    expect(filtered.senses.map((s) => s.id)).toEqual(['s2'])
    expect(filtered.relations).toEqual([])
    expect(checkReferences(filtered)).toEqual([])
  })

  it('依標籤篩選，結果仍然參照完整', () => {
    const filtered = filterContent(sample(), { tag: 'food' })
    expect(filtered.lexemes.map((l) => l.id)).toEqual(['l.zh.fan', 'l.id.nasi'])
    expect(filtered.relations).toHaveLength(1)
    expect(checkReferences(filtered)).toEqual([])
  })

  it('被選中的題目參照到的詞義連同它的詞一起帶上', () => {
    const content = sample()
    content.questions.push({ id: 'q1', type: 'fill_in_blank', lang: 'en', prompt: 'a {{big}} dog', links: senseLinks(['s3']), source: 'manual', tags: ['quiz'] })
    const filtered = filterContent(content, { tag: 'quiz' })
    expect(filtered.lexemes.map((l) => l.id)).toEqual(['l.en.big'])
    expect(checkReferences(filtered)).toEqual([])
  })
})

describe('標籤標在詞義上', () => {
  it('舊檔寫在詞上的使用者標籤，讀入時下放到該詞的每個意思；系統標籤留在詞上', async () => {
    const { exchangeFileSchema, lexemeFileSchema } = await import('../shared/model.ts')
    const file = exchangeFileSchema.parse({
      format: 'noema',
      version: 2,
      lexemes: [{ id: 'l.a', lang: 'en', form: 'a', tags: ['GRE', 'manual'], createdAt: '2026-12-19T00:00:00.000Z', updatedAt: '2026-12-19T00:00:00.000Z' }],
      senses: [
        { id: 's.a1', lexemeId: 'l.a', tags: ['旅遊'] },
        { id: 's.a2', lexemeId: 'l.a' },
      ],
    })
    expect(file.lexemes[0].tags).toEqual(['manual'])
    expect(file.senses.map((s) => s.tags)).toEqual([['旅遊', 'GRE'], ['GRE']])
    const one = lexemeFileSchema.parse({ lexeme: { id: 'l.b', lang: 'en', form: 'b', tags: ['TOEFL'], createdAt: '2026-12-19T00:00:00.000Z', updatedAt: '2026-12-19T00:00:00.000Z' }, senses: [{ id: 's.b', lexemeId: 'l.b' }] })
    expect(one.lexeme.tags).toEqual([])
    expect(one.senses[0].tags).toEqual(['TOEFL'])
  })
})
