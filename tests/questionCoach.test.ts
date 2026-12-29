import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { checkExercise, questionExercise, responseText, SENTENCE_BUILDING_TAG } from '../shared/exercise.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ContentData, type Passage, type Question } from '../shared/model.ts'
import { buildExplainPrompt, buildSimilarPrompt, parseExplainReply, parseSimilarReply, similarTypes } from '../shared/questionCoach.ts'
import { senseLinks } from '../shared/questionLinks.ts'

function graph(): ContentGraph {
  const parsed = parseExchangeFile({
    format: 'noema',
    version: 2,
    lexemes: [{ id: 'l.en.borrow', lang: 'en', form: 'borrow' }],
    senses: [{ id: 's.borrow', lexemeId: 'l.en.borrow', definitionTranslations: { 'zh-Hant': '借入' } }],
  })
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  const content: ContentData = { ...emptyContent(), ...parsed.value }
  return new ContentGraph(content)
}

const mcq: Question = {
  id: 'q.en.ai.1',
  type: 'mcq',
  lang: 'en',
  prompt: 'Can I ___ your pen?',
  options: ['borrow', 'lend', 'rent'],
  answer: 'borrow',
  explanation: { 'zh-Hant': 'borrow 是借入' },
  links: senseLinks(['s.borrow']),
  source: 'ai',
  tags: [],
}

const passage: Passage = { id: 'pas.en.1', lang: 'en', title: 'At school', body: 'Tom forgot his pen.', senseIds: [], tags: [] }

describe('buildExplainPrompt', () => {
  it('列出題目、選項、正確答案、作答與對錯，並要求針對錯誤解析', () => {
    const prompt = buildExplainPrompt(graph(), { question: mcq, userAnswer: 'lend', correct: false, systemLang: 'zh-Hant' })
    expect(prompt).toContain('Can I ___ your pen?')
    expect(prompt).toContain('borrow / lend / rent')
    expect(prompt).toContain('正確答案：borrow')
    expect(prompt).toContain('學習者的作答：lend（答錯）')
    expect(prompt).toContain('題庫裡的簡短解析：borrow 是借入')
    expect(prompt).toContain('- borrow：借入')
    expect(prompt).toContain('用中文（繁體）解說')
    expect(prompt).not.toContain('學習者的追問')
  })

  it('有追問時先回答追問；附上文章；說明跟著介面語言', () => {
    const prompt = buildExplainPrompt(graph(), { question: mcq, passage, followup: 'lend 什麼時候用？', systemLang: 'zh-Hant' })
    expect(prompt).toContain('## 學習者的追問\nlend 什麼時候用？')
    expect(prompt).toContain('0. 學習者有追問')
    expect(prompt).toContain('Tom forgot his pen.')
    expect(prompt).toContain('（沒有作答）')
    const en = buildExplainPrompt(graph(), { question: mcq, userAnswer: 'borrow', correct: true, systemLang: 'en' }, 'en')
    expect(en).toContain("Learner's answer: borrow（correct）")
  })

  it('填空題說明 {{ }} 是答案，並逐格列出', () => {
    const blank: Question = { ...mcq, type: 'fill_in_blank', prompt: 'I {{borrowed|borrowed}} a pen and {{returned}} it.', options: undefined, answer: undefined }
    const prompt = buildExplainPrompt(graph(), { question: blank, userAnswer: 'I lent a pen and ＿＿ it.', correct: false, systemLang: 'zh-Hant' })
    expect(prompt).toContain('{{ }} 裡是空格的正確答案')
    expect(prompt).toContain('(1) borrowed | borrowed  (2) returned')
  })
})

describe('parseExplainReply', () => {
  it('接受一般 Markdown、整段包在 ``` 裡、或 { explanation } 的 JSON', () => {
    expect(parseExplainReply('  **borrow** 是借入。\n- lend 是借出  ')).toEqual({ ok: true, text: '**borrow** 是借入。\n- lend 是借出' })
    expect(parseExplainReply('```markdown\n## 解析\nborrow 是借入\n```')).toEqual({ ok: true, text: '## 解析\nborrow 是借入' })
    expect(parseExplainReply('{"explanation": "borrow 是借入"}')).toEqual({ ok: true, text: 'borrow 是借入' })
  })

  it('回答中間的程式碼區塊不拆掉；空的回答報錯', () => {
    const text = '說明\n```\nI borrow\n```\n結尾'
    expect(parseExplainReply(text)).toEqual({ ok: true, text })
    expect(parseExplainReply('  \n ')).toMatchObject({ ok: false, issues: [{ path: '(回答)' }] })
    expect(parseExplainReply('```\n\n```')).toMatchObject({ ok: false })
  })
})

describe('buildSimilarPrompt', () => {
  it('沿用出題的規則與輸出格式，加上原題、作答與答錯的規則', () => {
    const prompt = buildSimilarPrompt(graph(), { question: mcq, userAnswer: 'lend', correct: false, count: 3, systemLang: 'zh-Hant' })
    expect(prompt).toContain('最多 3 題類似題')
    expect(prompt).toContain('"format": "noema"')
    expect(prompt).toContain('senseId: s.borrow')
    expect(prompt).toContain('## 原題')
    expect(prompt).toContain('學習者的作答：lend（答錯）')
    expect(prompt).toContain('學習者這題答錯')
    expect(prompt).toContain('不要寫 passageId')
    // 題型預設和原題一樣
    expect(prompt).toContain('- mcq（選擇題）')
    expect(prompt).not.toContain('- fill_in_blank（')
  })

  it('答對時提高難度；可以換題型；句子重組固定是改寫題並要求詞塊', () => {
    const right = buildSimilarPrompt(graph(), { question: mcq, correct: true, count: 2, types: ['fill_in_blank'], systemLang: 'zh-Hant' })
    expect(right).toContain('學習者這題答對')
    expect(right).toContain('- fill_in_blank（填空題）')
    const building: Question = { ...mcq, type: 'transform', prompt: 'Ask for a pen.', options: undefined, answer: 'Can I / borrow / your pen', tags: [SENTENCE_BUILDING_TAG] }
    expect(similarTypes({ question: building, types: ['mcq'] })).toEqual(['transform'])
    expect(buildSimilarPrompt(graph(), { question: building, count: 2, systemLang: 'zh-Hant' })).toContain('這是句子重組')
  })
})

describe('parseSimilarReply', () => {
  const request = { question: { ...mcq, passageId: 'pas.en.1' }, count: 3, systemLang: 'zh-Hant' }

  it('解析成題目：補上語言與來源、拿掉 passageId、說明文字存成系統語言', () => {
    const reply = '```json\n{"questions":[{"type":"mcq","prompt":"May I ___ a book?","options":["borrow","lend"],"answer":"borrow","explanation":"借入","senseIds":["s.borrow"],"passageId":"pas.en.1"}]}\n```'
    const result = parseSimilarReply(reply, request, new Set(['s.borrow']))
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.questions).toHaveLength(1)
    expect(result.questions[0]).toMatchObject({ lang: 'en', source: 'ai', explanation: { 'zh-Hant': '借入' } })
    expect(result.questions[0].passageId).toBeUndefined()
    expect(result.file.questions).toEqual(result.questions)
  })

  it('錯誤標到題號；不認得的詞義、不同語言、句子重組沒有詞塊都不收', () => {
    expect(parseSimilarReply('[{"type":"mcq","prompt":"x","options":["a","b"],"answer":"c"}]', request)).toMatchObject({ ok: false, issues: [{ path: '第 1 題 · answer' }] })
    expect(parseSimilarReply('[{"type":"mcq","prompt":"x","options":["a","b"],"answer":"a","senseIds":["s.nope"]}]', request, new Set(['s.borrow']))).toMatchObject({
      ok: false,
      issues: [{ path: '第 1 題 · senseIds[0]' }],
    })
    expect(parseSimilarReply('[{"type":"mcq","lang":"id","prompt":"x","options":["a","b"],"answer":"a"}]', request)).toMatchObject({ ok: false, issues: [{ path: '第 1 題 · lang' }] })
    const building = { question: { ...mcq, type: 'transform' as const, options: undefined, answer: 'a / b', tags: [SENTENCE_BUILDING_TAG] }, count: 2, systemLang: 'zh-Hant' }
    expect(parseSimilarReply('[{"type":"transform","prompt":"Ask.","answer":"Can I borrow it"}]', building)).toMatchObject({ ok: false })
    const ok = parseSimilarReply('[{"type":"transform","prompt":"Ask.","answer":"Can I / borrow / it"}]', building)
    expect(ok).toMatchObject({ ok: true })
    if (ok.ok) expect(ok.questions[0].tags).toContain(SENTENCE_BUILDING_TAG)
  })
})

describe('responseText', () => {
  it('把作答寫成一行：填空題填回句子，沒填的格子是 ＿＿', () => {
    const blank: Question = { ...mcq, type: 'fill_in_blank', prompt: 'I {{borrowed}} a pen and {{returned}} it.', options: undefined, answer: undefined }
    const ex = questionExercise(blank)
    expect(responseText(ex, { kind: 'blank', values: ['lent'] })).toBe('I lent a pen and ＿＿ it.')
    expect(checkExercise(ex, { kind: 'blank', values: ['lent'] })).toBe(false)
    expect(responseText(questionExercise(mcq), { kind: 'choice', value: 'lend' })).toBe('lend')
    expect(responseText(questionExercise(mcq), { kind: 'multi', values: ['a', 'b'] })).toBe('a / b')
  })
})
