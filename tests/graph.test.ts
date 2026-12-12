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
})
