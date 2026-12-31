import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ContentData } from '../shared/model.ts'
import { buildQuestionPrompt, extractJson, parseQuestionReply } from '../shared/questionBridge.ts'

function graph(): ContentGraph {
  const parsed = parseExchangeFile({
    format: 'noema',
    version: 2,
    lexemes: [
      { id: 'l.id.makan', lang: 'id', form: 'makan' },
      { id: 'l.zh.chi', lang: 'zh-Hant', form: '吃' },
    ],
    senses: [
      { id: 's1', lexemeId: 'l.id.makan', definitionTranslations: { 'zh-Hant': '把食物放進嘴裡吞下' } },
      { id: 's2', lexemeId: 'l.zh.chi' },
    ],
    relations: [{ from: 's1', type: 'synonym', to: 's2' }],
  })
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  const content: ContentData = { ...emptyContent(), ...parsed.value }
  return new ContentGraph(content)
}

const opts = { learnLang: 'id', knownSenseIds: new Set(['s1']) }

describe('buildQuestionPrompt', () => {
  it('asks what to practise when nothing is given', () => {
    const base = { senseIds: [], types: ['mcq' as const], count: 3, learnLang: 'id', systemLang: 'zh-Hant' }
    expect(buildQuestionPrompt(graph(), base)).toContain('還沒有指定要考什麼')
    expect(buildQuestionPrompt(graph(), { ...base, notes: '時態' })).not.toContain('還沒有指定要考什麼')
    expect(buildQuestionPrompt(graph(), { ...base, senseIds: ['s1'] })).not.toContain('還沒有指定要考什麼')
  })

  it('列出詞義、詞、系統語言的翻譯與定義，並要求交換格式', () => {
    const prompt = buildQuestionPrompt(graph(), { senseIds: ['s1'], types: ['mcq', 'fill_in_blank'], count: 5, learnLang: 'id', systemLang: 'zh-Hant', notes: '難度 2' })
    expect(prompt).toContain('最多 5 題')
    expect(prompt).toContain('senseId: s1')
    expect(prompt).toContain('makan')
    expect(prompt).toContain('吃')
    expect(prompt).toContain('把食物放進嘴裡吞下')
    expect(prompt).toContain('"format": "noema"')
    expect(prompt).toContain('{{完整答案}}')
    expect(prompt).toContain('難度 2')
    expect(prompt).not.toContain('"transform"')
    expect(prompt).toContain('不同詞性或不自然的形式')
    expect(prompt).toContain('不可直接寫答案')
    expect(prompt).toContain('程式會根據 {{完整答案}} 自動產生字首字尾線索')
    // 詞形（時態、單複數）要從題幹或提示看得出來
    expect(prompt).toContain('題幹要讓詞形一看就確定')
    expect(prompt).toContain('題幹和 instruction 必須提供')
    expect(prompt).toContain('檢查是否存在其他符合語境')
    expect(prompt).toContain('必要線索（直接顯示')
    expect(prompt).not.toContain('"instruction": "…",')
  })

  it('允許多個答案：預設只要一個標準答案，勾了才列出所有自然寫法', () => {
    const base = { senseIds: ['s1'], types: ['fill_in_blank' as const], count: 3, learnLang: 'id', systemLang: 'zh-Hant' }
    expect(buildQuestionPrompt(graph(), base)).toContain('這次每題只要一個標準答案')
    expect(buildQuestionPrompt(graph(), { ...base, multipleAnswers: true })).toContain('這次允許多個答案')
  })

  it('未指定詞義（反白片語／句子）時改用片語與句型規則，且 senseIds 留空陣列', () => {
    const prompt = buildQuestionPrompt(graph(), {
      senseIds: [],
      types: ['fill_in_blank'],
      count: 1,
      learnLang: 'en',
      systemLang: 'zh-Hant',
      notes: '請針對以下反白內容出題：「held the audience captive」',
    })
    expect(prompt).toContain('可以是單字、片語、固定搭配或句型用法')
    expect(prompt).toContain('senseIds 請保持空陣列 []')
    expect(prompt).not.toContain('每題只考一個詞的一個意思')
    expect(prompt).not.toContain('## 詞語')
  })
})

describe('extractJson', () => {
  it('剝掉 ```json 圍欄與前後的說明文字', () => {
    expect(extractJson('好的，以下是題目：\n```json\n{"a":1}\n```\n祝學習順利')).toBe('{"a":1}')
  })
  it('沒有圍欄時取第一個括號到最後一個括號', () => {
    expect(extractJson('結果：[{"a":1}] 完')).toBe('[{"a":1}]')
  })
})

describe('parseQuestionReply', () => {
  const reply = [
    '```json',
    JSON.stringify({
      format: 'noema',
      version: 2,
      questions: [
        { type: 'mcq', prompt: 'Saya ___ nasi.', options: ['makan', 'minum', 'tidur', 'pergi'], answer: 'makan', senseIds: ['s1'] },
        { type: 'fill_in_blank', prompt: 'Dia {{makan|memakan}} roti.', senseIds: ['s1'] },
        { type: 'transform', instruction: '改成否定句', prompt: 'Saya makan.', answer: 'Saya tidak makan.' },
      ],
    }),
    '```',
  ].join('\n')

  it('一次解析多題，補上 lang、source、id 與標籤，說明文字存成系統語言的版本', () => {
    const result = parseQuestionReply(reply, { ...opts, systemLang: 'zh-Hant', tags: ['ai-batch'] })
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.questions).toHaveLength(3)
    for (const q of result.questions) {
      expect(q.lang).toBe('id')
      // 說明文字存成以語言為鍵，不再用 systemLang
      expect(q.systemLang).toBeUndefined()
      for (const f of ['instruction', 'hint', 'explanation'] as const) if (q[f] !== undefined) expect(typeof q[f]).toBe('object')
      expect(q.source).toBe('ai')
      expect(q.id).toMatch(/^q\.id\.ai\./)
      expect(q.tags).toContain('ai-batch')
    }
    expect(new Set(result.questions.map((q) => q.id)).size).toBe(3)
  })

  it('接受直接的題目陣列，保留已有的 id 與 source', () => {
    const result = parseQuestionReply([{ id: 'q.mine', type: 'fill_in_blank', prompt: '{{makan}}', source: 'manual' }], opts)
    expect(result.ok && result.questions[0]).toMatchObject({ id: 'q.mine', source: 'manual' })
  })

  it('不是 JSON 時回報', () => {
    const result = parseQuestionReply('抱歉，我無法出題', opts)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0].message).toContain('不是合法的 JSON')
  })

  it('空的回答、沒有題目陣列、空陣列都回報', () => {
    expect(parseQuestionReply('  ', opts).ok).toBe(false)
    const noQuestions = parseQuestionReply('{"format":"noema","version":1}', opts)
    expect(!noQuestions.ok && noQuestions.issues[0].path).toBe('questions')
    expect(parseQuestionReply('[]', opts).ok).toBe(false)
  })

  it('指出哪一題、哪個欄位錯', () => {
    const result = parseQuestionReply(
      JSON.stringify([
        { type: 'fill_in_blank', prompt: 'Dia {{makan}} roti.' },
        { type: 'mcq', prompt: 'x', options: ['a', 'b'], answer: 'c' },
        { type: 'fill_in_blank', prompt: '沒有空格' },
        { type: 'essay', prompt: 'x' },
        'oops',
      ]),
      opts,
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    const paths = result.issues.map((i) => i.path)
    expect(paths).toContain('第 2 題 · answer')
    expect(paths).toContain('第 3 題 · prompt')
    expect(paths).toContain('第 4 題 · type')
    expect(paths).toContain('第 5 題')
    expect(paths.some((p) => p.startsWith('第 1 題'))).toBe(false)
  })

  it('找不到的概念指到題目上', () => {
    const result = parseQuestionReply([{ type: 'fill_in_blank', prompt: '{{x}}', senseIds: ['s1', 's.nope'] }], opts)
    expect(!result.ok && result.issues).toEqual([{ path: '第 1 題 · senseIds[1]', message: '找不到詞義 s.nope' }])
  })

  it('重複的 id 指到題目上', () => {
    const result = parseQuestionReply(
      [
        { id: 'q.a', type: 'fill_in_blank', prompt: '{{x}}' },
        { id: 'q.a', type: 'fill_in_blank', prompt: '{{y}}' },
      ],
      opts,
    )
    expect(!result.ok && result.issues[0].path).toBe('第 2 題')
  })

  it('不接受題目以外的內容', () => {
    const result = parseQuestionReply({ questions: [{ type: 'fill_in_blank', prompt: '{{x}}' }], lexemes: [{ id: 'l.x', lang: 'id', form: 'x' }] }, opts)
    expect(!result.ok && result.issues[0].path).toBe('lexemes')
  })
})

describe('多選題（multi_select）', () => {
  const base = { learnLang: 'id' }
  it('Prompt 只在選了多選題時說明 answers 規則', () => {
    const g = new ContentGraph(emptyContent())
    const withMulti = buildQuestionPrompt(g, { senseIds: [], types: ['multi_select'], count: 3, learnLang: 'id', systemLang: 'zh-Hant' })
    expect(withMulti).toContain('multi_select')
    expect(withMulti).toContain('"answers"')
    const without = buildQuestionPrompt(g, { senseIds: [], types: ['mcq'], count: 3, learnLang: 'id', systemLang: 'zh-Hant' })
    expect(without).not.toContain('"answers"')
  })

  it('解析多個正確答案；答案不在選項裡時指出欄位', () => {
    const ok = parseQuestionReply(
      [{ type: 'multi_select', prompt: 'Kata mana yang berarti "besar"?', options: ['besar', 'kecil', 'raya'], answers: ['besar', 'raya'] }],
      base,
    )
    if (!ok.ok) throw new Error(JSON.stringify(ok.issues))
    expect(ok.questions[0].answers).toEqual(['besar', 'raya'])

    const bad = parseQuestionReply([{ type: 'multi_select', prompt: 'p', options: ['a', 'b'], answers: ['c'] }], base)
    expect(bad.ok).toBe(false)
    if (bad.ok) return
    expect(bad.issues.some((i) => i.path.includes('answers'))).toBe(true)

    const none = parseQuestionReply([{ type: 'multi_select', prompt: 'p', options: ['a', 'b'] }], base)
    expect(none.ok).toBe(false)
  })
})

describe('出題 Prompt 的原始素材與題數上限', () => {
  it('素材放在 Prompt 最後，題目只考素材的規則；題數是上限', async () => {
    const { buildQuestionPrompt } = await import('../shared/questionBridge.ts')
    const { ContentGraph } = await import('../shared/graph.ts')
    const graph = new ContentGraph({ lexemes: [], senses: [], relations: [], symbols: [], grammar: [], stories: [], passages: [], questions: [] })
    const prompt = buildQuestionPrompt(graph, { senseIds: [], types: ['mcq'], count: 5, learnLang: 'en', systemLang: 'zh-Hant', material: 'The cat sat on the mat.' })
    expect(prompt).toContain('最多 5 題')
    expect(prompt).toContain('## 素材\nThe cat sat on the mat.')
    expect(prompt).toContain('只考「素材」')
    expect(buildQuestionPrompt(graph, { senseIds: [], types: ['mcq'], count: 5, learnLang: 'en', systemLang: 'zh-Hant', notes: 'x' })).not.toContain('## 素材')
  })
})
