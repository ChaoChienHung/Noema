import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'

const parsed = parseExchangeFile(JSON.parse(await readFile('content/sample-food.json', 'utf8')))
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
const graph = new ContentGraph(parsed.value)
const forms = (xs: { form: string }[]) => xs.map((x) => x.form)

describe('ContentGraph（局部視圖）', () => {
  it('一個詞可以連到多個概念', () => {
    expect(graph.conceptsOf('lex.en.rice').map((c) => c.id)).toEqual([
      'concept.rice_grain',
      'concept.cooked_rice',
      'concept.rice_plant',
    ])
    expect(graph.otherMeanings('lex.zh.fan', 'concept.cooked_rice').map((c) => c.id)).toEqual(['concept.meal'])
  })

  it('同義詞：同語言、共用概念', () => {
    expect(forms(graph.synonyms('lex.en.big'))).toEqual(['large'])
    expect(forms(graph.synonyms('lex.zh.mi'))).toEqual([])
  })

  it('反義詞：一條 opposite_of 讓三種語言都成立', () => {
    expect(forms(graph.antonyms('lex.zh.da'))).toEqual(['小'])
    expect(forms(graph.antonyms('lex.id.kecil'))).toEqual(['besar'])
    expect(forms(graph.antonyms('lex.en.small'))).toEqual(['big', 'large'])
  })

  it('鄰居包含反向的 is_a', () => {
    const n = graph.neighbors('concept.cooked_rice').map((x) => `${x.relation}:${x.concept.id}`)
    expect(n).toEqual(['is_a:concept.rice', 'relates_to:concept.meal'])
    expect(graph.neighbors('concept.rice').every((x) => x.relation === 'is_a_inverse')).toBe(true)
  })

  it('概念拆分由 is_a 推導', () => {
    const rows = graph.split('concept.rice', ['zh-Hant', 'id', 'en'])
    expect(rows.map((r) => [r.concept.id, forms(r.words['zh-Hant']), forms(r.words.id), forms(r.words.en)])).toEqual([
      ['concept.rice_grain', ['米'], ['beras'], ['rice']],
      ['concept.cooked_rice', ['飯'], ['nasi'], ['rice']],
      ['concept.rice_plant', ['稻'], ['padi'], ['rice']],
    ])
    expect(graph.split('concept.water', ['en'])).toEqual([])
  })

  it('單字卡缺什麼：要有學習語言的詞，和用系統語言寫的定義；翻譯是選填', () => {
    expect(graph.missing('concept.cooked_rice', 'en', 'en')).toEqual(['definition'])
    expect(graph.missing('concept.water', 'xx', 'en')).toEqual(['word'])

    const content = structuredClone(parsed.value)
    const sense = content.senses.find((s) => s.conceptId === 'concept.cooked_rice' && s.lexemeId.startsWith('lex.en.'))!
    sense.definition = 'rice that has been cooked'
    // 拿掉中文的詞也不會鎖：翻譯不影響鎖定，只是待填
    content.senses = content.senses.filter((s) => !(s.conceptId === 'concept.cooked_rice' && s.lexemeId.startsWith('lex.zh.')))
    const g = new ContentGraph(content)
    expect(g.missing('concept.cooked_rice', 'en', 'en')).toEqual([])
    expect(g.needsTranslation('concept.cooked_rice', 'en', 'en')).toBe(false)
    expect(g.needsTranslation('concept.cooked_rice', 'en', 'zh-Hant')).toBe(true)
    // 系統語言是中文時，英文的定義不算：要有中文寫的定義
    expect(g.missing('concept.cooked_rice', 'en', 'zh-Hant')).toEqual(['definition'])
    sense.definitionTranslations = { 'zh-Hant': '煮熟的米' }
    const g2 = new ContentGraph(content)
    expect(g2.missing('concept.cooked_rice', 'en', 'zh-Hant')).toEqual([])
    expect(g2.definitionFor('concept.cooked_rice', 'en', 'zh-Hant')).toBe('煮熟的米')
    expect(g2.definitionFor('concept.cooked_rice', 'en', 'en')).toBe('rice that has been cooked')
  })

  it('依寫法找詞：不分大小寫，限定語言', () => {
    expect(graph.lexemesByForm('zh-Hant', ' 飯 ').map((l) => l.id)).toEqual(['lex.zh.fan'])
    expect(graph.lexemesByForm('en', 'RICE').map((l) => l.id)).toEqual(['lex.en.rice'])
    expect(graph.lexemesByForm('id', '飯')).toEqual([])
  })
})
