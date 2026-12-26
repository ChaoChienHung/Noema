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
  it('中文卡請 LLM 用注音寫這個意思的讀音', () => {
    const p = buildSenseFillPrompt(graph, { senseId: 's.aidao', systemLang: 'zh-Hant' })!
    expect(p).toContain('注音符號')
    expect(p).toContain('"pronunciation"')
  })

  it('詞和系統語言不同時要翻譯；同語言時不要', () => {
    const bi = buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant' })!
    expect(bi).toContain('translations 是這個意思在中文（繁體）裡的對應詞')
    expect(bi).toContain('不加尾綴「的」')
    const mono = buildSenseFillPrompt(graph, { senseId: 's.aidao', systemLang: 'zh-Hant' })!
    expect(mono).not.toContain('translations')
    const reply = parseSenseFillReply(JSON.stringify({ definition: '吃', translations: ['吃', '用餐'] }))
    expect(reply.ok && reply.fill.translations).toEqual(['吃', '用餐'])
  })

  it('原文定義一定用卡片語言；目前寫成別的語言時要改寫', () => {
    const zh = buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant' })!
    expect(zh).toMatch(/整句一定要用(.+)寫，不可以用其他語言（包括英文）。目前的原文定義如果不是\1，改寫成\1。/)
    expect(buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant' }, 'en')).toContain('never in any other language (English included)')
    expect(buildSenseFillPrompt(graph, { senseId: 's.aidao', systemLang: 'zh-Hant' })).not.toContain('originalDefinition')
  })

  it('照拼寫就讀得出來的語言不要讀音', () => {
    const p = buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant' })!
    expect(p).not.toContain('pronunciation')
    expect(p).not.toContain('注音符號')
  })

  it('解析讀音；空字串當成沒寫', () => {
    const ok = parseSenseFillReply(JSON.stringify({ definition: '悼念', pronunciation: 'āi dào' }))
    expect(ok.ok && ok.fill.pronunciation).toBe('āi dào')
    const empty = parseSenseFillReply(JSON.stringify({ definition: '悼念', pronunciation: '' }))
    expect(empty.ok && empty.fill.pronunciation).toBeUndefined()
  })

  it('Prompt 包含同義、反義、容易混淆，並強調沒有不要硬湊，也會帶入已有的關係', () => {
    const withRels = new ContentGraph({
      ...emptyContent(),
      lexemes: [
        { id: 'lex.zh.aidao', lang: 'zh-Hant', form: '哀悼', createdAt: '2026-12-17T00:00:00.000Z' },
        { id: 'lex.zh.daonian', lang: 'zh-Hant', form: '悼念', createdAt: '2026-12-17T00:00:00.000Z' },
      ],
      senses: [
        { id: 's.aidao', lexemeId: 'lex.zh.aidao', definition: '悲痛地悼念死者', examples: [] },
        { id: 's.daonian', lexemeId: 'lex.zh.daonian', definition: '懷念死者', examples: [] },
      ],
      relations: [{ from: 's.aidao', to: 's.daonian', type: 'synonym' }],
    } as never)
    const zh = buildSenseFillPrompt(withRels, { senseId: 's.aidao', systemLang: 'zh-Hant' }, 'zh-Hant')!
    expect(zh).toContain('synonyms（同義詞）、antonyms（反義詞）、contrasts（容易混淆')
    expect(zh).toContain('不要硬湊')
    expect(zh).toContain('- 同義詞：悼念')
    expect(zh).toContain('"synonyms"')
    expect(zh).toContain('"antonyms"')
    expect(zh).toContain('"contrasts"')

    const en = buildSenseFillPrompt(withRels, { senseId: 's.aidao', systemLang: 'zh-Hant' }, 'en')!
    expect(en).toContain("don't force it")
    expect(en).toContain('- Synonyms: 悼念')
  })

  it('解析同義、反義、容易混淆；沒寫時預設空陣列', () => {
    const ok = parseSenseFillReply(
      JSON.stringify({ definition: '悲痛地悼念死者', synonyms: ['悼念', '追悼'], antonyms: ['慶賀'], contrasts: ['哀痛'] }),
    )
    expect(ok.ok && ok.fill.synonyms).toEqual(['悼念', '追悼'])
    expect(ok.ok && ok.fill.antonyms).toEqual(['慶賀'])
    expect(ok.ok && ok.fill.contrasts).toEqual(['哀痛'])

    const bare = parseSenseFillReply(JSON.stringify({ definition: '悲痛地悼念死者' }))
    expect(bare.ok && bare.fill.synonyms).toEqual([])
    expect(bare.ok && bare.fill.antonyms).toEqual([])
    expect(bare.ok && bare.fill.contrasts).toEqual([])
    expect(bare.ok && bare.fill.collocations).toEqual([])
  })

  it('Prompt 與解析支援 collocations（純短片語陣列）', () => {
    const p = buildSenseFillPrompt(graph, { senseId: 's.makan', systemLang: 'zh-Hant', current: { collocations: ['makan siang'] } })!
    expect(p).toContain('"collocations"')
    expect(p).toContain('- 目前的搭配詞：makan siang')
    const ok = parseSenseFillReply(
      JSON.stringify({ definition: '吃', collocations: ['makan malam', 'makan pagi'] }),
    )
    expect(ok.ok && ok.fill.collocations).toEqual(['makan malam', 'makan pagi'])
  })
})
