import { describe, expect, it } from 'vitest'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent } from '../shared/model.ts'
import { buildSenseFillPrompt, parseSenseFillReply } from '../shared/senseFillBridge.ts'

const graph = new ContentGraph({
  ...emptyContent(),
  lexemes: [
    { id: 'lex.zh.aidao', lang: 'zh-Hant', form: '哀悼', createdAt: '2026-12-17T00:00:00.000Z' },
    { id: 'lex.id.makan', lang: 'id', form: 'makan', createdAt: '2026-12-17T00:00:00.000Z' },
  ],
  senses: [
    { id: 's.aidao', lexemeId: 'lex.zh.aidao', definition: '悲痛地悼念死者', examples: [] },
    { id: 's.makan', lexemeId: 'lex.id.makan', examples: [] },
  ],
} as never)

describe('AI 填寫', () => {
  it('中文卡請 LLM 用漢語拼音寫這個意思的讀音', () => {
    const p = buildSenseFillPrompt(graph, { senseId: 's.aidao', systemLang: 'zh-Hant' })!
    expect(p).toContain('漢語拼音')
    expect(p).toContain('"pronunciation"')
  })

  it('詞和系統語言不同時要翻譯；同語言時不要', () => {
    const bi = buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant' })!
    expect(bi).toContain('translations 是這個意思在中文（繁體）裡的對應詞')
    const mono = buildSenseFillPrompt(graph, { senseId: 's.aidao', systemLang: 'zh-Hant' })!
    expect(mono).not.toContain('translations')
    const reply = parseSenseFillReply(JSON.stringify({ definition: '吃', translations: ['吃', '用餐'] }))
    expect(reply.ok && reply.fill.translations).toEqual(['吃', '用餐'])
  })

  it('照拼寫就讀得出來的語言不要讀音', () => {
    const p = buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant' })!
    expect(p).not.toContain('pronunciation')
    expect(p).not.toContain('漢語拼音')
  })

  it('解析讀音；空字串當成沒寫', () => {
    const ok = parseSenseFillReply(JSON.stringify({ definition: '悼念', pronunciation: 'āi dào' }))
    expect(ok.ok && ok.fill.pronunciation).toBe('āi dào')
    const empty = parseSenseFillReply(JSON.stringify({ definition: '悼念', pronunciation: '' }))
    expect(empty.ok && empty.fill.pronunciation).toBeUndefined()
  })
})
