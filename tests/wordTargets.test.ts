import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, type ReviewState } from '../shared/model.ts'
import { review, startState } from '../shared/srs.ts'
import { weakWordTargets } from '../src/wordTargets.ts'

const forms = ['alpha', 'beta', 'gamma', 'delta']
function graphOf() {
  const parsed = parseExchangeFile({
    format: 'noema',
    version: 2,
    lexemes: forms.map((form) => ({ id: `lex.en.${form}`, lang: 'en', form })),
    senses: forms.map((form) => ({ id: `sense.en.${form}`, lexemeId: `lex.en.${form}`, definitionTranslations: { en: `${form} def` } })),
  })
  if (!parsed.ok) throw new Error('fixture')
  return new ContentGraph({ ...emptyContent(), ...parsed.value })
}

describe('出題想用到的詞', () => {
  it('複習中的排前面，再依熟練度由低到高；沒有進度與封存的排後面', () => {
    const graph = graphOf()
    const now = new Date('2026-12-19T00:00:00Z')
    const item = (form: string) => ({ itemType: 'sense' as const, itemId: `sense.en.${form}` })
    // beta：複習中、答對很多次（熟）；gamma：複習中、忘了（不熟）；delta：封存
    let beta: ReviewState = startState(item('beta'), now)
    for (let i = 0; i < 4; i++) beta = review(beta, item('beta'), 3, new Date(now.getTime() + i * 30 * 864e5))
    const gamma = review(startState(item('gamma'), now), item('gamma'), 1, now)
    const delta = { ...review(undefined, item('delta'), 1, now), archived: true as const }
    const order = weakWordTargets(graph, [beta, gamma, delta], 'en', { systemLang: 'en' } as never, '2026-12-20').map((w) => w.form)
    expect(order).toEqual(['gamma', 'beta', 'alpha', 'delta'])
    // 還沒到期的往後排，即使比較不熟
    const early = weakWordTargets(graph, [{ ...beta, dueDate: '2026-12-19' }, gamma, delta], 'en', { systemLang: 'en' } as never, '2026-12-19')
    expect(early.map((w) => [w.form, w.waiting]).slice(0, 2)).toEqual([['beta', false], ['gamma', true]])
  })
})
