import { describe, expect, it } from 'vitest'
import { addTag, matchesTags, NO_TAG, tagCounts, userTags } from '../shared/tags.ts'

describe('標籤', () => {
  it('系統標籤（新增方式、語言名稱）不算使用者標籤', () => {
    expect(userTags(['manual', 'ai-made', 'English', 'GRE', '國文'])).toEqual(['GRE', '國文'])
  })
  it('統計數量：多到少、同數量照名稱，系統標籤不列', () => {
    expect(tagCounts([['GRE', 'manual'], ['GRE', 'TOEFL'], ['ai-made'], ['TOEFL', 'TOEFL']])).toEqual([
      { tag: 'GRE', count: 2 },
      { tag: 'TOEFL', count: 2 },
    ])
  })
  it('篩選：undefined 不篩；選了標籤看有沒有任一個；「沒有標籤」只看系統標籤以外', () => {
    expect(matchesTags(['manual'], undefined)).toBe(true)
    expect(matchesTags(['GRE', 'manual'], ['GRE'])).toBe(true)
    expect(matchesTags(['TOEFL'], ['GRE'])).toBe(false)
    expect(matchesTags(['manual'], ['GRE'])).toBe(false)
    expect(matchesTags(['manual'], ['GRE', NO_TAG])).toBe(true)
    expect(matchesTags([], [])).toBe(false)
  })
  it('新增：去空白、不重複、空的不加', () => {
    expect(addTag(['manual'], '  GRE  ')).toEqual(['manual', 'GRE'])
    expect(addTag(['GRE'], 'GRE')).toEqual(['GRE'])
    expect(addTag(['GRE'], '   ')).toEqual(['GRE'])
  })
})
