import { describe, expect, it } from 'vitest'
import { buildCardPrompt, senseQualityRules } from '../shared/cardBridge.ts'
import { buildEnrichPrompt } from '../shared/enrichBridge.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent } from '../shared/model.ts'
import { matchingSense } from '../shared/packLibrary.ts'
import { buildSenseFillPrompt } from '../shared/senseFillBridge.ts'

const TS = '2026-12-30T00:00:00.000Z'
const example = [{ text: 'He slept in the top bunk.', translations: { 'zh-Hant': '他睡上鋪。' } }]
const graph = new ContentGraph({
  ...emptyContent(),
  lexemes: [{ id: 'l.bunk', lang: 'en', form: 'bunk', createdAt: TS, updatedAt: TS }],
  senses: [
    { id: 's.bed', lexemeId: 'l.bunk', definition: 'A narrow bed.', definitionTranslations: { 'zh-Hant': '固定在牆邊的窄床。' }, examples: example },
    { id: 's.talk', lexemeId: 'l.bunk', definition: 'Foolish talk.', definitionTranslations: { 'zh-Hant': '荒謬的言論。' }, examples: example },
  ],
} as never)

describe('單字卡的品質要求', () => {
  it.each(['zh-Hant', 'en'] as const)('新增、補充（含覆蓋）與 AI 填寫的 Prompt 都附上同一份（%s）', (ui) => {
    const rules = senseQualityRules(ui).join('\n')
    const enrich = { senseIds: ['s.bed'], learnLang: 'en', systemLang: 'zh-Hant' }
    const prompts = [
      buildCardPrompt({ cardLang: 'en', systemLang: 'zh-Hant', topic: 'bunk', count: 2 }, ui),
      buildEnrichPrompt(graph, enrich, ui),
      buildEnrichPrompt(graph, { ...enrich, overwrite: true }, ui),
      buildSenseFillPrompt(graph, { senseId: 's.bed', systemLang: 'zh-Hant' }, ui)!,
    ]
    for (const p of prompts) expect(p).toContain(rules)
  })

  it('補充已有定義的卡，也要列出這個詞的其他意思', () => {
    const p = buildEnrichPrompt(graph, { senseIds: ['s.bed'], learnLang: 'en', systemLang: 'zh-Hant' })
    expect(p).toContain('這個詞的其他意思（不要寫成這些）：荒謬的言論。')
  })
})

describe('字庫的意思對應到卡庫的意思', () => {
  const s = (id: string, definition?: string) => ({ id, lexemeId: 'l', definition, examples: [], tags: [], source: 'manual' }) as never
  it('不照順序猜：多義詞只認 ID 或相同的定義', () => {
    const library = [s('a', 'Foolish talk.'), s('b', 'A narrow bed.')]
    const mine = [s('x', 'A narrow bed.'), s('y', 'To sleep over.')]
    expect(matchingSense(library[0], library, mine)).toBeUndefined()
    expect(matchingSense(library[1], library, mine)).toBe(mine[0])
    expect(matchingSense(s('y'), library, mine)).toBe(mine[1])
  })
  it('兩邊都只有一個意思時才直接對應', () => {
    const one = [s('x', 'One.')]
    expect(matchingSense(s('a', 'Two.'), [s('a', 'Two.')], one)).toBe(one[0])
    expect(matchingSense(s('a', 'Two.'), [s('a'), s('b')], one)).toBeUndefined()
  })
})
