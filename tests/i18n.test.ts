import { describe, expect, it } from 'vitest'
import { defineMessages, messagesFor, uiLangOf } from '../shared/i18n.ts'

describe('介面語言', () => {
  it('依系統語言選擇介面，未翻譯的訊息回退英文', () => {
    expect(uiLangOf('zh-Hant')).toBe('zh-Hant')
    expect(uiLangOf('en')).toBe('en')
    expect(uiLangOf('id')).toBe('id')
    expect(uiLangOf('ko')).toBe('ko')
    const M = defineMessages({ 'zh-Hant': { n: (k: number) => `${k} 張` }, en: { n: (k: number) => `${k} cards` } })
    expect(messagesFor(M, 'ko').n(2)).toBe('2 cards')
    expect(messagesFor(M, 'zh-Hant').n(2)).toBe('2 張')
    const translated = defineMessages({ 'zh-Hant': '關閉', en: 'Close', id: 'Tutup', ko: '닫기' })
    expect(messagesFor(translated, 'id-ID')).toBe('Tutup')
    expect(messagesFor(translated, 'ko-KR')).toBe('닫기')
    expect(uiLangOf('fr')).toBe('en')
  })
})
