import { describe, expect, it } from 'vitest'
import { parseComputer } from '../src/computer.ts'

describe('手機 App 要同步的電腦網址', () => {
  it('只留 HTTPS 的主機', () => {
    expect(parseComputer(' laptop.example.ts.net/words?x=1 ')).toBe('https://laptop.example.ts.net')
    expect(parseComputer('https://laptop.example.ts.net:8443/')).toBe('https://laptop.example.ts.net:8443')
  })
  it('沒有加密、帶帳密或看不懂的都不收', () => {
    for (const bad of ['', 'http://laptop.example.ts.net', 'javascript:alert(1)', 'https://a:b@laptop.example.ts.net', 'file:///etc/hosts', 'laptop'])
      expect(parseComputer(bad)).toBeUndefined()
  })
})
