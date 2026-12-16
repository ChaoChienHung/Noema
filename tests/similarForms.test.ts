import { describe, expect, it } from 'vitest'
import { normalizeForm, searchForms } from '../shared/similarForms.ts'

describe('normalizeForm', () => {
  it('folds case, Latin accents, hyphens and spaces', () => {
    expect(normalizeForm('  Café ')).toBe('cafe')
    expect(normalizeForm('E-mail')).toBe('email')
    expect(normalizeForm('angkutan   umum')).toBe('angkutan umum')
  })

  it('leaves Japanese and Korean intact', () => {
    expect(normalizeForm('ガ')).not.toBe(normalizeForm('カ'))
    expect(normalizeForm('한국어')).toBe('한국어')
  })
})

describe('searchForms', () => {
  const items = [
    { form: 'angkutan', meaning: ['運輸工具'] },
    { form: 'angkut', meaning: ['搬運'] },
    { form: 'Café', meaning: ['咖啡館'] },
    { form: 'rusa', meaning: ['鹿'] },
    { form: 'bias', meaning: [] },
    { form: 'drug', meaning: [] },
    { form: '歷史悠久的', meaning: [] },
  ]
  const search = (q: string) => searchForms(q, items, (i) => i.form, (i) => i.meaning).map((h) => h.item.form)

  it('ranks exact, prefix and contained forms', () => {
    expect(search('angkut')).toEqual(['angkut', 'angkutan'])
    expect(search('ang')).toEqual(['angkut', 'angkutan'])
    expect(search('cafe')).toEqual(['Café'])
    expect(search('drugs')).toEqual(['drug']) // 輸入包含已有的詞
    expect(search('歷史')).toEqual(['歷史悠久的'])
  })

  it('does not match typos or too-short fragments', () => {
    expect(search('kias')).toEqual([]) // 差一個字母是不同的詞
    expect(search('a')).toEqual(['angkut', 'angkutan']) // 一個拼音字母只比開頭
    expect(search('ut')).toEqual(['angkut', 'angkutan']) // 兩個字以上才比中間
    expect(search('')).toEqual([])
  })

  it('finds words by meaning, after form matches', () => {
    expect(search('鹿')).toEqual(['rusa'])
    expect(search('運輸')).toEqual(['angkutan'])
    expect(searchForms('運輸', items, (i) => i.form)).toEqual([]) // 不給意思就只比寫法
  })

  it('caps the list', () => {
    const many = Array.from({ length: 20 }, (_, i) => `drug${i}`)
    expect(searchForms('drug', many, (f) => f, undefined, 5)).toHaveLength(5)
  })
})
