import { describe, expect, it } from 'vitest'
import { checkExercise, joinChunks, questionExercise, questionSupportsSystemLang, SENTENCE_BUILDING_TAG } from '../shared/exercise.ts'
import { buildBuildingSet, buildClozeSet, buildReadingPrompt, clozePool, buildReadingSet, CLOZE_TAG, parseBuildingReply, parseChatResults, parseReadingReply, passageVisibleIn } from '../shared/readingBridge.ts'
import { questionChanges } from '../shared/practiceFeedback.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

describe('閱讀出題（readingBridge）', () => {
  it('Prompt 依模式寫出要求；用既有文章時附上文章、不問主題', () => {
    const fresh = buildReadingPrompt({ kind: 'reading', lang: 'en', systemLang: 'zh-Hant', count: 3, types: ['mcq', 'transform'], notes: '咖啡廳情境' })
    expect(fresh).toContain('題數：3')
    expect(fresh).toContain('## 其他要求\n咖啡廳情境')
    expect(fresh).toContain('transform（')
    const old = buildReadingPrompt({ kind: 'reading', lang: 'en', systemLang: 'zh-Hant', count: 2, passage: { title: 'At the Café', body: 'Tom orders tea.' } })
    expect(old).toContain('Tom orders tea.')
    expect(old).not.toContain('主題：')
    // 素材沒有標題：請 LLM 取一個
    expect(buildReadingPrompt({ kind: 'reading', lang: 'en', systemLang: 'zh-Hant', count: 2, passage: { body: 'Tom orders tea.' } })).toContain('passage.title')
    expect(buildReadingPrompt({ kind: 'cloze', lang: 'en', systemLang: 'zh-Hant', count: 6, distractors: 2 })).toContain('2 個 distractors')
    expect(buildReadingPrompt({ kind: 'cloze', lang: 'en', systemLang: 'zh-Hant', count: 6 })).toContain('空格數：6')
    expect(buildReadingPrompt({ kind: 'building', lang: 'en', systemLang: 'zh-Hant', count: 5 })).toContain('/')
  })

  it('閱讀測驗：題目掛到文章，並帶著系統語言（別的系統語言看不到，文章也跟著不顯示）', () => {
    const r = buildReadingSet({
      lang: 'en',
      systemLang: 'zh-Hant',
      passage: { title: 'At the Café', body: 'Tom orders tea.' },
      questions: [
        { type: 'mcq', prompt: 'What does Tom order?', options: ['Tea', 'Coffee'], answer: 'Tea' },
        { type: 'transform', prompt: 'Who orders?', answer: 'Tom' },
      ],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.questions.every((q) => q.passageId === r.passage.id)).toBe(true)
    expect(r.questions.every((q) => questionSupportsSystemLang(q, 'zh-Hant') && !questionSupportsSystemLang(q, 'en'))).toBe(true)
    expect(passageVisibleIn(r.passage, r.questions, 'zh-Hant')).toBe(true)
    expect(passageVisibleIn(r.passage, r.questions, 'en')).toBe(false)
    // 選擇題畫面上仍是統一的作答說明；簡答題用「依文章回答」
    expect(questionExercise(r.questions[1], { graph: undefined as never, systemLang: 'zh-Hant' }).instruction).toBe('依文章回答')
  })

  it('克漏字：文章標 cloze、內文顯示＿＿，題目是含 {{答案}} 的全文', () => {
    const r = buildClozeSet({ lang: 'en', systemLang: 'zh-Hant', title: 'Market', body: 'I {{went|walked}} to the market and {{bought}} fruit.' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.passage!.tags).toContain(CLOZE_TAG)
    expect(r.passage!.body).toBe('I ＿＿ to the market and ＿＿ fruit.')
    expect(r.questions[0]).toMatchObject({ type: 'fill_in_blank', passageId: r.passage!.id })
    expect(r.questions[0].options).toEqual(['went', 'bought'])
    expect(buildClozeSet({ lang: 'en', systemLang: 'zh-Hant', title: 'x', body: 'no blanks' }).ok).toBe(false)
    // 誘餌詞進詞庫；和可接受寫法相同的不算
    expect(clozePool('I {{went|walked}} and {{bought}} fruit.', ['sold', 'walked', 'run'])).toEqual(['went', 'bought', 'sold', 'run'])
    const ai = parseReadingReply('{"passage":{"title":"Market","body":"I {{went}} home."},"distractors":["ran"]}', { kind: 'cloze', lang: 'en', systemLang: 'zh-Hant' })
    expect(ai.ok && ai.questions[0].options).toEqual(['went', 'ran'])
  })

  it('解析 AI 回答：既有文章沿用原文章', () => {
    const passage = { id: 'pas.en.cafe', lang: 'en', title: 'Café', body: 'Tom orders tea.', senseIds: [], tags: [] }
    const r = parseReadingReply('```json\n{"questions":[{"type":"mcq","prompt":"?","options":["Tea","Milk"],"answer":"Tea"}]}\n```', { kind: 'reading', lang: 'en', systemLang: 'zh-Hant', passage })
    expect(r.ok && r.passage.id).toBe('pas.en.cafe')
    // 素材沒有標題：用 AI 取的標題、原文
    const titled = parseReadingReply('{"passage":{"title":"Tea Time"},"questions":[{"type":"mcq","prompt":"?","options":["Tea","Milk"],"answer":"Tea"}]}', { kind: 'reading', lang: 'en', systemLang: 'zh-Hant', passage: { body: 'Tom orders tea.' } })
    expect(titled.ok && [titled.passage.title, titled.passage.body]).toEqual(['Tea Time', 'Tom orders tea.'])
    expect(parseReadingReply('not json', { kind: 'reading', lang: 'en', systemLang: 'zh-Hant' }).ok).toBe(false)
  })

  it('選定的詞：Prompt 附 senseId；貼回的題目一題只連一個、沒選的不連', () => {
    const words = [{ senseId: 's.tea', text: 'tea（茶）' }]
    for (const kind of ['reading', 'cloze', 'building'] as const) {
      const prompt = buildReadingPrompt({ kind, lang: 'en', systemLang: 'zh-Hant', count: 2, words })
      expect(prompt).toContain('- s.tea: tea（茶）')
      expect(prompt).toContain('"senseIds"')
      const chat = buildReadingPrompt({ kind, lang: 'en', systemLang: 'zh-Hant', count: 2, words, answerIn: 'ai' })
      expect(chat).toContain('- s.tea: tea（茶）')
      expect(chat).toContain('"results"')
      expect(chat).not.toContain('"questions"')
    }
    const o = { lang: 'en', systemLang: 'zh-Hant', targetIds: ['s.tea', 's.milk'] }
    const q = { type: 'mcq', prompt: '?', options: ['Tea', 'Milk'], answer: 'Tea' }
    const r = parseReadingReply(JSON.stringify({ passage: { title: 'T', body: 'B' }, questions: [{ ...q, senseIds: ['s.other', 's.tea', 's.milk'] }, q] }), { ...o, kind: 'reading' })
    expect(r.ok && r.questions.map(senseIdsOf)).toEqual([['s.tea'], []])
    const c = parseReadingReply(JSON.stringify({ passage: { title: 'T', body: '{{tea}} and {{milk}}' }, senseIds: ['s.tea', 's.milk', 's.other'] }), { ...o, kind: 'cloze' })
    expect(c.ok && senseIdsOf(c.questions[0])).toEqual(['s.tea', 's.milk'])
    const b = parseBuildingReply(JSON.stringify({ questions: [{ prompt: 'x', answer: 'I / drink / tea', senseIds: ['s.tea'] }] }), o)
    expect(b.ok && senseIdsOf(b.questions[0])).toEqual(['s.tea'])
  })

  it('在 AI 作答：解析貼回的結果，略過卡庫沒有的詞與格式不對的', () => {
    const reply = '```json\n{"score":{"correct":1,"total":2},"results":[{"senseId":"s.tea","type":"transform","correct":true},{"senseId":"s.milk","type":"mcq","correct":true},{"senseId":"nope","correct":true},{"senseId":"s.tea"}]}\n```'
    const r = parseChatResults(reply, { kind: 'reading', known: (id) => id !== 'nope' })
    if (!r.ok) throw new Error('parse')
    expect(r.score).toEqual({ correct: 1, total: 2 })
    expect(r.skipped).toBe(2)
    expect(questionChanges(r.results).map((x) => [x.senseId, x.verdict])).toEqual([['s.tea', 'mastered'], ['s.milk', 'shaky']])
    expect(parseChatResults('{"questions":[]}', { kind: 'reading', known: () => true }).ok).toBe(false)
  })

  it('句子重組：改寫題＋標籤，點詞塊作答；中文詞塊不加空格', () => {
    const r = buildBuildingSet({ lang: 'en', systemLang: 'zh-Hant', items: [{ prompt: 'Why are you late?', answer: 'The bus / was / stuck | The bus / got / stuck' }] })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const q = r.questions[0]
    expect(q).toMatchObject({ type: 'transform' })
    expect(q.tags).toContain(SENTENCE_BUILDING_TAG)
    const ex = questionExercise(q)
    expect(ex.kind === 'write' && [...ex.chunks!].sort()).toEqual(['The bus', 'stuck', 'was'])
    expect(checkExercise(ex, { kind: 'write', value: joinChunks(['The bus', 'was', 'stuck']) })).toBe(true)
    expect(checkExercise(ex, { kind: 'write', value: 'The bus got stuck' })).toBe(true)
    expect(checkExercise(ex, { kind: 'write', value: 'was The bus stuck' })).toBe(false)
    expect(joinChunks(['我', '昨天', '去了'])).toBe('我昨天去了')
    expect(buildBuildingSet({ lang: 'en', systemLang: 'zh-Hant', items: [{ prompt: 'x', answer: 'no chunks' }] }).ok).toBe(false)
  })
})
