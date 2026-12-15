import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { Vault, VaultError } from '../server/vault.ts'
import { vaultErrorHints } from '../src/vaultHints.ts'

describe('Vault 損壞提示', () => {
  it('偵測 Git 衝突標記並給出 git 的修正方式', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'noema-hint-'))
    try {
      const vault = new Vault(dir)
      await vault.init()
      await mkdir(path.join(dir, 'lexemes', 'en'), { recursive: true })
      await writeFile(path.join(dir, 'lexemes', 'en', 'l.a.json'), '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> main\n')
      const err = await vault.loadContent().catch((e: unknown) => e)
      expect(err).toBeInstanceOf(VaultError)
      const { message, issues } = err as VaultError
      expect(message).toContain('Git 衝突標記')
      const hints = vaultErrorHints(message, issues)
      expect(hints[0].fix).toContain('git status')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('JSON 語法錯、欄位錯、版本錯各有對應提示', () => {
    expect(vaultErrorHints('無法解析 JSON：x.json', [{ path: 'x.json', message: 'Unexpected token }' }])[0].cause).toContain('不是合法的 JSON')
    expect(vaultErrorHints('內容有誤', [{ path: 'questions/q.json · answer', message: '選擇題的答案必須是選項之一' }])[0].cause).toContain('欄位')
    expect(vaultErrorHints('/v/vault.json 不是支援的 Noema Vault 版本', []).some((h) => h.cause.includes('vault.json'))).toBe(true)
    expect(vaultErrorHints('網路錯誤', [])).toEqual([])
  })
})
