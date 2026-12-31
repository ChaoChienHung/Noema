import { placeholderIds } from '../shared/placeholders.ts'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import type { AiCard } from '../shared/cardBridge.ts'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { buildBatchDraft, planBatch, previewBatch } from '../src/cardBatch.ts'
import { toExchangeFile } from '../src/wordDraft.ts'

const parsed = parseExchangeFile(JSON.parse(await readFile('tests/fixtures/sample-food.json', 'utf8')))
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
const graph = new ContentGraph(parsed.value)

const card = (form: string, extra: Partial<AiCard> = {}): AiCard => ({
  form,
  definition: `${form} 的定義`,
  collocations: [],
  examples: [],
  translations: [],
  synonyms: [],
  antonyms: [],
  contrasts: [],
  family: [],
  ...extra,
})

describe('AI 批次新增卡片：預覽與寫入', () => {
  const cards = [
    card('huge', {
      register: 'informal',
      synonyms: ['enormous', 'big'],
      antonyms: ['tiny'],
      translations: [{ lang: 'zh-Hant', form: '飯' }],
      examples: [{ text: 'A huge dog.', translation: '一隻大狗。' }, { text: 'Huge news.' }],
    }),
    card('enormous', { synonyms: ['huge', 'gigantic'] }),
    card('rice', { contrasts: ['gigantic'] }),
  ]
  const items = planBatch(graph, cards, 'en')

  it('預設連法：同一批的卡、卡庫唯一的意思、多個意思待確認、沒有就新增', () => {
    const choice = (i: number, form: string) => items[i].links.find((l) => l.form === form)!.choice
    expect(choice(0, 'enormous')).toEqual({ kind: 'batch', index: 1 })
    expect(choice(0, 'big')).toEqual({ kind: 'existing', senseId: 'sense.en.big' })
    expect(choice(0, '飯')).toEqual({ kind: 'unsure' })
    expect(choice(0, 'tiny')).toEqual({ kind: 'new' })
  })

  it('預覽圖：每張卡（含沒收下的）看得到內容與關係，不動到卡庫', () => {
    const before = graph.content.senses.length
    const some = items.map((item, i) => ({ ...item, accepted: i !== 1 }))
    const { graph: preview, senseIds } = previewBatch(graph, some, 'en', 'zh-Hant')
    expect(senseIds.map((id) => preview.word(id!)?.lexeme.form)).toEqual(['huge', 'enormous', 'rice'])
    expect(preview.neighbors(senseIds[0]!).map((n) => n.lexeme.form).sort()).toEqual(['big', 'enormous', 'tiny', '飯'])
    expect(graph.content.senses).toHaveLength(before)
  })

  it('組成能匯入的 Draft：例句、翻譯、同一批互連、新詞只建一次、沒選的先連成待確認', () => {
    const { draft, senseIds, placeholders, unsure, skipped } = buildBatchDraft(graph, items, 'en', 'zh-Hant')
    expect(parseExchangeFile(toExchangeFile(draft)).ok).toBe(true)
    const huge = draft.senses.find((s) => s.id === senseIds[0])!
    expect(huge).toMatchObject({ definitionTranslations: { 'zh-Hant': 'huge 的定義' }, source: 'ai' })
    expect(huge.examples).toEqual([{ text: 'A huge dog.', translations: { 'zh-Hant': '一隻大狗。' } }, { text: 'Huge news.' }])
    // rice 已經有了：成為它的新意思，不另建詞
    expect(draft.lexemes.some((l) => l.form === 'rice')).toBe(false)
    expect(draft.senses.find((s) => s.id === senseIds[2])!.lexemeId).toBe('lex.en.rice')
    // huge↔enormous 兩邊都寫了，只存一條；gigantic 兩張卡都提到，只新增一張
    const pair = [senseIds[0], senseIds[1]].sort()
    expect(draft.relations.filter((r) => [r.from, r.to].sort().join() === pair.join())).toHaveLength(1)
    expect(draft.lexemes.filter((l) => l.form === 'gigantic')).toHaveLength(1)
    expect(draft.lexemes.find((l) => l.form === 'huge')?.tags).toBeUndefined()
    // 關係另一端新建的詞是未註冊的詞：id 由語言＋拼法推出，不放卡庫
    expect(draft.lexemes.find((l) => l.form === 'gigantic')?.id).toBe(placeholderIds('en', 'gigantic').lexemeId)
    expect(placeholders).toBe(2) // tiny、gigantic
    expect(unsure).toBe(1) // 飯 有好幾個意思：接到未註冊的詞，不加新的意思
    expect(skipped).toBe(0)
    const rice = placeholderIds('zh-Hant', '飯')
    expect(draft.senses.find((s) => s.id === rice.senseId)?.lexemeId).toBe(rice.lexemeId)
    expect(draft.relations.some((r) => r.from === rice.senseId || r.to === rice.senseId)).toBe(true)
  })

  it('語體存進卡片，沒寫的不補', () => {
    const { draft } = buildBatchDraft(graph, items, 'en', 'zh-Hant')
    expect(draft.senses.slice(0, 2).map((s) => s.register)).toEqual(['informal', undefined])
  })

  it('沒收下的卡不寫，連到它的關係也略過', () => {
    const next = items.map((item, i) => (i === 1 ? { ...item, accepted: false } : item))
    const { draft, senseIds, skipped } = buildBatchDraft(graph, next, 'en', 'zh-Hant')
    expect(senseIds[1]).toBeUndefined()
    expect(draft.lexemes.some((l) => l.form === 'enormous')).toBe(false)
    expect(skipped).toBe(1) // enormous
  })
})
