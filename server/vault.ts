/**
 * Vault：把學習內容與個人進度存在單一 SQLite 檔案（<vault>/noema.db）。
 *
 * 使用 Node 22 內建 `node:sqlite`（DatabaseSync），零額外依賴；
 * 開啟 WAL 模式與外鍵約束，寫入一律包在單一交易裡，任何一步失敗都不寫入。
 *
 * 若偵測到舊版 JSON Vault（存在 vault.json 而尚無 noema.db），
 * init() 會自動遷移到 noema.db、核對筆數，並把舊 JSON 檔移到 legacy-json-backup/。
 */
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  ID_PATTERN,
  entityKey,
  migrateQuestionLinks,
  normalizeRelation,
  noteCreateSchema,
  noteSchema,
  noteUpdateSchema,
  practiceSessionSchema,
  questionSchema,
  reviewLogEntrySchema,
  reviewReportSchema,
  reviewStateSchema,
  type ContentData,
  type Lexeme,
  type Note,
  type NoteCreate,
  type NoteUpdate,
  type Passage,
  type PracticeSession,
  type QuarantinedFile,
  type Question,
  type ReviewLogEntry,
  type ReviewReport,
  type ReviewState,
  type Sense,
  type SenseRelation,
  type Story,
} from '../shared/model.ts'
import { reviewKey, type MergeRemap } from '../shared/exchange.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'
import { adoptQuestionProgress, type AnswerSummary } from '../shared/senseReview.ts'
import { adoptPlaceholders, unregisteredIds } from '../shared/placeholders.ts'
import { moveLegacyJsonToBackup, readLegacyJsonVault } from './legacyJsonVault.ts'

export const VAULT_DB_FILE = 'noema.db'
/**
 * 2：`question_senses` 換成 `question_links`（題目可以連到意思以外的東西）
 * 3：複習以意思為單位，只有題目有進度的意思補上進度（adoptQuestionProgress）
 * 4：多了文法點（grammar_points），題目與複習進度可以連到它；資料不用轉換，舊版程式讀不懂所以拒絕開啟
 */
export const SQLITE_SCHEMA_VERSION = 4

export class VaultError extends Error {
  readonly issues: { path: string; message: string }[]
  constructor(message: string, issues: { path: string; message: string }[] = []) {
    super(message)
    this.issues = issues
  }
}

export interface VaultOptions {
  /** 保留給既有呼叫端相容；SQLite 查詢本身已由索引與頁面快取加速，不需 fs.watch。 */
  cache?: boolean
}

export interface SqliteMigrationReport {
  lexemes: number
  senses: number
  relations: number
  questions: number
  reviewStates: number
  backup: string
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lexemes (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  form TEXT NOT NULL,
  form_lower TEXT NOT NULL,
  etymology TEXT,
  lang_data_json TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lexemes_lang_form ON lexemes(lang, form_lower);
CREATE INDEX IF NOT EXISTS idx_lexemes_created ON lexemes(created_at DESC);

CREATE TABLE IF NOT EXISTS senses (
  id TEXT PRIMARY KEY,
  lexeme_id TEXT NOT NULL REFERENCES lexemes(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  definition TEXT,
  definition_translations_json TEXT,
  note TEXT,
  note_translations_json TEXT,
  part_of_speech TEXT,
  pronunciation TEXT,
  register TEXT,
  collocations_json TEXT,
  examples_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'manual'
);
CREATE INDEX IF NOT EXISTS idx_senses_lexeme ON senses(lexeme_id, sort_order);

CREATE TABLE IF NOT EXISTS relations (
  from_id TEXT NOT NULL REFERENCES senses(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  to_id TEXT NOT NULL REFERENCES senses(id) ON DELETE CASCADE,
  PRIMARY KEY (from_id, type, to_id)
);
CREATE INDEX IF NOT EXISTS idx_relations_to ON relations(to_id);

CREATE TABLE IF NOT EXISTS symbols (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  symbol TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  episode_id TEXT,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_symbols_lang_order ON symbols(lang, sort_order, id);

CREATE TABLE IF NOT EXISTS grammar_points (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_grammar_points_lang_order ON grammar_points(lang, sort_order, id);

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS passages (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_passages_lang ON passages(lang);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  lang TEXT NOT NULL,
  passage_id TEXT,
  episode_id TEXT,
  difficulty INTEGER,
  source TEXT NOT NULL DEFAULT 'manual',
  tags_json TEXT NOT NULL DEFAULT '[]',
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_questions_lang_type ON questions(lang, type);
CREATE INDEX IF NOT EXISTS idx_questions_passage ON questions(passage_id);

CREATE TABLE IF NOT EXISTS question_links (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  PRIMARY KEY (question_id, type, target_id)
);
CREATE INDEX IF NOT EXISTS idx_question_links_target ON question_links(type, target_id);

CREATE TABLE IF NOT EXISTS review_states (
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  due_date TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  PRIMARY KEY (item_type, item_id)
);
CREATE INDEX IF NOT EXISTS idx_review_states_due ON review_states(archived, due_date);

CREATE TABLE IF NOT EXISTS review_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_review_log_date ON review_log(date);

CREATE TABLE IF NOT EXISTS sync_batches (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL,
  remap_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_created ON practice_sessions(created_at DESC, id ASC);

CREATE TABLE IF NOT EXISTS review_reports (
  lexeme_id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_sort ON notes(pinned DESC, updated_at DESC, id ASC);

CREATE VIRTUAL TABLE IF NOT EXISTS lexemes_fts USING fts5(
  lexeme_id UNINDEXED,
  body,
  tokenize='trigram'
);

CREATE VIRTUAL TABLE IF NOT EXISTS questions_fts USING fts5(
  question_id UNINDEXED,
  body,
  tokenize='trigram'
);
`

function checkId(id: string): void {
  if (!ID_PATTERN.test(id)) throw new VaultError(`不合法的 ID：${id}`)
}

export class Vault {
  readonly root: string
  private queue: Promise<unknown> = Promise.resolve()
  private db?: DatabaseSync

  /** 最近一次 init 時從舊 JSON Vault 遷移到 SQLite 的報告；沒遷移時為 undefined。 */
  sqliteMigration?: SqliteMigrationReport
  /** 最近一次 init 時把 noema.db 升級到目前版本的報告；沒升級時為 undefined。 */
  schemaUpgrade?: { from: number; to: number; backup: string }
  /** 舊版 init 拆詞報告（僅從舊 JSON 遷移且有拆詞時設定）。 */
  splitForms?: { lexemes: number; backup: string }

  constructor(root: string, _options: VaultOptions = {}) {
    this.root = path.resolve(root)
  }

  get dbPath(): string {
    return path.join(this.root, VAULT_DB_FILE)
  }

  /** SQLite 直接走索引查詢，不啟用 fs.watch 記憶體快取。 */
  get caching(): boolean {
    return false
  }

  invalidate(): void {
    // SQLite 每次查詢直接讀最新交易狀態，無需額外快取失效
  }

  close(): void {
    if (this.db) {
      this.db.close()
      this.db = undefined
    }
  }

  /** 寫入操作排隊執行，避免併發寫入衝突。 */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  private openDb(): DatabaseSync {
    if (this.db) return this.db
    const db = new DatabaseSync(this.dbPath)
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('PRAGMA busy_timeout = 5000;')
    this.db = db
    return db
  }

  private ensureDb(): DatabaseSync {
    if (!this.db) {
      if (!existsSync(this.dbPath)) throw new VaultError(`Vault 尚未初始化：${this.dbPath}`)
      this.openDb()
    }
    return this.db!
  }

  /** 檢查格式與版本，回傳資料庫目前的版本（可能比程式舊，要先升級） */
  private validateMeta(db: DatabaseSync): number {
    const hasMeta = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get()
    if (!hasMeta) throw new VaultError(`${this.dbPath} 不是支援的 Noema Vault 資料庫`)
    const rows = db.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]
    const map = new Map(rows.map((r) => [r.key, r.value]))
    const format = map.get('format')
    const version = Number(map.get('schema_version'))
    if (format !== 'noema-vault' || !Number.isInteger(version) || version < 1 || version > SQLITE_SCHEMA_VERSION) {
      throw new VaultError(`${this.dbPath} 不是支援的 Noema Vault 版本`, [
        { path: VAULT_DB_FILE, message: `不支援的格式或版本：${format ?? '未知'} v${map.get('schema_version') ?? '?'}` },
      ])
    }
    return version
  }

  /**
   * 把舊版本的 noema.db 升級到目前版本：先在旁邊複製一份，再於單一交易內轉換；失敗就整批還原。
   * 升級後舊版程式打不開，複本留給使用者自行刪除。
   */
  private async upgradeSchema(db: DatabaseSync, from: number): Promise<void> {
    const backup = `noema-v${from}-backup-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}.db`
    const backupPath = path.join(this.root, backup)
    let upgraded = false
    try {
      db.prepare('VACUUM INTO ?').run(backupPath)
      upgraded = this.runTransaction((tx) => {
        // 等寫入鎖的時候，另一個 Noema 可能已經升級完
        if (this.validateMeta(tx) !== from) return false
        tx.exec(SCHEMA_SQL)
        if (from < 2) this.linksFromSenses(tx)
        if (from < 3) {
          const questions = (tx.prepare('SELECT data_json FROM questions').all() as { data_json: string }[]).map((r) => questionSchema.parse(JSON.parse(r.data_json)))
          const progress = this.readProgress(tx)
          const adopted = adoptQuestionProgress(questions, progress)
          if (adopted.length) this.writeProgressInTx(tx, [...progress, ...adopted])
        }
        tx.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(String(SQLITE_SCHEMA_VERSION))
        return true
      })
    } finally {
      if (!upgraded) await rm(backupPath, { force: true })
    }
    if (upgraded) this.schemaUpgrade = { from, to: SQLITE_SCHEMA_VERSION, backup }
  }

  /** 1 → 2：題目的 `senseIds` 換成 `links` */
  private linksFromSenses(tx: DatabaseSync): void {
    const update = tx.prepare('UPDATE questions SET data_json = ? WHERE id = ?')
    const insert = tx.prepare('INSERT INTO question_links (question_id, type, target_id) VALUES (?, ?, ?)')
    for (const r of tx.prepare('SELECT id, data_json FROM questions').all() as { id: string; data_json: string }[]) {
      const question = migrateQuestionLinks(JSON.parse(r.data_json)) as Question
      update.run(JSON.stringify(question), r.id)
      for (const link of question.links) insert.run(r.id, link.type, link.id)
    }
    tx.exec('DROP TABLE IF EXISTS question_senses;')
  }

  private runTransaction<T>(fn: (db: DatabaseSync) => T): T {
    const db = this.ensureDb()
    db.exec('BEGIN IMMEDIATE;')
    try {
      const result = fn(db)
      db.exec('COMMIT;')
      return result
    } catch (err) {
      try {
        db.exec('ROLLBACK;')
      } catch {
        // ignore rollback error
      }
      throw err
    }
  }

  /** 唯讀開啟前檢查，避免 CLI 預覽建立或遷移 Vault。 */
  async requireCurrentVersion(): Promise<void> {
    if (!existsSync(this.dbPath)) throw new Error('請先用 Noema 初始化或升級 Vault')
    const db = this.openDb()
    let version: number | undefined
    try {
      version = this.validateMeta(db)
    } catch {
      // 下面一起回報
    }
    if (version !== SQLITE_SCHEMA_VERSION) {
      this.close()
      throw new Error('請先用 Noema 初始化或升級 Vault')
    }
  }

  /**
   * 初始化 Vault：
   * - 已有 noema.db：驗證版本後開啟；版本較舊時先備份再升級。
   * - 無 noema.db 但有舊版 vault.json：自動遷移到 noema.db，驗證筆數無誤後把舊檔移至 legacy-json-backup/。
   * - 空目錄或目錄不存在：建立全新 noema.db。
   */
  async init(): Promise<void> {
    const hasDb = existsSync(this.dbPath)
    const hasLegacyJson = existsSync(path.join(this.root, 'vault.json'))

    if (hasDb) {
      const db = this.openDb()
      const version = this.validateMeta(db)
      if (version < SQLITE_SCHEMA_VERSION) await this.upgradeSchema(db, version)
      db.exec(SCHEMA_SQL)
      this.ensureFtsPopulated(db)
      return
    }

    if (hasLegacyJson) {
      const legacy = await readLegacyJsonVault(this.root)
      await mkdir(this.root, { recursive: true })
      const db = this.openDb()
      db.exec(SCHEMA_SQL)
      this.runTransaction((tx) => {
        const setMeta = tx.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')
        setMeta.run('format', 'noema-vault')
        setMeta.run('schema_version', String(SQLITE_SCHEMA_VERSION))
        this.writeContentInTx(tx, legacy.content)
        this.writeProgressInTx(tx, [...legacy.reviewStates, ...adoptQuestionProgress(legacy.content.questions, legacy.reviewStates)])
        this.writeReviewLogInTx(tx, legacy.reviewLog)
        this.writePracticeSessionsInTx(tx, legacy.practiceSessions)
        this.writeReviewReportsInTx(tx, legacy.reviews)
      })
      const backup = await moveLegacyJsonToBackup(this.root)
      if (legacy.splitForms) this.splitForms = { lexemes: legacy.splitForms.lexemes, backup }
      this.sqliteMigration = {
        lexemes: legacy.content.lexemes.length,
        senses: legacy.content.senses.length,
        relations: legacy.content.relations.length,
        questions: legacy.content.questions.length,
        reviewStates: legacy.reviewStates.length,
        backup,
      }
      return
    }

    await mkdir(this.root, { recursive: true })
    const db = this.openDb()
    db.exec(SCHEMA_SQL)
    this.runTransaction((tx) => {
      const setMeta = tx.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')
      setMeta.run('format', 'noema-vault')
      setMeta.run('schema_version', String(SQLITE_SCHEMA_VERSION))
    })
  }

  private writeContentInTx(db: DatabaseSync, input: ContentData): void {
    let content = adoptPlaceholders(input).content
    const unreg = unregisteredIds(content)
    if (unreg.size) {
      const referencedSenses = new Set<string>()
      for (const r of content.relations) referencedSenses.add(r.from).add(r.to)
      for (const q of content.questions) for (const id of senseIdsOf(q)) referencedSenses.add(id)
      for (const p of content.passages) for (const id of p.senseIds) referencedSenses.add(id)
      for (const row of db.prepare("SELECT item_id FROM review_states WHERE item_type = 'sense'").all() as { item_id: string }[]) {
        referencedSenses.add(row.item_id)
      }
      const keepReports = new Set(
        (db.prepare('SELECT lexeme_id FROM review_reports').all() as { lexeme_id: string }[]).map((r) => r.lexeme_id),
      )
      const dropLexemes = new Set([...unreg].filter((id) => !keepReports.has(id)))
      for (const s of content.senses) if (referencedSenses.has(s.id)) dropLexemes.delete(s.lexemeId)
      if (dropLexemes.size) {
        content = {
          ...content,
          lexemes: content.lexemes.filter((l) => !dropLexemes.has(l.id)),
          senses: content.senses.filter((s) => !dropLexemes.has(s.lexemeId)),
        }
      }
    }
    for (const l of content.lexemes) checkId(l.id)
    for (const s of content.senses) checkId(s.id)
    for (const sym of content.symbols) checkId(sym.id)
    for (const g of content.grammar) checkId(g.id)
    for (const st of content.stories) checkId(st.id)
    for (const p of content.passages) checkId(p.id)
    for (const q of content.questions) checkId(q.id)

    const lexemeIds = new Set(content.lexemes.map((l) => l.id))
    for (const s of content.senses) {
      if (!lexemeIds.has(s.lexemeId)) throw new VaultError(`找不到詞 ${s.lexemeId}，無法寫入`)
    }
    const senseIds = new Set(content.senses.map((s) => s.id))
    const normalizedRelations: SenseRelation[] = []
    const seenRel = new Set<string>()
    for (const r of content.relations) {
      const rel = normalizeRelation(r)
      if (!senseIds.has(rel.from)) throw new VaultError(`找不到詞義 ${rel.from}，無法寫入關係`)
      if (!senseIds.has(rel.to)) throw new VaultError(`找不到詞義 ${rel.to}，無法寫入關係`)
      const key = entityKey('relations', rel)
      if (!seenRel.has(key)) {
        seenRel.add(key)
        normalizedRelations.push(rel)
      }
    }

    const orderByLexeme = new Map<string, number>()
    const sensesByLexeme = new Map<string, Sense[]>()
    const senseRows: Cell[][] = content.senses.map((s) => {
      const order = orderByLexeme.get(s.lexemeId) ?? 0
      orderByLexeme.set(s.lexemeId, order + 1)
      const list = sensesByLexeme.get(s.lexemeId)
      if (list) list.push(s)
      else sensesByLexeme.set(s.lexemeId, [s])
      return [
        s.id,
        s.lexemeId,
        order,
        s.definition ?? null,
        s.definitionTranslations ? JSON.stringify(s.definitionTranslations) : null,
        s.note ?? null,
        s.noteTranslations ? JSON.stringify(s.noteTranslations) : null,
        s.partOfSpeech ?? null,
        s.pronunciation ?? null,
        s.register ?? null,
        s.collocations?.length ? JSON.stringify(s.collocations) : null,
        JSON.stringify(s.examples ?? []),
        JSON.stringify(s.tags ?? []),
        s.source ?? 'manual',
      ]
    })
    // 被參照的表在前（外鍵）：先依序新增、修改，再反過來刪除；意思搬到別的詞時，才不會跟著舊的詞被連帶刪掉
    const removals = [
      syncRows(
        db,
        'lexemes',
        ['id', 'lang', 'form', 'form_lower', 'etymology', 'lang_data_json', 'tags_json', 'created_at', 'updated_at'],
        1,
        content.lexemes.map((l) => [
          l.id,
          l.lang,
          l.form,
          l.form.toLowerCase(),
          l.etymology ?? null,
          l.langData ? JSON.stringify(l.langData) : null,
          JSON.stringify(l.tags ?? []),
          l.createdAt,
          l.updatedAt,
        ]),
      ),
      syncRows(
        db,
        'senses',
        [
          'id', 'lexeme_id', 'sort_order', 'definition', 'definition_translations_json', 'note', 'note_translations_json',
          'part_of_speech', 'pronunciation', 'register', 'collocations_json', 'examples_json', 'tags_json', 'source',
        ],
        1,
        senseRows,
      ),
      syncRows(db, 'relations', ['from_id', 'type', 'to_id'], 3, normalizedRelations.map((r) => [r.from, r.type, r.to])),
      syncRows(
        db,
        'symbols',
        ['id', 'lang', 'symbol', 'sort_order', 'episode_id', 'data_json'],
        1,
        content.symbols.map((sym) => [sym.id, sym.lang, sym.symbol, sym.order, sym.episodeId ?? null, JSON.stringify(sym)]),
      ),
      syncRows(
        db,
        'grammar_points',
        ['id', 'lang', 'sort_order', 'data_json'],
        1,
        content.grammar.map((g) => [g.id, g.lang, g.order, JSON.stringify(g)]),
      ),
      syncRows(db, 'stories', ['id', 'data_json'], 1, content.stories.map((st) => [st.id, JSON.stringify(st)])),
      syncRows(db, 'passages', ['id', 'lang', 'title', 'data_json'], 1, content.passages.map((p) => [p.id, p.lang, p.title, JSON.stringify(p)])),
      syncRows(
        db,
        'questions',
        ['id', 'type', 'lang', 'passage_id', 'episode_id', 'difficulty', 'source', 'tags_json', 'data_json'],
        1,
        content.questions.map((q) => [
          q.id,
          q.type,
          q.lang,
          q.passageId ?? null,
          q.episodeId ?? null,
          q.difficulty ?? null,
          q.source ?? 'manual',
          JSON.stringify(q.tags ?? []),
          JSON.stringify(q),
        ]),
      ),
      syncRows(
        db,
        'question_links',
        ['question_id', 'type', 'target_id'],
        3,
        content.questions.flatMap((q) => q.links.map((l) => [q.id, l.type, l.id])),
      ),
    ]
    for (const remove of removals.reverse()) remove()

    syncFts(db, 'lexemes_fts', 'lexeme_id', new Map(content.lexemes.map((l) => [l.id, lexemeSearchText(l, sensesByLexeme.get(l.id) ?? [])])))
    syncFts(db, 'questions_fts', 'question_id', new Map(content.questions.map((q) => [q.id, questionSearchText(q)])))
  }

  /** 既有 noema.db 若尚未建立 FTS5 索引，自動補建一次。 */
  private ensureFtsPopulated(db: DatabaseSync): void {
    const lexCount = (db.prepare('SELECT COUNT(*) AS c FROM lexemes').get() as { c: number }).c
    const lexFts = (db.prepare('SELECT COUNT(*) AS c FROM lexemes_fts').get() as { c: number }).c
    const qCount = (db.prepare('SELECT COUNT(*) AS c FROM questions').get() as { c: number }).c
    const qFts = (db.prepare('SELECT COUNT(*) AS c FROM questions_fts').get() as { c: number }).c
    if ((lexCount > 0 && lexFts === 0) || (qCount > 0 && qFts === 0)) {
      this.runTransaction((tx) => {
        if (lexCount > 0 && lexFts === 0) {
          tx.exec('DELETE FROM lexemes_fts;')
          const insert = tx.prepare('INSERT INTO lexemes_fts (lexeme_id, body) VALUES (?, ?)')
          const lexRows = tx.prepare('SELECT id, form, tags_json FROM lexemes').all() as { id: string; form: string; tags_json: string }[]
          const senseRows = tx
            .prepare('SELECT lexeme_id, definition, definition_translations_json, note, note_translations_json, tags_json FROM senses')
            .all() as {
            lexeme_id: string
            definition: string | null
            definition_translations_json: string | null
            note: string | null
            note_translations_json: string | null
            tags_json: string
          }[]
          const extra = new Map<string, string[]>()
          for (const s of senseRows) {
            const parts = extra.get(s.lexeme_id) ?? []
            if (s.definition) parts.push(s.definition)
            if (s.definition_translations_json) parts.push(...Object.values(JSON.parse(s.definition_translations_json) as Record<string, string>))
            if (s.note) parts.push(s.note)
            if (s.note_translations_json) parts.push(...Object.values(JSON.parse(s.note_translations_json) as Record<string, string>))
            parts.push(...(JSON.parse(s.tags_json) as string[]))
            extra.set(s.lexeme_id, parts)
          }
          for (const l of lexRows) {
            const parts = [l.form, ...(JSON.parse(l.tags_json) as string[]), ...(extra.get(l.id) ?? [])]
            insert.run(l.id, parts.join(' '))
          }
        }
        if (qCount > 0 && qFts === 0) {
          tx.exec('DELETE FROM questions_fts;')
          const insert = tx.prepare('INSERT INTO questions_fts (question_id, body) VALUES (?, ?)')
          const qRows = tx.prepare('SELECT id, data_json FROM questions').all() as { id: string; data_json: string }[]
          for (const r of qRows) {
            insert.run(r.id, questionSearchText(JSON.parse(r.data_json) as Question))
          }
        }
      })
    }
  }

  private writeProgressInTx(db: DatabaseSync, states: readonly ReviewState[]): void {
    db.exec('DELETE FROM review_states;')
    const insert = db.prepare(`
      INSERT INTO review_states (item_type, item_id, due_date, archived, data_json)
      VALUES (?, ?, ?, ?, ?)
    `)
    const sorted = [...states].sort((a, b) => reviewKey(a).localeCompare(reviewKey(b)))
    for (const st of sorted) {
      insert.run(st.itemType, st.itemId, st.dueDate, st.archived ? 1 : 0, JSON.stringify(st))
    }
  }

  private writeReviewLogInTx(db: DatabaseSync, entries: readonly ReviewLogEntry[]): void {
    db.exec('DELETE FROM review_log;')
    const insert = db.prepare('INSERT INTO review_log (date, item_type, item_id, data_json) VALUES (?, ?, ?, ?)')
    for (const entry of entries) {
      const valid = reviewLogEntrySchema.parse(entry)
      insert.run(valid.date, valid.itemType, valid.itemId, JSON.stringify(valid))
    }
  }

  private writePracticeSessionsInTx(db: DatabaseSync, sessions: readonly PracticeSession[]): void {
    db.exec('DELETE FROM practice_sessions;')
    const insert = db.prepare('INSERT INTO practice_sessions (id, created_at, data_json) VALUES (?, ?, ?)')
    const sorted = [...sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    for (const session of sorted) {
      insert.run(session.id, session.createdAt, JSON.stringify(session))
    }
  }

  private writeReviewReportsInTx(db: DatabaseSync, reports: readonly ReviewReport[]): void {
    db.exec('DELETE FROM review_reports;')
    const insert = db.prepare('INSERT INTO review_reports (lexeme_id, data_json) VALUES (?, ?)')
    for (const report of reports) {
      if (report.findings.length) insert.run(report.lexemeId, JSON.stringify(report))
    }
  }

  async loadContent(): Promise<ContentData> {
    const db = this.ensureDb()

    const lexemeRows = db
      .prepare('SELECT id, lang, form, etymology, lang_data_json, tags_json, created_at, updated_at FROM lexemes ORDER BY id')
      .all() as {
      id: string
      lang: string
      form: string
      etymology: string | null
      lang_data_json: string | null
      tags_json: string
      created_at: string
      updated_at: string
    }[]
    const lexemes: Lexeme[] = lexemeRows.map((r) => ({
      id: r.id,
      lang: r.lang,
      form: r.form,
      ...(r.etymology !== null ? { etymology: r.etymology } : {}),
      ...(r.lang_data_json !== null ? { langData: JSON.parse(r.lang_data_json) as Record<string, string> } : {}),
      tags: JSON.parse(r.tags_json) as string[],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))

    const senseRows = db
      .prepare(
        `SELECT id, lexeme_id, definition, definition_translations_json, note, note_translations_json,
                part_of_speech, pronunciation, register, collocations_json, examples_json, tags_json, source
         FROM senses ORDER BY lexeme_id, sort_order, id`,
      )
      .all() as {
      id: string
      lexeme_id: string
      definition: string | null
      definition_translations_json: string | null
      note: string | null
      note_translations_json: string | null
      part_of_speech: string | null
      pronunciation: string | null
      register: string | null
      collocations_json: string | null
      examples_json: string
      tags_json: string
      source: string
    }[]
    const senses: Sense[] = senseRows.map((r) => ({
      id: r.id,
      lexemeId: r.lexeme_id,
      ...(r.definition !== null ? { definition: r.definition } : {}),
      ...(r.definition_translations_json !== null
        ? { definitionTranslations: JSON.parse(r.definition_translations_json) as Record<string, string> }
        : {}),
      ...(r.note !== null ? { note: r.note } : {}),
      ...(r.note_translations_json !== null
        ? { noteTranslations: JSON.parse(r.note_translations_json) as Record<string, string> }
        : {}),
      ...(r.part_of_speech !== null ? { partOfSpeech: r.part_of_speech as Sense['partOfSpeech'] } : {}),
      ...(r.pronunciation !== null ? { pronunciation: r.pronunciation } : {}),
      ...(r.register !== null ? { register: r.register as Sense['register'] } : {}),
      ...(r.collocations_json !== null ? { collocations: JSON.parse(r.collocations_json) as string[] } : {}),
      examples: JSON.parse(r.examples_json) as Sense['examples'],
      tags: JSON.parse(r.tags_json) as string[],
      source: r.source as Sense['source'],
    }))

    const relationRows = db
      .prepare('SELECT from_id, type, to_id FROM relations ORDER BY from_id, type, to_id')
      .all() as { from_id: string; type: SenseRelation['type']; to_id: string }[]
    const relations: SenseRelation[] = relationRows.map((r) => ({ from: r.from_id, type: r.type, to: r.to_id }))

    const symbols = (
      db.prepare('SELECT data_json FROM symbols ORDER BY lang, sort_order, id').all() as { data_json: string }[]
    ).map((r) => JSON.parse(r.data_json) as ContentData['symbols'][number])

    const grammar = (
      db.prepare('SELECT data_json FROM grammar_points ORDER BY lang, sort_order, id').all() as { data_json: string }[]
    ).map((r) => JSON.parse(r.data_json) as ContentData['grammar'][number])

    const stories = (db.prepare('SELECT data_json FROM stories ORDER BY id').all() as { data_json: string }[]).map(
      (r) => JSON.parse(r.data_json) as Story,
    )

    const passages = (db.prepare('SELECT data_json FROM passages ORDER BY id').all() as { data_json: string }[]).map(
      (r) => JSON.parse(r.data_json) as Passage,
    )

    const questions = (db.prepare('SELECT data_json FROM questions ORDER BY id').all() as { data_json: string }[]).map(
      (r) => JSON.parse(r.data_json) as Question,
    )

    return { lexemes, senses, relations, symbols, grammar, stories, passages, questions }
  }

  async saveContent(input: ContentData, _options: { release?: string[]; legacyEmpty?: boolean } = {}): Promise<void> {
    this.runTransaction((db) => this.writeContentInTx(db, input))
  }

  async loadReviews(): Promise<ReviewReport[]> {
    const db = this.ensureDb()
    const rows = db.prepare('SELECT data_json FROM review_reports ORDER BY lexeme_id').all() as { data_json: string }[]
    return rows.map((r) => reviewReportSchema.parse(JSON.parse(r.data_json)))
  }

  async saveReviewReport(lexemeId: string, report: ReviewReport | undefined): Promise<void> {
    checkId(lexemeId)
    this.runTransaction((db) => {
      if (report && report.findings.length) {
        db.prepare('INSERT OR REPLACE INTO review_reports (lexeme_id, data_json) VALUES (?, ?)').run(
          lexemeId,
          JSON.stringify(report),
        )
      } else {
        db.prepare('DELETE FROM review_reports WHERE lexeme_id = ?').run(lexemeId)
      }
    })
  }

  /** SQLite 寫入一律經過驗證與交易，沒有手改壞檔的待修正清單。 */
  async loadQuarantine(): Promise<QuarantinedFile[]> {
    return []
  }

  isQuarantined(_relPath: string): boolean {
    return false
  }

  async discardQuarantined(relPath: string): Promise<void> {
    throw new VaultError(`待修正區沒有這個檔：${relPath}`)
  }

  async loadProgress(): Promise<ReviewState[]> {
    return this.readProgress(this.ensureDb())
  }

  private readProgress(db: DatabaseSync): ReviewState[] {
    const rows = db.prepare('SELECT data_json FROM review_states ORDER BY item_type, item_id').all() as { data_json: string }[]
    return rows.map((r) => reviewStateSchema.parse(JSON.parse(r.data_json)))
  }

  async saveProgress(states: ReviewState[]): Promise<void> {
    this.runTransaction((db) => this.writeProgressInTx(db, states))
  }

  async loadReviewLog(): Promise<ReviewLogEntry[]> {
    const db = this.ensureDb()
    const rows = db.prepare('SELECT data_json FROM review_log ORDER BY seq ASC').all() as { data_json: string }[]
    return rows.map((r) => reviewLogEntrySchema.parse(JSON.parse(r.data_json)))
  }

  /** 每張卡、每一題的作答統計（舊紀錄的 rating 0–1 等於答錯） */
  async loadAnswerSummaries(): Promise<AnswerSummary[]> {
    return this.ensureDb()
      .prepare(
        `SELECT item_type AS itemType, item_id AS itemId, count(*) AS attempts, max(date) AS last,
           sum(coalesce(json_extract(data_json, '$.grade'), json_extract(data_json, '$.rating')) <= 1) AS wrong
         FROM review_log WHERE item_type IN ('sense', 'question') GROUP BY item_type, item_id`,
      )
      .all() as unknown as AnswerSummary[]
  }

  async appendReviewLog(entry: ReviewLogEntry): Promise<void> {
    this.runTransaction((db) => this.insertReviewLog(db, entry))
  }

  private insertReviewLog(db: DatabaseSync, entry: ReviewLogEntry): void {
    const valid = reviewLogEntrySchema.parse(entry)
    db.prepare('INSERT INTO review_log (date, item_type, item_id, data_json) VALUES (?, ?, ?, ?)').run(
      valid.date,
      valid.itemType,
      valid.itemId,
      JSON.stringify(valid),
    )
  }

  /** 收過的同步批次當時的 id 對照；沒收過是 undefined */
  async loadSyncBatch(id: string): Promise<MergeRemap | undefined> {
    const row = this.ensureDb().prepare('SELECT remap_json FROM sync_batches WHERE id = ?').get(id) as { remap_json: string } | undefined
    return row && (JSON.parse(row.remap_json) as MergeRemap)
  }

  /** 套用一批離線紀錄：內容、進度、複習紀錄與批次 id 在同一個交易裡寫入 */
  async saveSyncBatch(id: string, change: { content?: ContentData; progress: ReviewState[]; log: ReviewLogEntry[]; remap: MergeRemap }): Promise<void> {
    this.runTransaction((db) => {
      if (change.content) this.writeContentInTx(db, change.content)
      this.writeProgressInTx(db, change.progress)
      for (const entry of change.log) this.insertReviewLog(db, entry)
      db.prepare('INSERT INTO sync_batches (id, received_at, remap_json) VALUES (?, ?, ?)').run(id, new Date().toISOString(), JSON.stringify(change.remap))
    })
  }

  async loadPracticeSessions(): Promise<PracticeSession[]> {
    const db = this.ensureDb()
    const rows = db.prepare('SELECT data_json FROM practice_sessions ORDER BY created_at DESC, id ASC').all() as {
      data_json: string
    }[]
    return rows.map((r) => practiceSessionSchema.parse(JSON.parse(r.data_json)))
  }

  async savePracticeSessions(sessions: PracticeSession[]): Promise<void> {
    this.runTransaction((db) => this.writePracticeSessionsInTx(db, sessions))
  }

  async loadNotes(): Promise<Note[]> {
    const db = this.ensureDb()
    const rows = db
      .prepare('SELECT id, title, content, pinned, created_at, updated_at FROM notes ORDER BY pinned DESC, updated_at DESC, id ASC')
      .all() as { id: string; title: string; content: string; pinned: number; created_at: string; updated_at: string }[]
    return rows.map((r) =>
      noteSchema.parse({
        id: r.id,
        title: r.title,
        content: r.content,
        pinned: r.pinned !== 0,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }),
    )
  }

  async createNote(input: NoteCreate): Promise<Note> {
    const data = noteCreateSchema.parse(input)
    const now = new Date().toISOString()
    const note: Note = {
      id: `note.${crypto.randomUUID()}`,
      title: data.title,
      content: data.content,
      pinned: data.pinned,
      createdAt: now,
      updatedAt: now,
    }
    this.runTransaction((db) => {
      db.prepare('INSERT INTO notes (id, title, content, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        note.id,
        note.title,
        note.content,
        note.pinned ? 1 : 0,
        note.createdAt,
        note.updatedAt,
      )
    })
    return note
  }

  async updateNote(noteId: string, patch: NoteUpdate): Promise<Note | undefined> {
    checkId(noteId)
    const data = noteUpdateSchema.parse(patch)
    return this.runTransaction((db) => {
      const row = db
        .prepare('SELECT id, title, content, pinned, created_at, updated_at FROM notes WHERE id = ?')
        .get(noteId) as { id: string; title: string; content: string; pinned: number; created_at: string; updated_at: string } | undefined
      if (!row) return undefined
      const updated: Note = {
        id: row.id,
        title: data.title ?? row.title,
        content: data.content ?? row.content,
        pinned: data.pinned ?? row.pinned !== 0,
        createdAt: row.created_at,
        updatedAt: new Date().toISOString(),
      }
      db.prepare('UPDATE notes SET title = ?, content = ?, pinned = ?, updated_at = ? WHERE id = ?').run(
        updated.title,
        updated.content,
        updated.pinned ? 1 : 0,
        updated.updatedAt,
        updated.id,
      )
      return updated
    })
  }

  async deleteNote(noteId: string): Promise<boolean> {
    checkId(noteId)
    return this.runTransaction((db) => {
      const result = db.prepare('DELETE FROM notes WHERE id = ?').run(noteId)
      return Number(result.changes) > 0
    })
  }

  /** 分頁查詢詞庫（支援 FTS5 全文搜尋、語言篩選、排序，不需把整份 Vault 載入記憶體）。 */
  async queryLexemes(params: {
    q?: string
    langs?: string[]
    page?: number
    pageSize?: number
    sort?: 'recent' | 'alpha'
  } = {}): Promise<{ items: { lexeme: Lexeme; senses: Sense[] }[]; total: number; page: number; pageSize: number }> {
    const db = this.ensureDb()
    const page = Math.max(1, Math.floor(params.page ?? 1))
    const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20)))
    const where: string[] = []
    const binds: (string | number)[] = []

    if (params.langs?.length) {
      where.push(`l.lang IN (${params.langs.map(() => '?').join(', ')})`)
      binds.push(...params.langs)
    }

    const q = params.q?.trim() ?? ''
    let joinFts = ''
    if (q) {
      joinFts = 'INNER JOIN lexemes_fts f ON f.lexeme_id = l.id'
      if (q.length >= 3) {
        where.push('lexemes_fts MATCH ?')
        binds.push(ftsPhrase(q))
      } else {
        where.push('f.body LIKE ?')
        binds.push(`%${q}%`)
      }
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const orderSql = params.sort === 'alpha' ? 'ORDER BY l.form_lower ASC, l.id ASC' : 'ORDER BY l.created_at DESC, l.id ASC'
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM lexemes l ${joinFts} ${whereSql}`).get(...binds) as { c: number }).c
    const offset = (page - 1) * pageSize
    const lexRows = db
      .prepare(
        `SELECT l.id, l.lang, l.form, l.etymology, l.lang_data_json, l.tags_json, l.created_at, l.updated_at
         FROM lexemes l ${joinFts} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
      )
      .all(...binds, pageSize, offset) as {
      id: string
      lang: string
      form: string
      etymology: string | null
      lang_data_json: string | null
      tags_json: string
      created_at: string
      updated_at: string
    }[]

    if (!lexRows.length) return { items: [], total, page, pageSize }

    const ids = lexRows.map((r) => r.id)
    const senseRows = db
      .prepare(
        `SELECT id, lexeme_id, definition, definition_translations_json, note, note_translations_json,
                part_of_speech, pronunciation, register, collocations_json, examples_json, tags_json, source
         FROM senses WHERE lexeme_id IN (${ids.map(() => '?').join(', ')}) ORDER BY lexeme_id, sort_order, id`,
      )
      .all(...ids) as {
      id: string
      lexeme_id: string
      definition: string | null
      definition_translations_json: string | null
      note: string | null
      note_translations_json: string | null
      part_of_speech: string | null
      pronunciation: string | null
      register: string | null
      collocations_json: string | null
      examples_json: string
      tags_json: string
      source: string
    }[]

    const byLexeme = new Map<string, Sense[]>()
    for (const r of senseRows) {
      const sense: Sense = {
        id: r.id,
        lexemeId: r.lexeme_id,
        ...(r.definition !== null ? { definition: r.definition } : {}),
        ...(r.definition_translations_json !== null
          ? { definitionTranslations: JSON.parse(r.definition_translations_json) as Record<string, string> }
          : {}),
        ...(r.note !== null ? { note: r.note } : {}),
        ...(r.note_translations_json !== null
          ? { noteTranslations: JSON.parse(r.note_translations_json) as Record<string, string> }
          : {}),
        ...(r.part_of_speech !== null ? { partOfSpeech: r.part_of_speech as Sense['partOfSpeech'] } : {}),
        ...(r.pronunciation !== null ? { pronunciation: r.pronunciation } : {}),
        ...(r.register !== null ? { register: r.register as Sense['register'] } : {}),
        ...(r.collocations_json !== null ? { collocations: JSON.parse(r.collocations_json) as string[] } : {}),
        examples: JSON.parse(r.examples_json) as Sense['examples'],
        tags: JSON.parse(r.tags_json) as string[],
        source: r.source as Sense['source'],
      }
      const list = byLexeme.get(r.lexeme_id)
      if (list) list.push(sense)
      else byLexeme.set(r.lexeme_id, [sense])
    }

    const items = lexRows.map((r) => ({
      lexeme: {
        id: r.id,
        lang: r.lang,
        form: r.form,
        ...(r.etymology !== null ? { etymology: r.etymology } : {}),
        ...(r.lang_data_json !== null ? { langData: JSON.parse(r.lang_data_json) as Record<string, string> } : {}),
        tags: JSON.parse(r.tags_json) as string[],
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      },
      senses: byLexeme.get(r.id) ?? [],
    }))

    return { items, total, page, pageSize }
  }

  /** 分頁查詢題庫（支援 FTS5 全文搜尋、語言與題型篩選）。 */
  async queryQuestions(params: {
    q?: string
    langs?: string[]
    types?: string[]
    page?: number
    pageSize?: number
  } = {}): Promise<{ items: Question[]; total: number; page: number; pageSize: number }> {
    const db = this.ensureDb()
    const page = Math.max(1, Math.floor(params.page ?? 1))
    const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20)))
    const where: string[] = []
    const binds: (string | number)[] = []

    if (params.langs?.length) {
      where.push(`q.lang IN (${params.langs.map(() => '?').join(', ')})`)
      binds.push(...params.langs)
    }
    if (params.types?.length) {
      where.push(`q.type IN (${params.types.map(() => '?').join(', ')})`)
      binds.push(...params.types)
    }

    const q = params.q?.trim() ?? ''
    let joinFts = ''
    if (q) {
      joinFts = 'INNER JOIN questions_fts f ON f.question_id = q.id'
      if (q.length >= 3) {
        where.push('questions_fts MATCH ?')
        binds.push(ftsPhrase(q))
      } else {
        where.push('f.body LIKE ?')
        binds.push(`%${q}%`)
      }
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM questions q ${joinFts} ${whereSql}`).get(...binds) as { c: number }).c
    const offset = (page - 1) * pageSize
    const rows = db
      .prepare(`SELECT q.data_json FROM questions q ${joinFts} ${whereSql} ORDER BY q.id ASC LIMIT ? OFFSET ?`)
      .all(...binds, pageSize, offset) as { data_json: string }[]

    return { items: rows.map((r) => JSON.parse(r.data_json) as Question), total, page, pageSize }
  }
}

type Cell = string | number | null

/**
 * 讓一張表的內容等於 rows，只寫有變的列：整張清空重寫時，一萬多個詞改一條關係也要兩秒。
 * 前 keyCount 欄是主鍵。新增與修改立刻執行；回傳刪除多餘列的函式，由呼叫端照外鍵順序執行。
 */
function syncRows(db: DatabaseSync, table: string, columns: readonly string[], keyCount: number, rows: readonly Cell[][]): () => void {
  const keys = columns.slice(0, keyCount)
  const rest = columns.slice(keyCount)
  const keyOf = (cells: readonly Cell[]) => (keyCount === 1 ? String(cells[0]) : JSON.stringify(cells.slice(0, keyCount)))
  const stale = new Map<string, Cell[]>()
  for (const row of db.prepare(`SELECT ${columns.join(', ')} FROM ${table}`).all() as Record<string, Cell>[]) {
    const cells = columns.map((c) => row[c])
    stale.set(keyOf(cells), cells)
  }
  const upsert = db.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
     ON CONFLICT (${keys.join(', ')}) DO ${rest.length ? `UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'NOTHING'}`,
  )
  const seen = new Set<string>()
  for (const cells of rows) {
    const key = keyOf(cells)
    if (seen.has(key)) throw new VaultError(`${table} 有重複的 ID：${key}`)
    seen.add(key)
    const old = stale.get(key)
    stale.delete(key)
    if (!old || cells.some((cell, i) => cell !== old[i])) upsert.run(...cells)
  }
  return () => {
    const remove = db.prepare(`DELETE FROM ${table} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`)
    for (const cells of stale.values()) remove.run(...cells.slice(0, keyCount))
  }
}

/** 全文索引同樣只改有變的；id 欄沒有索引，所以用 rowid 刪 */
function syncFts(db: DatabaseSync, table: string, idColumn: string, texts: ReadonlyMap<string, string>): void {
  const remove = db.prepare(`DELETE FROM ${table} WHERE rowid = ?`)
  const kept = new Set<string>()
  for (const row of db.prepare(`SELECT rowid AS rid, ${idColumn} AS id, body FROM ${table}`).all() as { rid: number; id: string; body: string }[]) {
    if (!kept.has(row.id) && texts.get(row.id) === row.body) kept.add(row.id)
    else remove.run(row.rid)
  }
  const insert = db.prepare(`INSERT INTO ${table} (${idColumn}, body) VALUES (?, ?)`)
  for (const [id, body] of texts) if (!kept.has(id)) insert.run(id, body)
}

function ftsPhrase(query: string): string {
  return `"${query.replace(/"/g, '""')}"`
}

function lexemeSearchText(lexeme: Lexeme, senses: readonly Sense[]): string {
  const parts: string[] = [lexeme.form, ...(lexeme.tags ?? [])]
  for (const s of senses) {
    if (s.definition) parts.push(s.definition)
    if (s.definitionTranslations) parts.push(...Object.values(s.definitionTranslations))
    if (s.note) parts.push(s.note)
    if (s.noteTranslations) parts.push(...Object.values(s.noteTranslations))
    if (s.tags?.length) parts.push(...s.tags)
  }
  return parts.join(' ')
}

function questionSearchText(q: Question): string {
  const parts: string[] = [q.prompt, ...(q.tags ?? [])]
  if (typeof q.instruction === 'string') parts.push(q.instruction)
  else if (q.instruction) parts.push(...Object.values(q.instruction))
  if (typeof q.explanation === 'string') parts.push(q.explanation)
  else if (q.explanation) parts.push(...Object.values(q.explanation))
  return parts.join(' ')
}
