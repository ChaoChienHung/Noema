/**
 * Vault：把內容與進度存成 Git 友善的 JSON 檔。
 *
 *   <vault>/
 *     vault.json                    檔頭與格式版本
 *     lexemes/<lang>/<lexemeId>.json 詞 + 它的詞義 + from 是這些詞義的關係
 *     languages/<lang>/symbols.json 字母與音標（不進圖譜）
 *     stories/<storyId>.json        學習路線的故事（章、集、劇本與各語言的課）
 *     passages/<passageId>.json     閱讀文章
 *     questions/<questionId>.json   題目
 *     progress/review-states.json   個人 SRS 進度（和內容分開）
 *
 * 規格見 docs/specs/vault-spec.md。version 1（有 concepts/）的 Vault 在 init 時自動升級，見 upgradeFromV1；
 * 把多個詞寫在一起的詞在 init 時拆開，見 splitMultiWordForms。
 */
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { formatIssues } from './issues.ts'
import {
  EXCHANGE_VERSION,
  ID_PATTERN,
  emptyContent,
  entityKey,
  lexemeSchema,
  normalizeRelation,
  passageSchema,
  practiceSessionSchema,
  questionSchema,
  reviewStateSchema,
  senseRelationSchema,
  senseSchema,
  symbolSchema,
  storySchema,
  type ContentData,
  type PracticeSession,
  type ReviewState,
} from '../shared/model.ts'
import { parseExchangeFile, reviewKey } from '../shared/exchange.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { emptyReport, migrateContentV1, migrateProgressV1, type MigrationReport } from '../shared/migrate.ts'
import { remapPracticeSessions, remapReviewStates, splitMultiWordLexemes } from '../shared/splitForms.ts'

const lexemeFileSchema = z.object({
  lexeme: lexemeSchema,
  senses: z.array(senseSchema).default([]),
  relations: z.array(senseRelationSchema).default([]),
})
const symbolsFileSchema = z.object({ symbols: z.array(symbolSchema) })
const storyFileSchema = z.object({ story: storySchema })
const passageFileSchema = z.object({ passage: passageSchema })
const questionFileSchema = z.object({ question: questionSchema })
const vaultHeaderSchema = z.object({ format: z.literal('noema-vault'), version: z.literal(EXCHANGE_VERSION) })
const v1HeaderSchema = z.object({ format: z.literal('noema-vault'), version: z.literal(1) })

export class VaultError extends Error {
  readonly issues: { path: string; message: string }[]
  constructor(message: string, issues: { path: string; message: string }[] = []) {
    super(message)
    this.issues = issues
  }
}

function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n'
}

async function readJson(file: string): Promise<unknown | undefined> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
  if (/^(<{7}|={7}|>{7})( |$)/m.test(text)) {
    throw new VaultError(`檔案裡有 Git 衝突標記：${file}`, [
      { path: file, message: 'Git 衝突標記（<<<<<<< / ======= / >>>>>>>）：合併時有衝突還沒解決' },
    ])
  }
  try {
    return JSON.parse(text)
  } catch (err) {
    throw new VaultError(`無法解析 JSON：${file}`, [{ path: file, message: (err as Error).message }])
  }
}

/** 內容沒變就不寫，避免 Git 出現無意義的變更；寫入用暫存檔 + rename 保持原子性。 */
async function writeIfChanged(file: string, text: string): Promise<boolean> {
  const current = await readFile(file, 'utf8').catch(() => undefined)
  if (current === text) return false
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, file)
  return true
}

async function listJsonIds(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [] as string[]
    throw err
  })
  return names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -'.json'.length))
}

async function listDirs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return []
    throw err
  })
  return entries.filter((e) => e.isDirectory()).map((e) => e.name)
}

/** ID 已由 schema 限制字元；這裡再檢查一次，確保不會寫到 Vault 外面。 */
function entityFile(dir: string, id: string): string {
  if (!ID_PATTERN.test(id)) throw new VaultError(`不合法的 ID：${id}`)
  return path.join(dir, `${id}.json`)
}

export interface VaultOptions {
  /**
   * 記憶體快取：讀過一次就留在記憶體，之後的請求不再重讀整個 Vault。
   * 用 fs.watch 監看整個 Vault，任何檔案變動（自己寫入、git pull、手動編輯）都讓快取失效，
   * 下一個請求重讀，維持「重新整理就看得到」。監看啟動失敗就不快取（每次重讀，行為和以前一樣）。
   */
  cache?: boolean
}

type CacheEntry<T> = { generation: number; value: T }

export class Vault {
  readonly root: string
  private queue: Promise<unknown> = Promise.resolve()
  private readonly cacheEnabled: boolean
  private watcher?: FSWatcher
  /** 每次偵測到變動就加一；讀檔期間若有變動，讀到的結果不放進快取 */
  private generation = 0
  private contentCache?: CacheEntry<ContentData>
  private progressCache?: CacheEntry<ReviewState[]>
  private sessionsCache?: CacheEntry<PracticeSession[]>

  constructor(root: string, options: VaultOptions = {}) {
    this.root = path.resolve(root)
    this.cacheEnabled = options.cache ?? false
  }

  /** 是否正在使用快取（監看有成功啟動）。 */
  get caching(): boolean {
    return this.watcher !== undefined
  }

  /** 讓所有快取失效；外部變動、自己寫入都會呼叫。 */
  invalidate(): void {
    this.generation++
    this.contentCache = undefined
    this.progressCache = undefined
    this.sessionsCache = undefined
  }

  /** 停止監看（測試與關閉伺服器用）。 */
  close(): void {
    this.watcher?.close()
    this.watcher = undefined
  }

  private startWatching(): void {
    if (!this.cacheEnabled || this.watcher) return
    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, file) => {
        // 自己寫入時的暫存檔（*.tmp）會接著 rename 成正式檔，那次事件就足以失效
        if (typeof file === 'string' && file.endsWith('.tmp')) return
        this.invalidate()
      })
      this.watcher.on('error', () => {
        this.close()
        this.invalidate()
      })
    } catch {
      this.watcher = undefined
    }
  }

  private async cached<T>(
    get: () => CacheEntry<T> | undefined,
    set: (entry: CacheEntry<T>) => void,
    read: () => Promise<T>,
  ): Promise<T> {
    if (!this.caching) return read()
    const hit = get()
    if (hit && hit.generation === this.generation) return structuredClone(hit.value)
    const generation = this.generation
    const value = await read()
    if (generation === this.generation) set({ generation, value: structuredClone(value) })
    return value
  }

  async loadContent(): Promise<ContentData> {
    return this.cached(
      () => this.contentCache,
      (e) => (this.contentCache = e),
      () => this.readContent(),
    )
  }

  async loadProgress(): Promise<ReviewState[]> {
    return this.cached(
      () => this.progressCache,
      (e) => (this.progressCache = e),
      () => this.readProgress(),
    )
  }

  async loadPracticeSessions(): Promise<PracticeSession[]> {
    return this.cached(
      () => this.sessionsCache,
      (e) => (this.sessionsCache = e),
      () => this.readPracticeSessions(),
    )
  }

  private get passagesDir() {
    return path.join(this.root, 'passages')
  }
  private get questionsDir() {
    return path.join(this.root, 'questions')
  }
  private get lexemesDir() {
    return path.join(this.root, 'lexemes')
  }
  private get languagesDir() {
    return path.join(this.root, 'languages')
  }
  private get storiesDir() {
    return path.join(this.root, 'stories')
  }
  private get progressFile() {
    return path.join(this.root, 'progress', 'review-states.json')
  }
  private get practiceSessionsFile() {
    return path.join(this.root, 'progress', 'practice-sessions.json')
  }

  /** 寫入操作排隊執行，避免同時寫同一個檔案。 */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  /** 最近一次 init 時從 version 1 升級的報告；沒有升級時是 undefined。 */
  upgraded?: MigrationReport & { backup: string }

  /** Vault 不存在就建立；已存在就檢查格式版本，version 1 自動升級。 */
  async init(): Promise<void> {
    const headerFile = path.join(this.root, 'vault.json')
    const header = await readJson(headerFile)
    if (header === undefined) {
      await mkdir(this.root, { recursive: true })
      await writeIfChanged(headerFile, toJson({ format: 'noema-vault', version: EXCHANGE_VERSION }))
    } else if (v1HeaderSchema.safeParse(header).success) {
      await this.upgradeFromV1()
    } else {
      const parsed = vaultHeaderSchema.safeParse(header)
      if (!parsed.success) {
        throw new VaultError(`${headerFile} 不是支援的 Noema Vault 版本`, formatIssues(parsed.error, 'vault.json'))
      }
    }
    await this.splitMultiWordForms()
    this.startWatching()
  }

  /** 最近一次 init 時把多個詞寫在一起的詞拆開的報告；沒有拆時是 undefined。 */
  splitForms?: { lexemes: number; backup: string }

  /**
   * 一個詞檔只放一個詞：把「揭穿、駁斥」這類詞拆成多個詞（規則見 shared/splitForms.ts）。
   * 有要拆的詞時，先把整份內容與進度存成 split-backup.json，再寫回；沒有就什麼都不動。
   */
  private async splitMultiWordForms(): Promise<void> {
    const content = await this.readContent()
    const { content: next, senseMap, split } = splitMultiWordLexemes(content)
    if (!split) return
    const states = await this.readProgress()
    const sessions = await this.readPracticeSessions()
    const backup = 'split-backup.json'
    await writeIfChanged(
      path.join(this.root, backup),
      toJson({ format: 'noema', version: EXCHANGE_VERSION, ...content, progress: { reviewStates: states, practiceSessions: sessions } }),
    )
    await this.saveContent(next)
    await this.saveProgress(remapReviewStates(states, senseMap))
    await this.savePracticeSessions(remapPracticeSessions(sessions, senseMap))
    this.splitForms = { lexemes: split, backup }
  }

  /**
   * version 1 → 2：讀出舊的概念與詞檔，照 shared/migrate.ts 遷移內容與進度，驗證通過才寫入。
   * 寫入前先把舊資料整份存成 migration-backup-v1.json（內容與進度），可以確認無誤後自行刪除。
   * 任何驗證失敗都不動 Vault，直接拒絕啟動。
   */
  private async upgradeFromV1(): Promise<void> {
    const conceptsDir = path.join(this.root, 'concepts')
    const v1: Record<string, unknown[]> = { concepts: [], relations: [], lexemes: [], senses: [] }
    for (const id of await listJsonIds(conceptsDir)) {
      const f = (await readJson(path.join(conceptsDir, `${id}.json`))) as { concept?: unknown; relations?: unknown[] }
      if (f?.concept) v1.concepts.push(f.concept)
      v1.relations.push(...(f?.relations ?? []))
    }
    for (const lang of await listDirs(this.lexemesDir)) {
      const dir = path.join(this.lexemesDir, lang)
      for (const id of await listJsonIds(dir)) {
        const f = (await readJson(path.join(dir, `${id}.json`))) as { lexeme?: unknown; senses?: unknown[] }
        if (f?.lexeme) v1.lexemes.push(f.lexeme)
        v1.senses.push(...(f?.senses ?? []))
      }
    }
    const readAll = async (dir: string, key: string) => {
      const items: unknown[] = []
      for (const id of await listJsonIds(dir)) {
        const f = (await readJson(path.join(dir, `${id}.json`))) as Record<string, unknown> | undefined
        if (f?.[key]) items.push(f[key])
      }
      return items
    }
    const symbols: unknown[] = []
    for (const lang of await listDirs(this.languagesDir)) {
      const f = (await readJson(path.join(this.languagesDir, lang, 'symbols.json'))) as { symbols?: unknown[] } | undefined
      symbols.push(...(f?.symbols ?? []))
    }
    const v1File = {
      format: 'noema',
      version: 1,
      ...v1,
      symbols,
      stories: await readAll(this.storiesDir, 'story'),
      passages: await readAll(this.passagesDir, 'passage'),
      questions: await readAll(this.questionsDir, 'question'),
    }
    const v1Progress = {
      format: 'noema-progress',
      version: 1,
      reviewStates: (await readJson(this.progressFile)) ?? [],
      practiceSessions: (await readJson(this.practiceSessionsFile)) ?? [],
    }

    const report = emptyReport()
    const { file, map } = migrateContentV1(v1File, report)
    const content = parseExchangeFile(file)
    if (!content.ok) throw new VaultError('Vault 從 version 1 升級失敗：內容驗證錯誤，Vault 沒有被修改', content.issues)
    const progressRaw = migrateProgressV1(v1Progress, map, report)
    const states = z.array(reviewStateSchema).safeParse(progressRaw.reviewStates)
    const sessions = z.array(practiceSessionSchema).safeParse(progressRaw.practiceSessions)
    if (!states.success || !sessions.success) {
      const error = states.success ? sessions.error! : states.error
      throw new VaultError('Vault 從 version 1 升級失敗：進度驗證錯誤，Vault 沒有被修改', formatIssues(error, 'progress'))
    }

    const backup = 'migration-backup-v1.json'
    await writeIfChanged(path.join(this.root, backup), toJson({ content: v1File, progress: v1Progress }))
    await this.saveContent(content.value)
    await this.saveProgress(states.data)
    await this.savePracticeSessions(sessions.data)
    await rm(conceptsDir, { recursive: true, force: true })
    await writeIfChanged(path.join(this.root, 'vault.json'), toJson({ format: 'noema-vault', version: EXCHANGE_VERSION }))
    this.upgraded = { ...report, backup }
  }

  private async readContent(): Promise<ContentData> {
    const content = emptyContent()
    const issues: { path: string; message: string }[] = []

    for (const langDir of await listDirs(this.lexemesDir)) {
      if (!isKnownLanguage(langDir)) {
        issues.push({ path: `lexemes/${langDir}/`, message: '不在語言註冊表中的語言資料夾' })
        continue
      }
      const dir = path.join(this.lexemesDir, langDir)
      for (const id of await listJsonIds(dir)) {
        const rel = `lexemes/${langDir}/${id}.json`
        const parsed = lexemeFileSchema.safeParse(await readJson(path.join(dir, `${id}.json`)))
        if (!parsed.success) {
          issues.push(...formatIssues(parsed.error, rel))
          continue
        }
        const f = parsed.data
        if (f.lexeme.id !== id) issues.push({ path: rel, message: `檔名與 lexeme.id（${f.lexeme.id}）不一致` })
        if (f.lexeme.lang !== langDir) issues.push({ path: rel, message: `lexeme.lang（${f.lexeme.lang}）與資料夾不一致` })
        if (f.senses.some((s) => s.lexemeId !== id)) issues.push({ path: rel, message: '詞義的 lexemeId 必須是這個詞' })
        const own = new Set(f.senses.map((s) => s.id))
        if (f.relations.some((r) => !own.has(r.from))) issues.push({ path: rel, message: '關係的 from 必須是這個詞的詞義' })
        content.lexemes.push(f.lexeme)
        content.senses.push(...f.senses)
        content.relations.push(...f.relations)
      }
    }
    for (const langDir of await listDirs(this.languagesDir)) {
      if (!isKnownLanguage(langDir)) {
        issues.push({ path: `languages/${langDir}/`, message: '不在語言註冊表中的語言資料夾' })
        continue
      }
      const rel = `languages/${langDir}/symbols.json`
      const raw = await readJson(path.join(this.languagesDir, langDir, 'symbols.json'))
      if (raw === undefined) continue
      const parsed = symbolsFileSchema.safeParse(raw)
      if (!parsed.success) {
        issues.push(...formatIssues(parsed.error, rel))
        continue
      }
      parsed.data.symbols.forEach((s, i) => {
        if (s.lang !== langDir) issues.push({ path: `${rel}:symbols[${i}].lang`, message: `lang（${s.lang}）與資料夾不一致` })
      })
      content.symbols.push(...parsed.data.symbols)
    }
    for (const id of await listJsonIds(this.storiesDir)) {
      const rel = `stories/${id}.json`
      const parsed = storyFileSchema.safeParse(await readJson(path.join(this.storiesDir, `${id}.json`)))
      if (!parsed.success) issues.push(...formatIssues(parsed.error, rel))
      else if (parsed.data.story.id !== id) issues.push({ path: rel, message: '檔名與 story.id 不一致' })
      else content.stories.push(parsed.data.story)
    }
    for (const id of await listJsonIds(this.passagesDir)) {
      const rel = `passages/${id}.json`
      const parsed = passageFileSchema.safeParse(await readJson(path.join(this.passagesDir, `${id}.json`)))
      if (!parsed.success) issues.push(...formatIssues(parsed.error, rel))
      else if (parsed.data.passage.id !== id) issues.push({ path: rel, message: '檔名與 passage.id 不一致' })
      else content.passages.push(parsed.data.passage)
    }
    for (const id of await listJsonIds(this.questionsDir)) {
      const rel = `questions/${id}.json`
      const parsed = questionFileSchema.safeParse(await readJson(path.join(this.questionsDir, `${id}.json`)))
      if (!parsed.success) issues.push(...formatIssues(parsed.error, rel))
      else if (parsed.data.question.id !== id) issues.push({ path: rel, message: '檔名與 question.id 不一致' })
      else content.questions.push(parsed.data.question)
    }

    if (issues.length) throw new VaultError('Vault 內有格式錯誤的檔案', issues)
    return content
  }

  /** 把整份內容寫回 Vault：只寫有變的檔案，刪掉已不存在的項目。 */
  async saveContent(content: ContentData): Promise<void> {
    this.invalidate()
    const lexemeFiles = new Map(
      content.lexemes.map((lexeme) => [
        lexeme.id,
        { lexeme, senses: [] as ContentData['senses'], relations: [] as ContentData['relations'] },
      ]),
    )
    const lexemeOfSense = new Map<string, string>()
    for (const s of content.senses) {
      const f = lexemeFiles.get(s.lexemeId)
      if (!f) throw new VaultError(`找不到詞 ${s.lexemeId}，無法寫入`)
      f.senses.push(s)
      lexemeOfSense.set(s.id, s.lexemeId)
    }
    // 關係是對稱的，存一筆在 from（排序後較小的那端）詞義所屬的詞檔；依識別鍵排序讓 diff 穩定
    for (const r of [...content.relations].sort((a, b) => entityKey('relations', a).localeCompare(entityKey('relations', b)))) {
      const relation = normalizeRelation(r)
      const f = lexemeFiles.get(lexemeOfSense.get(relation.from) ?? '')
      if (!f) throw new VaultError(`找不到詞義 ${relation.from}，無法寫入關係`)
      f.relations.push(relation)
    }
    const fileOf = (f: { lexeme: unknown; senses: unknown[]; relations: unknown[] }) =>
      toJson(f.relations.length ? f : { lexeme: f.lexeme, senses: f.senses })
    const langs = new Set([...(await listDirs(this.lexemesDir)), ...content.lexemes.map((l) => l.lang)])
    for (const lang of langs) {
      if (!isKnownLanguage(lang)) continue
      const files = [...lexemeFiles.values()].filter((f) => f.lexeme.lang === lang)
      await this.syncDir(path.join(this.lexemesDir, lang), new Map(files.map((f) => [f.lexeme.id, fileOf(f)])))
    }
    const symbolLangs = new Set([...(await listDirs(this.languagesDir)), ...content.symbols.map((s) => s.lang)])
    for (const lang of symbolLangs) {
      if (!isKnownLanguage(lang)) continue
      const symbols = content.symbols
        .filter((s) => s.lang === lang)
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
      await this.syncFile(path.join(this.languagesDir, lang, 'symbols.json'), symbols.length ? { symbols } : undefined)
    }
    await this.syncDir(this.storiesDir, new Map(content.stories.map((st) => [st.id, toJson({ story: st })])))
    await this.syncDir(this.passagesDir, new Map(content.passages.map((p) => [p.id, toJson({ passage: p })])))
    await this.syncDir(this.questionsDir, new Map(content.questions.map((q) => [q.id, toJson({ question: q })])))
    // 寫入期間若有請求讀到一半的狀態，這裡再失效一次，不依賴監看事件的時機
    this.invalidate()
  }

  /** 有內容就寫（沒變不寫），沒有就刪掉。 */
  private async syncFile(file: string, value: unknown): Promise<void> {
    if (value === undefined) await rm(file, { force: true })
    else await writeIfChanged(file, toJson(value))
  }

  private async syncDir(dir: string, files: Map<string, string>): Promise<void> {
    for (const [id, text] of files) await writeIfChanged(entityFile(dir, id), text)
    for (const id of await listJsonIds(dir)) {
      if (!files.has(id)) await rm(path.join(dir, `${id}.json`))
    }
  }

  private async readProgress(): Promise<ReviewState[]> {
    const parsed = z.array(reviewStateSchema).safeParse((await readJson(this.progressFile)) ?? [])
    if (!parsed.success) {
      throw new VaultError('進度檔格式錯誤', formatIssues(parsed.error, 'progress/review-states.json'))
    }
    return parsed.data
  }

  /** 依識別鍵排序後寫入，讓 Git diff 穩定。 */
  async saveProgress(states: ReviewState[]): Promise<void> {
    this.invalidate()
    const sorted = [...states].sort((a, b) => reviewKey(a).localeCompare(reviewKey(b)))
    await writeIfChanged(this.progressFile, toJson(sorted))
    this.invalidate()
  }

  private async readPracticeSessions(): Promise<PracticeSession[]> {
    const parsed = z.array(practiceSessionSchema).safeParse((await readJson(this.practiceSessionsFile)) ?? [])
    if (!parsed.success) {
      throw new VaultError('練習紀錄檔格式錯誤', formatIssues(parsed.error, 'progress/practice-sessions.json'))
    }
    return parsed.data
  }

  /** 依建立時間新到舊（同時間依 id）排序後寫入，讓 Git diff 穩定。 */
  async savePracticeSessions(sessions: PracticeSession[]): Promise<void> {
    this.invalidate()
    const sorted = [...sessions].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    )
    await writeIfChanged(this.practiceSessionsFile, toJson(sorted))
    this.invalidate()
  }
}
