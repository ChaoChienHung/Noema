import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { buildEnrichPrompt, enrichedSense, needsEnrichment, parseEnrichReply } from '../shared/enrichBridge.ts'
import { ContentGraph } from '../shared/graph.ts'
import { placeholderIds } from '../shared/placeholders.ts'
import { enrichLinks, enrichRelationsDraft } from '../src/enrichDraft.ts'

const TS = '2026-12-10T00:00:00.000Z'

function graph() {
  const parsed = parseExchangeFile(
    {
      format: 'noema',
      version: 2,
      lexemes: [
        { id: 'l.id.rusa', lang: 'id', form: 'rusa', createdAt: TS, updatedAt: TS },
        { id: 'l.zh.lu', lang: 'zh-Hant', form: '鹿', createdAt: TS, updatedAt: TS },
        { id: 'l.id.x', lang: 'id', form: 'x', createdAt: TS, updatedAt: TS },
      ],
      senses: [
        { id: 's.rusa', lexemeId: 'l.id.rusa', definitionTranslations: { 'zh-Hant': '鹿' }, examples: [{ text: 'Ada rusa.' }] },
        { id: 's.lu', lexemeId: 'l.zh.lu' },
        { id: 's.x', lexemeId: 'l.id.x' },
      ],
      relations: [{ from: 's.lu', type: 'synonym', to: 's.rusa' }],
    },
    TS,
  )
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return new ContentGraph(parsed.value)
}

describe('補充用法與例句', () => {
  it('只挑有定義、缺用法或例句的詞義', () => {
    const g = graph()
    expect(needsEnrichment(g.word('s.rusa')!, 'zh-Hant')).toBe(true)
    // 沒有定義（鎖住）的先補定義，不在這裡
    expect(needsEnrichment(g.word('s.x')!, 'zh-Hant')).toBe(false)
  })

  it('Prompt 列出詞、定義、翻譯與已有的例句', () => {
    const prompt = buildEnrichPrompt(graph(), { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })
    expect(prompt).toContain('senseId: s.rusa')
    expect(prompt).toContain('翻譯：鹿')
    expect(prompt).toContain('已有例句（不要重複）：Ada rusa.')
  })

  it('解析回答：只收這次的詞義，錯誤指到第幾個', () => {
    const allowed = new Set(['s.rusa'])
    const ok = parseEnrichReply(
      '```json\n{"senses":[{"senseId":"s.rusa","note":"常見於動物園","examples":[{"text":"Rusa itu cepat.","translation":"那隻鹿很快。"}]}]}\n```',
      allowed,
    )
    expect(ok.ok && ok.items[0].examples[0].translation).toBe('那隻鹿很快。')
    const bad = parseEnrichReply('{"senses":[{"senseId":"s.other","note":"…"}]}', allowed)
    expect(!bad.ok && bad.issues[0].path).toBe('第 1 個 · senseId')
  })

  it('併進詞義：已有的用法說明不覆蓋，重複的例句略過', () => {
    const g = graph()
    const word = g.word('s.rusa')!
    const fresh = enrichedSense(word, { senseId: 's.rusa', note: '新的', examples: [] }, 'zh-Hant')
    // 印尼文的詞、系統語言中文：用法說明寫進中文那一份，不是 note（原文）
    expect(fresh?.noteTranslations).toEqual({ 'zh-Hant': '新的' })
    expect(fresh?.note).toBeUndefined()
    const sense = { ...word.sense, noteTranslations: { 'zh-Hant': '原本的' } }
    const next = enrichedSense(
      { ...word, sense },
      { senseId: 's.rusa', note: '新的', examples: [{ text: 'Ada rusa.' }, { text: 'Rusa itu cepat.', translation: '那隻鹿很快。' }] },
      'zh-Hant',
    )
    expect(next?.noteTranslations).toEqual({ 'zh-Hant': '原本的' })
    expect(next?.examples).toEqual([{ text: 'Ada rusa.' }, { text: 'Rusa itu cepat.', translations: { 'zh-Hant': '那隻鹿很快。' } }])
    expect(enrichedSense({ ...word, sense }, { senseId: 's.rusa', note: '新的', examples: [{ text: 'Ada rusa.' }] }, 'zh-Hant')).toBeUndefined()
  })

  it('沒有任何關係的詞義也算要補；Prompt 要相關的詞、列出已有的關係', () => {
    const g = graph()
    const parsed = parseExchangeFile(
      {
        format: 'noema',
        version: 2,
        lexemes: [{ id: 'l.id.kijang', lang: 'id', form: 'kijang', createdAt: TS, updatedAt: TS }],
        senses: [{ id: 's.kijang', lexemeId: 'l.id.kijang', definitionTranslations: { 'zh-Hant': '麂' }, note: 'x', noteTranslations: { 'zh-Hant': '小型鹿' }, examples: [{ text: 'Ada kijang.' }] }],
      },
      TS,
    )
    if (!parsed.ok) throw new Error('bad')
    const g2 = new ContentGraph(parsed.value)
    expect(needsEnrichment(g2.word('s.kijang')!, 'zh-Hant')).toBe(false)
    expect(needsEnrichment(g2.word('s.kijang')!, 'zh-Hant', g2)).toBe(true)
    const prompt = buildEnrichPrompt(g, { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })
    expect(prompt).toContain('synonyms')
    expect(prompt).toContain('translations')
  })

  it('解析相關的詞，接到卡庫已有的詞，沒有的建成未註冊的詞；已連上的不重複', () => {
    const g = graph()
    const reply = JSON.stringify({ senses: [{ senseId: 's.rusa', synonyms: ['kijang', 'rusa'], antonyms: [], contrasts: ['kijang', 'rasa'], translations: ['鹿', '雄鹿'] }] })
    const result = parseEnrichReply(reply, new Set(['s.rusa']))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // contrasts 拿掉已在 synonyms 的 kijang
    expect(result.items[0].contrasts).toEqual(['rasa'])
    const links = enrichLinks(g, result.items[0], 'zh-Hant')
    // 鹿 已經連上、rusa 是自己：都不列
    expect(links.map((l) => [l.kind, l.form, l.existing ?? 'new'])).toEqual([
      ['translation', '雄鹿', 'new'],
      ['synonym', 'kijang', 'new'],
      ['contrast', 'rasa', 'new'],
    ])
    const draft = enrichRelationsDraft(g, links)
    expect(draft.lexemes.map((l) => l.id)).toEqual([
      placeholderIds('zh-Hant', '雄鹿').lexemeId,
      placeholderIds('id', 'kijang').lexemeId,
      placeholderIds('id', 'rasa').lexemeId,
    ])
    expect(draft.relations).toHaveLength(3)
  })

  it('同詞族（選填）：解析成 family 關係，沒寫也照樣收', () => {
    const g = graph()
    const reply = JSON.stringify({ senses: [{ senseId: 's.rusa', family: ['perusaan', 'perusaan'] }] })
    const result = parseEnrichReply(reply, new Set(['s.rusa']))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.items[0].family).toEqual(['perusaan'])
    expect(enrichLinks(g, result.items[0], 'zh-Hant').map((l) => [l.kind, l.form])).toEqual([['family', 'perusaan']])
    expect(buildEnrichPrompt(g, { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })).toContain('family（同詞族，選填）')
  })
})

