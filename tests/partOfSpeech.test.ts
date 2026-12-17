import { describe, expect, it } from 'vitest'
import { extractPartOfSpeech, splitPartOfSpeech, splitPronunciation } from '../shared/partOfSpeech.ts'
import { lexemeSchema, senseSchema } from '../shared/model.ts'

const sense = (extra: object) => senseSchema.parse({ id: 'sense.x', lexemeId: 'lex.x', ...extra })

describe('定義開頭的詞性', () => {
  it('認得中文與英文縮寫，其他括號不動', () => {
    expect(splitPartOfSpeech('（動詞）充分利用')).toEqual({ partOfSpeech: 'verb', text: '充分利用' })
    expect(splitPartOfSpeech('(n.) a feat')).toEqual({ partOfSpeech: 'noun', text: 'a feat' })
    expect(splitPartOfSpeech('（液體）流出')).toEqual({ text: '（液體）流出' })
    expect(splitPartOfSpeech('（名詞）')).toEqual({ text: '（名詞）' })
  })

  it('搬進 partOfSpeech；矛盾或沒有時不動', () => {
    const s = sense({ definition: 'a feat', definitionTranslations: { 'zh-Hant': '（名詞）壯舉' } })
    expect(extractPartOfSpeech(s)).toMatchObject({ partOfSpeech: 'noun', definition: 'a feat', definitionTranslations: { 'zh-Hant': '壯舉' } })
    const conflict = sense({ definition: '(v.) use', definitionTranslations: { 'zh-Hant': '（名詞）壯舉' } })
    expect(extractPartOfSpeech(conflict)).toBe(conflict)
    const plain = sense({ definition: 'use' })
    expect(extractPartOfSpeech(plain)).toBe(plain)
  })

  it('照詞性分開寫的讀音拆到各個意思', () => {
    const base = lexemeSchema.parse({ id: 'lex.x', lang: 'en', form: 'exploit', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' })
    const lex = { ...base, pronunciation: '/ɪkˈsplɔɪt/ (v.); /ˈeksplɔɪt/ (n.)' }
    const v = sense({ id: 'sense.v', partOfSpeech: 'verb' })
    const n = sense({ id: 'sense.n', partOfSpeech: 'noun' })
    const split = splitPronunciation(lex, [v, n])!
    expect('pronunciation' in split.lexeme).toBe(false)
    expect(split.senses.map((s) => s.pronunciation)).toEqual(['/ɪkˈsplɔɪt/', '/ˈeksplɔɪt/'])
    // 有意思沒有詞性、或只有一段讀音：不動
    expect(splitPronunciation(lex, [v, sense({ id: 'sense.y' })])).toBeUndefined()
    expect(splitPronunciation({ ...base, pronunciation: '/ˈsɜːrfɪs/' }, [v])).toBeUndefined()
  })
})
