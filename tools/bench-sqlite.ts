/**
 * SQLite 規模基準測試：驗證 10 萬詞 + 100 萬題的啟動、分頁與 FTS5 搜尋皆在 1 秒內。
 * 執行：node --no-warnings=ExperimentalWarning --import tsx tools/bench-sqlite.ts
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { VAULT_DB_FILE, Vault } from '../server/vault.ts'

const LEXEME_COUNT = 100_000
const QUESTION_COUNT = 1_000_000

const dir = await mkdtemp(path.join(tmpdir(), 'noema-bench-'))
try {
  const vault = new Vault(dir)
  await vault.init()
  vault.close()

  const tSeed = performance.now()
  const db = new DatabaseSync(path.join(dir, VAULT_DB_FILE))
  db.exec('PRAGMA synchronous = OFF; PRAGMA journal_mode = WAL;')
  db.exec('BEGIN;')
  const insLex = db.prepare(
    'INSERT INTO lexemes (id, lang, form, form_lower, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
  const insSense = db.prepare(
    'INSERT INTO senses (id, lexeme_id, sort_order, definition, examples_json, tags_json, source) VALUES (?, ?, 0, ?, ?, ?, ?)',
  )
  const insLexFts = db.prepare('INSERT INTO lexemes_fts (lexeme_id, body) VALUES (?, ?)')
  const TS = '2026-12-22T00:00:00.000Z'
  for (let i = 0; i < LEXEME_COUNT; i++) {
    const id = `l.en.w${i}`
    const form = i === 54321 ? 'serendipity' : `word_${i}`
    const def = i === 54321 ? 'finding valuable things unexpectedly' : `definition for item ${i}`
    insLex.run(id, 'en', form, form, '[]', TS, TS)
    insSense.run(`s.en.w${i}`, id, def, '[]', '[]', 'import')
    insLexFts.run(id, `${form} ${def}`)
  }

  const insQ = db.prepare(
    'INSERT INTO questions (id, type, lang, source, tags_json, data_json) VALUES (?, ?, ?, ?, ?, ?)',
  )
  const insQFts = db.prepare('INSERT INTO questions_fts (question_id, body) VALUES (?, ?)')
  for (let i = 0; i < QUESTION_COUNT; i++) {
    const id = `q.${i}`
    const prompt = i === 888888 ? 'What is {{serendipity}} in practice?' : `Sample question prompt number ${i}`
    const data = JSON.stringify({ id, type: 'fill_in_blank', lang: 'en', prompt, senseIds: [], source: 'import', tags: [] })
    insQ.run(id, 'fill_in_blank', 'en', 'import', '[]', data)
    insQFts.run(id, prompt)
  }
  db.exec('COMMIT;')
  db.close()
  const seedMs = Math.round(performance.now() - tSeed)

  // 量測冷啟動 + 分頁 + FTS5 搜尋
  const tOpen = performance.now()
  const v2 = new Vault(dir)
  await v2.init()
  const openMs = Math.round(performance.now() - tOpen)

  const tPage = performance.now()
  const pageRes = await v2.queryLexemes({ page: 50, pageSize: 20, sort: 'alpha' })
  const pageMs = Math.round(performance.now() - tPage)

  const tLexSearch = performance.now()
  const lexHit = await v2.queryLexemes({ q: 'serendipity', page: 1, pageSize: 20 })
  const lexSearchMs = Math.round(performance.now() - tLexSearch)

  const tQPage = performance.now()
  const qPageRes = await v2.queryQuestions({ page: 100, pageSize: 20 })
  const qPageMs = Math.round(performance.now() - tQPage)

  const tQSearch = performance.now()
  const qHit = await v2.queryQuestions({ q: 'serendipity', page: 1, pageSize: 20 })
  const qSearchMs = Math.round(performance.now() - tQSearch)

  v2.close()
  console.log(
    JSON.stringify(
      {
        scale: { lexemes: LEXEME_COUNT, questions: QUESTION_COUNT },
        seedMs,
        openMs,
        lexemePageMs: pageMs,
        lexemeTotal: pageRes.total,
        lexemeFtsSearchMs: lexSearchMs,
        lexemeFtsHits: lexHit.total,
        questionPageMs: qPageMs,
        questionTotal: qPageRes.total,
        questionFtsSearchMs: qSearchMs,
        questionFtsHits: qHit.total,
      },
      null,
      2,
    ),
  )
} finally {
  await rm(dir, { recursive: true, force: true })
}
