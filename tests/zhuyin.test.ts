import { describe, expect, it } from 'vitest'
import { pinyinToZhuyin, syllableToZhuyin } from '../shared/zhuyin.ts'

describe('pinyinToZhuyin', () => {
  it('聲母＋韻母與四聲', () => {
    expect(pinyinToZhuyin('āi dào')).toBe('ㄞ ㄉㄠˋ')
    expect(pinyinToZhuyin('hán chán qī qiè')).toBe('ㄏㄢˊ ㄔㄢˊ ㄑㄧ ㄑㄧㄝˋ')
    expect(pinyinToZhuyin('měng rán')).toBe('ㄇㄥˇ ㄖㄢˊ')
  })
  it('整體認讀、j q x 的 ü、y／w 零聲母', () => {
    expect(syllableToZhuyin('zhì')).toBe('ㄓˋ')
    expect(syllableToZhuyin('zǐ')).toBe('ㄗˇ')
    expect(syllableToZhuyin('jué')).toBe('ㄐㄩㄝˊ')
    expect(syllableToZhuyin('xún')).toBe('ㄒㄩㄣˊ')
    expect(syllableToZhuyin('lüè')).toBe('ㄌㄩㄝˋ')
    expect(syllableToZhuyin('yuàn')).toBe('ㄩㄢˋ')
    expect(syllableToZhuyin('wò')).toBe('ㄨㄛˋ')
    expect(syllableToZhuyin('yǐ')).toBe('ㄧˇ')
    expect(syllableToZhuyin('kuī')).toBe('ㄎㄨㄟ')
    expect(syllableToZhuyin('liù')).toBe('ㄌㄧㄡˋ')
  })
  it('輕聲、兒化、er', () => {
    expect(syllableToZhuyin('de')).toBe('˙ㄉㄜ')
    expect(syllableToZhuyin('nǎr')).toBe('ㄋㄚˇㄦ')
    expect(syllableToZhuyin('ěr')).toBe('ㄦˇ')
  })
  it('已經是注音就原樣回傳；轉不了就回傳 undefined', () => {
    expect(pinyinToZhuyin('ㄅㄞˊ ㄈㄢ')).toBe('ㄅㄞˊ ㄈㄢ')
    expect(pinyinToZhuyin('hello')).toBeUndefined()
    expect(pinyinToZhuyin('/ˈtʃerɪʃ/')).toBeUndefined()
  })
})
