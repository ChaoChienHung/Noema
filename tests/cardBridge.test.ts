import { describe, expect, it } from 'vitest'
import { buildCardPrompt, parseCardReply } from '../shared/cardBridge.ts'
import { parseSenseFillReply } from '../shared/senseFillBridge.ts'

describe('AI 批次新增卡片', () => {
  it('asks for a topic when none is given', () => {
    const req = { cardLang: 'en', systemLang: 'zh-Hant', count: 5 }
    expect(buildCardPrompt({ ...req, topic: '  ' })).toContain('還沒有主題')
    expect(buildCardPrompt({ ...req, topic: 'cooking' })).not.toContain('還沒有主題')
  })

  it('Prompt 不含卡庫，長度只看素材', () => {
    const p = buildCardPrompt({ cardLang: 'id', systemLang: 'zh-Hant', topic: 'makan\nminum', count: 2 })
    expect(p).toContain('makan')
    expect(p).not.toContain('senseId')
  })

  it('張數是上限：素材只有一個詞時不湊數', () => {
    const zh = buildCardPrompt({ cardLang: 'en', systemLang: 'zh-Hant', topic: 'cherish', count: 10 })
    expect(zh).toContain('最多 10 張')
    expect(zh).toContain('不要為了湊數')
    expect(zh).not.toContain('做 10 張')
    expect(buildCardPrompt({ cardLang: 'en', systemLang: 'zh-Hant', topic: 'cherish', count: 10 }, 'en')).toContain('at most 10')
  })

  it('原文定義一定用卡片語言，不可以寫成英文', () => {
    const req = { cardLang: 'id', systemLang: 'zh-Hant', topic: 'makan', count: 1 }
    expect(buildCardPrompt(req)).toContain('整句一定要用Bahasa Indonesia寫，不可以用其他語言（包括英文）')
    expect(buildCardPrompt(req, 'en')).toContain('write the whole sentence in Bahasa Indonesia, never in any other language (English included)')
    // 英文卡的原文就是英文；卡片語言和系統語言一樣時沒有原文定義
    const en = buildCardPrompt({ ...req, cardLang: 'en' })
    expect(en).toContain('整句一定要用English寫')
    expect(en).not.toContain('包括英文')
    expect(buildCardPrompt({ ...req, systemLang: 'id' })).not.toContain('originalDefinition')
  })

  it('讀音依卡片語言的標音方式：中文拼音、英文 IPA，印尼文不用寫', () => {
    expect(buildCardPrompt({ cardLang: 'zh-Hant', systemLang: 'en', topic: '哀悼', count: 1 })).toContain('注音符號')
    expect(buildCardPrompt({ cardLang: 'en', systemLang: 'zh-Hant', topic: 'cherish', count: 1 }, 'en')).toContain('IPA between slashes')
    const id = buildCardPrompt({ cardLang: 'id', systemLang: 'zh-Hant', topic: 'makan', count: 1 })
    expect(id).toContain('不用寫 pronunciation')
    expect(id).not.toContain('"pronunciation"')
  })

  it('語體：Prompt 有要求，寫錯的值當成沒寫', () => {
    for (const lang of ['zh-Hant', 'en'] as const) {
      const p = buildCardPrompt({ cardLang: 'en', systemLang: 'zh-Hant', topic: 'abate', count: 1 }, lang)
      expect(p).toMatch(/register .*formal.*neutral.*informal/)
      expect(p).toContain('"register": "neutral"')
    }
    const result = parseCardReply({ cards: [{ form: 'abate', definition: '減弱', register: 'formal' }, { form: 'big', definition: '大', register: '正式' }] }, { cardLang: 'en' })
    expect(result.ok && result.cards.map((c) => c.register)).toEqual(['formal', undefined])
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

  it('contrasts 自動排除已出現在 synonyms 或 antonyms 的詞（批次新增與單卡填寫）', () => {
    const batch = parseCardReply(
      {
        cards: [
          {
            form: 'fabulize',
            definition: '虛構',
            synonyms: ['fictionalize', 'fabricate'],
            antonyms: ['verify'],
            contrasts: ['Fictionalize', 'verify', 'fable'],
          },
        ],
      },
      { cardLang: 'en' },
    )
    if (!batch.ok) throw new Error(JSON.stringify(batch.issues))
    expect(batch.cards[0].contrasts).toEqual(['fable'])

    const fill = parseSenseFillReply(
      JSON.stringify({
        definition: '虛構',
        synonyms: ['fictionalize'],
        antonyms: ['verify'],
        contrasts: ['fictionalize', 'Verify', 'fable'],
      }),
    )
    if (!fill.ok) throw new Error(JSON.stringify(fill.issues))
    expect(fill.fill.contrasts).toEqual(['fable'])
  })
})
