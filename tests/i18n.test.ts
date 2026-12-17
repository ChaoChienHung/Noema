import { describe, expect, it } from 'vitest'
import { defineMessages, messagesFor, uiLangOf } from '../shared/i18n.ts'

describe('介面語言', () => {
  it('中文用中文，其他系統語言先用英文', () => {
    expect(uiLangOf('zh-Hant')).toBe('zh-Hant')
    expect(uiLangOf('en')).toBe('en')
    expect(uiLangOf('id')).toBe('en')
    expect(uiLangOf('ko')).toBe('en')
    const M = defineMessages({ 'zh-Hant': { n: (k: number) => `${k} 張` }, en: { n: (k: number) => `${k} cards` } })
    expect(messagesFor(M, 'ko').n(2)).toBe('2 cards')
    expect(messagesFor(M, 'zh-Hant').n(2)).toBe('2 張')
  })
})
