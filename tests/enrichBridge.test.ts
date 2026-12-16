import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { buildEnrichPrompt, enrichedSense, needsEnrichment, parseEnrichReply } from '../shared/enrichBridge.ts'
import { ContentGraph } from '../shared/graph.ts'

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
})
