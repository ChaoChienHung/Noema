import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { emptyContent, type ContentData } from '../shared/model.ts'
import { remapReviewStates, splitForm, splitMultiWordLexemes } from '../shared/splitForms.ts'

const TS = '2026-12-10T00:00:00.000Z'
const lex = (id: string, lang: string, form: string) => ({ id, lang, form, tags: [], createdAt: TS, updatedAt: TS })
const sense = (id: string, lexemeId: string, extra = {}) => ({ id, lexemeId, examples: [], tags: [], source: 'import' as const, ...extra })

describe('splitForm', () => {
  it('在最外層的分隔符切開，去掉括號說明', () => {
    expect(splitForm('揭穿、駁斥（迷思／假說）')).toEqual(['揭穿', '駁斥'])
    expect(splitForm('列隊行進；（雲）成群飄移')).toEqual(['列隊行進', '成群飄移'])
    expect(splitForm('攝取（量）')).toEqual(['攝取'])
    expect(splitForm('由……組成')).toEqual(['由……組成'])
    expect(splitForm('big; large; big')).toEqual(['big', 'large'])
  })
})

describe('splitMultiWordLexemes', () => {
  function content(): ContentData {
    return {
      ...emptyContent(),
      lexemes: [lex('l.en.debunk', 'en', 'debunk'), lex('l.zh.a', 'zh-Hant', '揭穿、駁斥（迷思）'), lex('l.zh.b', 'zh-Hant', '駁斥'), lex('l.zh.c', 'zh-Hant', '赫然（突然）')],
      senses: [
        sense('s.debunk', 'l.en.debunk', { definition: 'to expose as false' }),
        sense('s.a', 'l.zh.a'),
        sense('s.b', 'l.zh.b'),
        sense('s.c', 'l.zh.c', { definition: '突然地' }),
      ],
      relations: [{ from: 's.a', type: 'synonym', to: 's.debunk' }],
      questions: [],
    }
  }

  it('第一個部分沿用原本的詞，其他部分併進同寫法的詞，關係接到每一個', () => {
    const { content: c, senseMap, split } = splitMultiWordLexemes(content(), TS)
    expect(split).toBe(1)
    expect(c.lexemes.map((l) => l.form).sort()).toEqual(['debunk', '揭穿', '赫然（突然）', '駁斥'])
    expect(senseMap.get('s.a')).toEqual(['s.a', 's.b'])
    expect(c.relations.map((r) => `${r.from} ${r.to}`).sort()).toEqual(['s.a s.debunk', 's.b s.debunk'])
    expect(c.senses.every((s) => !s.note)).toBe(true)
  })

  it('有定義的詞只在有分隔符時才拆；沒有要拆的就原樣回傳', () => {
    const once = splitMultiWordLexemes(content(), TS).content
    const again = splitMultiWordLexemes(once, TS)
    expect(again.split).toBe(0)
    expect(again.content).toBe(once)
  })

  it('進度跟著第一個部分', () => {
    const map = new Map([['s.a', ['s.x', 's.y']]])
    const states = remapReviewStates(
      [{ itemType: 'sense', itemId: 's.a', difficulty: 5, intervalDays: 1, reps: 1, dueDate: '2026-12-20' }],
      map,
    )
    expect(states.map((s) => s.itemId)).toEqual(['s.x'])
  })
})

describe('匯入時自動拆開', () => {
  it('交換格式裡的「A、B」變成兩個詞與兩條翻譯', () => {
    const parsed = parseExchangeFile(
      {
        format: 'noema',
        version: 2,
        lexemes: [lex('l.en.appealing', 'en', 'appealing'), lex('l.zh.x', 'zh-Hant', '吸引人的、有魅力的')],
        senses: [sense('s.en', 'l.en.appealing'), sense('s.zh', 'l.zh.x')],
        relations: [{ from: 's.en', type: 'synonym', to: 's.zh' }],
      },
      TS,
    )
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
    expect(parsed.value.lexemes.map((l) => l.form)).toEqual(['appealing', '吸引人的', '有魅力的'])
    expect(parsed.value.relations).toHaveLength(2)
    // 沒有括號說明時不留註記
    expect(parsed.value.senses.every((s) => !s.note)).toBe(true)
  })
})
