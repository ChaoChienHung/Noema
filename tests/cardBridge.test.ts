import { describe, expect, it } from 'vitest'
import { buildCardPrompt, parseCardReply } from '../shared/cardBridge.ts'

describe('AI 批次新增卡片', () => {
  it('Prompt 不含卡庫，長度只看素材', () => {
    const p = buildCardPrompt({ cardLang: 'id', systemLang: 'zh-Hant', topic: 'makan\nminum', count: 2 })
    expect(p).toContain('makan')
    expect(p).not.toContain('senseId')
  })

  it('解析並整理：拿掉連到自己的關係、同語言的翻譯、重複的卡', () => {
    const reply = '```json\n' + JSON.stringify({
      cards: [
        { form: 'makan', definition: '吃', synonyms: ['santap', 'makan', 'santap'], translations: [{ lang: 'zh-Hant', form: '吃' }, { lang: 'id', form: 'makan' }] },
        { form: 'makan', definition: '吃' },
      ],
    }) + '\n```'
    const result = parseCardReply(reply, { cardLang: 'id' })
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.cards).toHaveLength(1)
    expect(result.cards[0].synonyms).toEqual(['santap'])
    expect(result.cards[0].translations).toEqual([{ lang: 'zh-Hant', form: '吃' }])
  })

  it('壞掉的卡回報第幾張、哪個欄位，整批不算成功', () => {
    const result = parseCardReply({ cards: [{ form: 'a', definition: 'x' }, { form: 'b' }] }, { cardLang: 'id' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0].path).toContain('第 2 張')
  })
})
