import { describe, expect, it } from 'vitest'
import { activateCards } from '../shared/activateCards.ts'
import type { ContentData, ReviewState } from '../shared/model.ts'

const now = '2026-12-16T00:00:00.000Z'
const lex = (id: string, lang: string) => ({ id, lang, form: id, tags: [], createdAt: now, updatedAt: now })
const content: ContentData = {
  lexemes: [lex('l.id', 'id'), lex('l.zh', 'zh-Hant'), lex('l.en', 'en')],
  senses: [
    { id: 's.id', lexemeId: 'l.id', tags: [], definitionTranslations: { 'zh-Hant': '鹿' }, examples: [], source: 'manual' },
    { id: 's.id2', lexemeId: 'l.id', tags: [], definition: 'tanpa terjemahan', examples: [], source: 'manual' },
    { id: 's.zh', lexemeId: 'l.zh', tags: [], definition: '有定義的中文詞', examples: [], source: 'manual' },
    { id: 's.en', lexemeId: 'l.en', tags: [], definitionTranslations: { 'zh-Hant': '已經在學' }, examples: [], source: 'manual' },
  ],
  relations: [],
  symbols: [], grammar: [],
  stories: [],
  passages: [],
  questions: [],
}
const learning: ReviewState = { itemType: 'sense', itemId: 's.en', difficulty: 5, intervalDays: 6, reps: 2, dueDate: '2026-12-20' }

describe('卡庫的一次性轉換', () => {
  it('只轉外語、有系統語言定義、沒有進度的卡；系統語言的詞、缺資料、已有進度的不動', () => {
    const { progress, activated } = activateCards(content, [learning], 'zh-Hant', new Date(2026, 11, 16))
    expect(activated.map((w) => w.sense.id)).toEqual(['s.id'])
    expect(progress).toEqual([learning, { itemType: 'sense', itemId: 's.id', intervalDays: 0, reps: 0, dueDate: '2026-12-16' }])
  })
})
