import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VAULT_DB_FILE, Vault } from '../server/vault.ts'

const TS = '2026-12-14T00:00:00.000Z'
let dir: string
let vault: Vault

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'noema-sqlite-'))
  vault = new Vault(dir)
  await vault.init()
})

afterEach(async () => {
  vault.close()
  await rm(dir, { recursive: true, force: true })
})

describe('SQLite Vault 持久化與遷移', () => {
  it('寫入後立即讀得到，重新開啟同一資料庫內容完整保留', async () => {
    const content = await vault.loadContent()
    content.lexemes.push({ id: 'l.apple', lang: 'en', form: 'apple', tags: [], createdAt: TS, updatedAt: TS })
    content.senses.push({ id: 's.apple', lexemeId: 'l.apple', definition: 'a fruit', tags: ['food'], examples: [], source: 'manual' })
    await vault.saveContent(content)
    vault.close()

    const reopened = new Vault(dir)
    try {
      await reopened.init()
      const loaded = await reopened.loadContent()
      expect(loaded.lexemes.map((l) => [l.id, l.form])).toEqual([['l.apple', 'apple']])
      expect(loaded.senses.map((s) => [s.id, s.tags])).toEqual([['s.apple', ['food']]])
    } finally {
      reopened.close()
    }
  })

  it('寫入失敗時交易回滾，不破壞既有資料', async () => {
    const content = await vault.loadContent()
    content.lexemes.push({ id: 'l.a', lang: 'en', form: 'a', tags: [], createdAt: TS, updatedAt: TS })
    content.senses.push({ id: 's.a', lexemeId: 'l.a', tags: [], examples: [], source: 'manual' })
    await vault.saveContent(content)

    const bad = await vault.loadContent()
    bad.senses.push({ id: 's.orphan', lexemeId: 'l.missing', tags: [], examples: [], source: 'manual' })
    await expect(vault.saveContent(bad)).rejects.toThrow('找不到詞')

    expect((await vault.loadContent()).lexemes.map((l) => l.id)).toEqual(['l.a'])
  })

  it('只寫有變的列：改、刪、搬意思之後，資料與搜尋索引都和整份重寫一樣', async () => {
    const lex = (id: string) => ({ id: `l.${id}`, lang: 'en', form: id, tags: [], createdAt: TS, updatedAt: TS })
    const sense = (id: string, lexeme: string, definition: string) => ({ id: `s.${id}`, lexemeId: `l.${lexeme}`, definition, tags: [], examples: [], source: 'manual' as const })
    const content = await vault.loadContent()
    content.lexemes.push(lex('apple'), lex('berry'), lex('cherry'))
    content.senses.push(sense('a1', 'apple', 'first'), sense('a2', 'apple', 'second'), sense('b', 'berry', 'third'), sense('c', 'cherry', 'fourth'))
    content.relations.push({ from: 's.a1', type: 'synonym', to: 's.b' }, { from: 's.a2', type: 'contrast', to: 's.c' })
    await vault.saveContent(content)
    const db = new DatabaseSync(path.join(dir, VAULT_DB_FILE))
    const rowid = (id: string) => (db.prepare('SELECT rowid AS r FROM lexemes_fts WHERE lexeme_id = ?').get(id) as { r: number } | undefined)?.r
    const untouched = rowid('l.cherry')

    // a2 搬到 berry 底下、apple 整個刪掉、b 改定義：搬走的意思與它的關係要留著
    const next = {
      ...content,
      lexemes: content.lexemes.filter((l) => l.id !== 'l.apple'),
      senses: [sense('b', 'berry', 'changed'), sense('a2', 'berry', 'second'), sense('c', 'cherry', 'fourth')],
      relations: [{ from: 's.a2', type: 'contrast' as const, to: 's.c' }],
    }
    await vault.saveContent(next)
    const loaded = await vault.loadContent()
    expect(loaded.lexemes).toEqual(next.lexemes)
    expect(loaded.senses).toEqual(next.senses)
    expect(loaded.relations).toEqual(next.relations)
    const found = async (q: string) => (await vault.queryLexemes({ q })).items.map((i) => i.lexeme.id)
    expect(await found('changed')).toEqual(['l.berry'])
    expect(await found('second')).toEqual(['l.berry'])
    expect(await found('third')).toEqual([])
    expect(rowid('l.apple')).toBeUndefined()
    expect(rowid('l.cherry')).toBe(untouched)
    db.close()
  })

  it('不支援的未來 SQLite schema_version 拒絕啟動', async () => {
    vault.close()
    const db = new DatabaseSync(path.join(dir, VAULT_DB_FILE))
    db.prepare("UPDATE meta SET value = '999' WHERE key = 'schema_version'").run()
    db.close()
    await expect(new Vault(dir).init()).rejects.toThrow('不是支援的 Noema Vault 版本')
  })

  it('舊版 JSON Vault 完整遷移至 SQLite：內容、題目、進度、複習紀錄與檢查回報一筆不少', async () => {
    const legacyDir = await mkdtemp(path.join(tmpdir(), 'noema-legacy-mig-'))
    const write = async (rel: string, value: unknown) => {
      await mkdir(path.dirname(path.join(legacyDir, rel)), { recursive: true })
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
      await writeFile(path.join(legacyDir, rel), text, 'utf8')
    }
    const migrated = new Vault(legacyDir)
    try {
      await write('vault.json', { format: 'noema-vault', version: 4 })
      await write('lexemes/en/l.en.calm.json', {
        lexeme: { id: 'l.en.calm', lang: 'en', form: 'calm', tags: [], createdAt: TS, updatedAt: TS },
        senses: [{ id: 's.en.calm', lexemeId: 'l.en.calm', definition: 'peaceful', tags: ['GRE'], examples: [], source: 'manual' }],
      })
      await write('questions/q.en.calm.json', {
        question: { id: 'q.en.calm', type: 'fill_in_blank', lang: 'en', prompt: 'Stay {{calm}}.', senseIds: ['s.en.calm'], source: 'manual', tags: [] },
      })
      await write('progress/review-states.json', [
        { itemType: 'sense', itemId: 's.en.calm', stability: 4.5, difficulty: 5, intervalDays: 4, reps: 2, dueDate: '2026-12-25', lastReviewedAt: TS },
      ])
      await write('progress/review-log.jsonl', JSON.stringify({ date: '2026-12-21', itemType: 'sense', itemId: 's.en.calm', grade: 3, firstReview: true }) + '\n')
      await write('progress/practice-sessions.json', [
        { id: 'ps.1', mode: 'reading', lang: 'en', systemLang: 'zh-Hant', title: 'Test', senseIds: ['s.en.calm'], createdAt: TS, reviewSource: 'static' },
      ])
      await write('review/l.en.calm.json', {
        lexemeId: 'l.en.calm',
        checkedAt: TS,
        findings: [{ senseId: 's.en.calm', field: 'other', reason: 'check', confidence: 'medium' }],
      })

      await migrated.init()
      expect(migrated.sqliteMigration).toEqual({
        lexemes: 1,
        senses: 1,
        relations: 0,
        questions: 1,
        reviewStates: 1,
        backup: 'legacy-json-backup',
      })
      expect(await readdir(legacyDir)).toContain(VAULT_DB_FILE)
      expect(await readdir(legacyDir)).toContain('legacy-json-backup')
      expect((await migrated.loadContent()).lexemes.map((l) => l.id)).toEqual(['l.en.calm'])
      expect((await migrated.loadContent()).questions.map((q) => q.id)).toEqual(['q.en.calm'])
      expect((await migrated.loadProgress()).map((s) => s.itemId)).toEqual(['s.en.calm'])
      expect(await migrated.loadReviewLog()).toHaveLength(1)
      expect(await migrated.loadPracticeSessions()).toHaveLength(1)
      expect(await migrated.loadReviews()).toHaveLength(1)
    } finally {
      migrated.close()
      await rm(legacyDir, { recursive: true, force: true })
    }
  })
})
