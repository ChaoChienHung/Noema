import { describe, expect, it } from 'vitest'
import { localizeQuestion, questionMissing, questionSupportsSystemLang, questionTextIn, withQuestionText } from '../shared/questionText.ts'

describe('題目的說明文字（系統語言）', () => {
  it('以語言為鍵：只顯示目前系統語言的版本', () => {
    const q = { hint: { 'zh-Hant': '提示', en: 'hint' }, explanation: { 'zh-Hant': '解析' } }
    expect(questionTextIn(q, 'hint', 'en')).toBe('hint')
    expect(questionTextIn(q, 'explanation', 'en')).toBeUndefined()
    expect(questionMissing(q, 'en')).toEqual(['explanation'])
    expect(questionSupportsSystemLang(q, 'zh-Hant')).toBe(true)
    expect(questionSupportsSystemLang(q, 'en')).toBe(false)
  })

  it('沒有任何說明文字的題目，任何系統語言都能出', () => {
    expect(questionSupportsSystemLang({}, 'ko')).toBe(true)
  })

  it('舊格式的字串：看 systemLang，沒填就是不限', () => {
    expect(questionTextIn({ hint: '提示' }, 'hint', 'en')).toBe('提示')
    expect(questionTextIn({ hint: '提示', systemLang: 'zh-Hant' }, 'hint', 'en')).toBeUndefined()
    expect(questionMissing({ hint: '提示', systemLang: 'zh-Hant' }, 'en')).toEqual(['hint'])
  })

  it('localizeQuestion 把字串搬成以語言為鍵並拿掉 systemLang', () => {
    expect(localizeQuestion({ hint: 'h', explanation: 'e', systemLang: 'ko' }, 'zh-Hant')).toEqual({ hint: { ko: 'h' }, explanation: { ko: 'e' } })
    expect(localizeQuestion({ hint: 'h' }, 'zh-Hant')).toEqual({ hint: { 'zh-Hant': 'h' } })
    const done = { hint: { en: 'h' } }
    expect(localizeQuestion(done, 'zh-Hant')).toBe(done)
  })

  it('withQuestionText 設定或清掉一個語言，其他語言保留', () => {
    const q = withQuestionText({ hint: { 'zh-Hant': '提示' } }, 'hint', 'en', ' hint ')
    expect(q.hint).toEqual({ 'zh-Hant': '提示', en: 'hint' })
    expect(withQuestionText(q, 'hint', 'en', '').hint).toEqual({ 'zh-Hant': '提示' })
    expect(withQuestionText({ hint: { en: 'x' } }, 'hint', 'en', '')).toEqual({})
  })
})
