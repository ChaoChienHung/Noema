import { describe, expect, it } from 'vitest'
import { migrateNotes } from '../shared/migrateNotes.ts'
import type { ContentData } from '../shared/model.ts'

const now = '2026-12-16T00:00:00.000Z'
const lex = (id: string, lang: string, form: string) => ({ id, lang, form, tags: [], createdAt: now, updatedAt: now })
const sense = (id: string, lexemeId: string, extra: object) => ({ id, lexemeId, examples: [], tags: [], source: 'manual' as const, ...extra })
const content = (): ContentData => ({
  lexemes: [lex('l.en', 'en', 'acclimate'), lex('l.id', 'id', 'rusa'), lex('l.zh', 'zh-Hant', '鹿')],
  senses: [
    sense('s.en', 'l.en', { note: '美式常用 acclimate (to)' }),
    sense('s.id', 'l.id', { note: 'Kata umum untuk hewan ini.' }),
    sense('s.zh', 'l.zh', { note: '國語的說明' }),
    sense('s.done', 'l.en', { note: '舊的', noteTranslations: { 'zh-Hant': '新的' } }),
  ],
  relations: [],
  symbols: [], grammar: [],
  stories: [],
  passages: [],
  questions: [],
})

describe('用法說明分語言的遷移', () => {
  it('外語詞的中文 note 搬到 noteTranslations；原文 note、中文詞、已經有的不動', () => {
    const { content: out, moved, skipped } = migrateNotes(content(), 'zh-Hant')
    expect(moved.map((m) => m.senseId)).toEqual(['s.en'])
    expect(skipped.map((s) => s.senseId)).toEqual(['s.done'])
    const by = Object.fromEntries(out.senses.map((s) => [s.id, s]))
    expect(by['s.en']).toMatchObject({ noteTranslations: { 'zh-Hant': '美式常用 acclimate (to)' } })
    expect(by['s.en'].note).toBeUndefined()
    expect(by['s.id'].note).toBe('Kata umum untuk hewan ini.')
    expect(by['s.zh'].note).toBe('國語的說明')
    expect(by['s.done']).toMatchObject({ note: '舊的', noteTranslations: { 'zh-Hant': '新的' } })
  })

  it('看不出語言時不搬，列出來', () => {
    const { moved, skipped } = migrateNotes(content(), 'en')
    expect(moved).toEqual([])
    expect(skipped.map((s) => s.reason)).toContain('看不出是哪個語言')
  })
})
