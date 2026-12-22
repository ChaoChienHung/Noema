import { describe, expect, it } from 'vitest'
import { validateVaultFile } from '../shared/vaultFiles.ts'
import { vaultErrorHints } from '../src/vaultHints.ts'

describe('Vault 損壞提示', () => {
  it('偵測 Git 衝突標記並給出 git 的修正方式', () => {
    const res = validateVaultFile('lexemes/en/l.a.json', '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> main\n')
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.issues[0].message).toContain('Git 衝突標記')
      const hints = vaultErrorHints('', res.issues)
      expect(hints[0].fix).toContain('git status')
    }
  })

  it('JSON 語法錯、欄位錯、版本錯各有對應提示', () => {
    expect(vaultErrorHints('無法解析 JSON：x.json', [{ path: 'x.json', message: 'Unexpected token }' }])[0].cause).toContain('不是合法的 JSON')
    expect(vaultErrorHints('內容有誤', [{ path: 'questions/q.json · answer', message: '選擇題的答案必須是選項之一' }])[0].cause).toContain('欄位')
    expect(vaultErrorHints('/v/vault.json 不是支援的 Noema Vault 版本', []).some((h) => h.cause.includes('vault.json'))).toBe(true)
    expect(vaultErrorHints('網路錯誤', [])).toEqual([])
  })
})
