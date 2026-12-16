import { describe, expect, it } from 'vitest'
import { activeLangs, defaultLang } from '../src/langs.ts'
import type { StoredSettings } from '../src/settings.ts'

const base: StoredSettings = { systemLang: 'zh-Hant', theme: 'system', reviewAnchor: 'scheduled' }
const available = ['zh-Hant', 'en', 'id']

describe('同時學好幾個語言', () => {
  it('沒存是全部有內容的語言；存了就照存的，可以一個都沒有', () => {
    expect(activeLangs(base, available)).toEqual(available)
    expect(activeLangs({ ...base, langs: [] }, available)).toEqual([])
    expect(activeLangs({ ...base, langs: ['ko'] }, available)).toEqual([])
    expect(activeLangs({ ...base, langs: ['id', 'ko'] }, available)).toEqual(['id'])
  })

  it('篩選只選一個語言時，只能選一個語言的工作預設用它；否則用上次選的', () => {
    expect(defaultLang({ ...base, langs: ['en'], lastLang: 'id' }, available)).toBe('en')
    expect(defaultLang({ ...base, langs: ['en', 'id'], lastLang: 'id' }, available)).toBe('id')
    expect(defaultLang({ ...base, lastLang: 'id' }, available)).toBe('id')
  })

  it('沒有上次的語言時用第一個不是系統語言的', () => {
    expect(defaultLang(base, available)).toBe('en')
  })
})
