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
 *     review/<lexemeId>.json        agent 檢查卡片的回報（不是內容，處理完刪除）
 *
 * 規格見 docs/specs/vault-spec.md。只支援目前的格式版本（舊版 Vault 不再自動升級）；
 * 把多個詞寫在一起的詞在 init 時拆開，見 splitMultiWordForms。
 *
 * 壞檔隔離（docs/design/vault-quarantine-design.md）：逐檔驗證，讀不進來的檔只隔離自己、放進「待修正」區，其他照常載入；
 * 指向待修正內容（或已不存在）的參照先隱藏、寫入時補回，不刪；寫入絕不覆蓋或刪除待修正的檔。vault.json 壞掉仍拒絕啟動。
 */
import { watch, type FSWatcher } from 'node:fs'
import { appendFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import {
  EXCHANGE_VERSION,
  ID_PATTERN,
  VAULT_VERSION,
  emptyContent,
  entityKey,
  normalizeRelation,
  practiceSessionSchema,
  reviewStateSchema,
  reviewLogEntrySchema,
  type ContentData,
  type PracticeSession,
  type QuarantinedFile,
  type ReviewReport,
  type ReviewState,
  type ReviewLogEntry,
  type SenseRelation,
} from '../shared/model.ts'
import { formatIssues, validateVaultFile, vaultFileRef, type VaultFileResult } from '../shared/vaultFiles.ts'
import { reviewKey, storyEpisodes } from '../shared/exchange.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { remapPracticeSessions, remapReviewStates, splitMultiWordLexemes } from '../shared/splitForms.ts'
import { adoptPlaceholders, packPlaceholders, unpackPlaceholders, type OwnedLinks } from '../shared/placeholders.ts'

/** 2：佔位卡還是一個詞一個檔（啟動時自動升到 3）；3：佔位卡存成 `links`（見 shared/placeholders.ts） */
const vaultHeaderSchema = z.object({ format: z.literal('noema-vault'), version: z.union([z.literal(2), z.literal(3), z.literal(VAULT_VERSION)]) })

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

/** 讀過的單一檔：原文與驗證結果（結果只讀，用的時候複製） */
type FileEntry = { text: string; result: VaultFileResult }

/**
 * 載入時先隱藏的參照：指向待修正的檔（或已經不存在）的詞義、文章、集。
 * 內容裡看不到它們（參照檢查才會過），寫入時補回檔案，修好之後自然恢復。
 */
interface HiddenRefs {
  relations: SenseRelation[]
  questions: Map<string, { senseIds: string[]; passageId?: string; episodeId?: string }>
  passages: Map<string, string[]>
  symbols: Map<string, string>
}

interface Snapshot {
  content: ContentData
  quarantine: QuarantinedFile[]
  hidden: HiddenRefs
  /** agent 檢查卡片的回報（review/） */
  reviews: ReviewReport[]
}

function emptyHidden(): HiddenRefs {
  return { relations: [], questions: new Map(), passages: new Map(), symbols: new Map() }
}

/** 參照不到的東西先拿掉，記在 hidden；內容裡剩下的參照都找得到。 */
function hideDanglingRefs(content: ContentData): HiddenRefs {
  const hidden = emptyHidden()
  const senses = new Set(content.senses.map((s) => s.id))
  const passages = new Set(content.passages.map((p) => p.id))
  const episodes = new Set(content.stories.flatMap((st) => storyEpisodes(st).map((e) => e.id)))
  content.relations = content.relations.filter((r) => {
    const ok = senses.has(r.from) && senses.has(r.to)
    if (!ok) hidden.relations.push(r)
    return ok
  })
  for (const q of content.questions) {
    const missing = q.senseIds.filter((id) => !senses.has(id))
    const passageId = q.passageId && !passages.has(q.passageId) ? q.passageId : undefined
    const episodeId = q.episodeId && !episodes.has(q.episodeId) ? q.episodeId : undefined
    if (!missing.length && !passageId && !episodeId) continue
    hidden.questions.set(q.id, { senseIds: missing, passageId, episodeId })
    q.senseIds = q.senseIds.filter((id) => senses.has(id))
    if (passageId) delete q.passageId
    if (episodeId) delete q.episodeId
  }
  for (const p of content.passages) {
    const missing = p.senseIds.filter((id) => !senses.has(id))
    if (!missing.length) continue
    hidden.passages.set(p.id, missing)
    p.senseIds = p.senseIds.filter((id) => senses.has(id))
  }
  for (const sym of content.symbols) {
    if (sym.episodeId && !episodes.has(sym.episodeId)) {
      hidden.symbols.set(sym.id, sym.episodeId)
      delete sym.episodeId
    }
  }
  return hidden
}

/**
 * 寫入前把隱藏的參照補回去：還有待修正的檔（可能修好後就接得上），或另一端已經回來時補；
 * 待修正區清空後還接不上的，就是真的不存在了，不再補（等於清掉）。
 */
function restoreHiddenRefs(content: ContentData, hidden: HiddenRefs, quarantineLeft: boolean): ContentData {
  const senses = new Set(content.senses.map((s) => s.id))
  const passages = new Set(content.passages.map((p) => p.id))
  const episodes = new Set(content.stories.flatMap((st) => storyEpisodes(st).map((e) => e.id)))
  const keep = (present: boolean) => quarantineLeft || present
  const ownSenses = new Set(content.senses.map((s) => s.id))
  const relationKeys = new Set(content.relations.map((r) => entityKey('relations', r)))
  const relations = [
    ...content.relations,
    ...hidden.relations.filter(
      (r) =>
        // 關係存在 from 的詞檔裡：那個詞還在才補，另一端還在待修正或已經回來
        ownSenses.has(r.from) &&
        !relationKeys.has(entityKey('relations', r)) &&
        keep(senses.has(r.to) && senses.has(r.from)),
    ),
  ]
  const questions = content.questions.map((q) => {
    const h = hidden.questions.get(q.id)
    if (!h) return q
    const next = { ...q, senseIds: [...q.senseIds, ...h.senseIds.filter((id) => !q.senseIds.includes(id) && keep(senses.has(id)))] }
    if (h.passageId && q.passageId === undefined && keep(passages.has(h.passageId))) next.passageId = h.passageId
    if (h.episodeId && q.episodeId === undefined && keep(episodes.has(h.episodeId))) next.episodeId = h.episodeId
    return next
  })
  const passageList = content.passages.map((p) => {
    const ids = hidden.passages.get(p.id)
    return ids ? { ...p, senseIds: [...p.senseIds, ...ids.filter((id) => !p.senseIds.includes(id) && keep(senses.has(id)))] } : p
  })
  const symbols = content.symbols.map((sym) => {
    const ep = hidden.symbols.get(sym.id)
    return ep && sym.episodeId === undefined && keep(episodes.has(ep)) ? { ...sym, episodeId: ep } : sym
  })
  return { ...content, relations, questions, passages: passageList, symbols }
}

export class Vault {
  readonly root: string
  private queue: Promise<unknown> = Promise.resolve()
  private readonly cacheEnabled: boolean
  private watcher?: FSWatcher
  /** 每次偵測到變動就加一；讀檔期間若有變動，讀到的結果不放進快取 */
  private generation = 0
  private contentCache?: CacheEntry<Snapshot>
  /** 最近一次讀到的待修正清單與隱藏參照；寫入時用來保護與補回 */
  private lastSnapshot?: Snapshot
  private progressCache?: CacheEntry<ReviewState[]>
  /**
   * 逐檔快取（只在監看啟動時用）：路徑 → 上次讀到的原文與驗證結果。
   * 監看回報哪個檔變了就只丟那個檔，所以重讀 Vault 只讀有變的檔；寫入時原文一樣的檔不用再去讀硬碟比對。
   * 5 萬個詞時，整份重讀與存檔從數十秒降到不到一秒（見 docs/specs/vault-spec.md）。
   */
  private readonly files = new Map<string, FileEntry>()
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
        // 不知道是哪個檔（或是資料夾整個搬動）時，逐檔快取全丟
        if (typeof file === 'string' && file.endsWith('.json')) this.files.delete(file.split(path.sep).join('/'))
        else this.files.clear()
        this.invalidate()
      })
      this.watcher.on('error', () => {
        this.close()
        this.files.clear()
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

  private async loadSnapshot(): Promise<Snapshot> {
    const snapshot = await this.cached(
      () => this.contentCache,
      (e) => (this.contentCache = e),
      () => this.readSnapshot(),
    )
    this.lastSnapshot = snapshot
    return snapshot
  }

  async loadContent(): Promise<ContentData> {
    return (await this.loadSnapshot()).content
  }

  /** agent 檢查卡片的回報，依詞排序。 */
  async loadReviews(): Promise<ReviewReport[]> {
    return (await this.loadSnapshot()).reviews
  }

  /** 寫回一個詞的檢查回報；沒有剩下的建議就刪掉檔案。 */
  async saveReviewReport(lexemeId: string, report: ReviewReport | undefined): Promise<void> {
    this.invalidate()
    const file = entityFile(this.reviewDir, lexemeId)
    const rel = path.relative(this.root, file).split(path.sep).join('/')
    if (report && report.findings.length) await this.writeKnown(rel, toJson(report))
    else await this.removeKnown(rel)
    this.invalidate()
  }

  /** 「待修正」區：讀不進來的檔，依路徑排序。 */
  async loadQuarantine(): Promise<QuarantinedFile[]> {
    return (await this.loadSnapshot()).quarantine
  }

  async loadProgress(): Promise<ReviewState[]> {
    return this.cached(
      () => this.progressCache,
      (e) => (this.progressCache = e),
      () => this.readProgress(),
    )
  }

  async loadReviewLog(): Promise<ReviewLogEntry[]> {
    let text: string
    try {
      text = await readFile(path.join(this.root, 'progress', 'review-log.jsonl'), 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
    return text.split('\n').filter((line) => line.trim()).map((line, i) => {
      try { return reviewLogEntrySchema.parse(JSON.parse(line)) }
      catch { throw new VaultError(`複習紀錄第 ${i + 1} 行格式錯誤`) }
    })
  }

  async appendReviewLog(entry: ReviewLogEntry): Promise<void> {
    const valid = reviewLogEntrySchema.parse(entry)
    const dir = path.join(this.root, 'progress')
    await mkdir(dir, { recursive: true })
    await appendFile(path.join(dir, 'review-log.jsonl'), JSON.stringify(valid) + '\n', 'utf8')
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
  private get reviewDir() {
    return path.join(this.root, 'review')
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

  /** 唯讀開啟前檢查，避免 CLI 預覽建立或遷移 Vault。 */
  async requireCurrentVersion(): Promise<void> {
    const header = vaultHeaderSchema.safeParse(await readJson(path.join(this.root, 'vault.json')))
    if (!header.success || header.data.version !== VAULT_VERSION) throw new Error('請先用 Noema 初始化或升級 Vault')
  }

  /** Vault 不存在就建立；已存在就檢查格式版本（2、3 會升到目前的版本，更新的版本不能開）。 */
  async init(): Promise<void> {
    const headerFile = path.join(this.root, 'vault.json')
    const header = await readJson(headerFile)
    let version: number = VAULT_VERSION
    if (header === undefined) {
      await mkdir(this.root, { recursive: true })
      await writeIfChanged(headerFile, toJson({ format: 'noema-vault', version: VAULT_VERSION }))
    } else {
      const parsed = vaultHeaderSchema.safeParse(header)
      if (!parsed.success) {
        throw new VaultError(`${headerFile} 不是支援的 Noema Vault 版本`, formatIssues(parsed.error, 'vault.json'))
      }
      version = parsed.data.version
    }
    // 先開始監看：拆詞時讀的檔就進逐檔快取，啟動不用整份讀兩次
    this.startWatching()
    await this.splitMultiWordForms()
    if (version < 3) await this.upgradeToPlaceholderLinks(headerFile)
    // 3 → 4（多了同詞族關係）不用轉換資料，只更新版本號
    if (version < VAULT_VERSION) await writeIfChanged(headerFile, toJson({ format: 'noema-vault', version: VAULT_VERSION }))
  }

  /** 最近一次 init 時把佔位卡收成連結的報告；沒有升級時是 undefined。 */
  placeholderUpgrade?: { lexemes: number; backup: string }

  /**
   * Vault 2 → 3：把只有拼法的鎖定卡（佔位卡）從各自的詞檔收進連到它的詞檔的 `links`。
   * 先把整份內容與進度存成 placeholder-backup.json，再整份寫回、更新 vault.json。
   */
  private async upgradeToPlaceholderLinks(headerFile: string): Promise<void> {
    const snapshot = await this.readSnapshot()
    this.lastSnapshot = snapshot
    const states = await this.readProgress()
    const sessions = await this.readPracticeSessions()
    const { packed } = packPlaceholders(snapshot.content, { ...this.placeholderGuards(snapshot.content, snapshot, states, sessions), legacyEmpty: true })
    const backup = 'placeholder-backup.json'
    if (packed.size) {
      await writeIfChanged(
        path.join(this.root, backup),
        toJson({ format: 'noema', version: EXCHANGE_VERSION, ...snapshot.content, progress: { reviewStates: states, practiceSessions: sessions } }),
      )
      await this.saveContent(snapshot.content, { legacyEmpty: true })
      this.placeholderUpgrade = { lexemes: packed.size, backup }
    }
    await writeIfChanged(headerFile, toJson({ format: 'noema-vault', version: VAULT_VERSION }))
  }

  /** 哪些意思被引用、哪些詞要保留詞檔：佔位卡不能有進度、題目、文章、練習、檢查回報或隱藏參照 */
  private placeholderGuards(content: ContentData, snapshot: Snapshot, states: readonly ReviewState[], sessions: readonly PracticeSession[]) {
    const referencedSenses = new Set<string>()
    for (const st of states) if (st.itemType === 'sense') referencedSenses.add(st.itemId)
    for (const q of content.questions) for (const id of q.senseIds) referencedSenses.add(id)
    for (const p of content.passages) for (const id of p.senseIds) referencedSenses.add(id)
    for (const x of sessions) for (const id of x.senseIds) referencedSenses.add(id)
    for (const r of snapshot.hidden.relations) referencedSenses.add(r.from).add(r.to)
    for (const h of snapshot.hidden.questions.values()) for (const id of h.senseIds) referencedSenses.add(id)
    for (const ids of snapshot.hidden.passages.values()) for (const id of ids) referencedSenses.add(id)
    for (const r of snapshot.reviews) for (const f of r.findings) if (f.senseId) referencedSenses.add(f.senseId)
    return { referencedSenses, keepLexemes: new Set(snapshot.reviews.map((r) => r.lexemeId)) }
  }

  /** 最近一次 init 時把多個詞寫在一起的詞拆開的報告；沒有拆時是 undefined。 */
  splitForms?: { lexemes: number; backup: string }

  /**
   * 一個詞檔只放一個詞：把「揭穿、駁斥」這類詞拆成多個詞（規則見 shared/splitForms.ts）。
   * 有要拆的詞時，先把整份內容與進度存成 split-backup.json，再寫回；沒有就什麼都不動。
   */
  private async splitMultiWordForms(): Promise<void> {
    const snapshot = await this.readSnapshot()
    this.lastSnapshot = snapshot
    const content = snapshot.content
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


  /** 讀一個檔交給 validateVaultFile；失敗就放進待修正（附原文）。 */
  private async readFileInto(
    rel: string,
    content: ContentData,
    quarantine: QuarantinedFile[],
    reviews?: ReviewReport[],
    owned?: OwnedLinks[],
  ): Promise<void> {
    let entry = this.caching ? this.files.get(rel) : undefined
    if (!entry) {
      const text = await readFile(path.join(this.root, rel), 'utf8').catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return undefined
        throw err
      })
      if (text === undefined) return
      entry = { text, result: validateVaultFile(rel, text) }
      if (this.caching) this.files.set(rel, entry)
    }
    const { text } = entry
    // 快取裡的結果不能被這次的內容改到（hideDanglingRefs 與 API 會改物件），所以複製一份
    const result = this.caching ? structuredClone(entry.result) : entry.result
    if (!result.ok) {
      quarantine.push({ path: rel, kind: vaultFileRef(rel)!.kind, text, issues: result.issues })
      return
    }
    if (result.report) reviews?.push(result.report)
    if (result.links?.length) owned?.push({ owner: result.content.lexemes[0], links: result.links })
    for (const kind of Object.keys(content) as (keyof ContentData)[]) {
      ;(content[kind] as unknown[]).push(...result.content[kind])
    }
  }

  /**
   * 寫一個 Vault 內的檔：逐檔快取裡的原文一樣就不用讀硬碟比對。
   * 寫了就立刻更新快取，不等監看事件（事件晚到，中間的讀取不能讀到舊的）。
   */
  private async writeKnown(rel: string, text: string): Promise<void> {
    if (this.caching && this.files.get(rel)?.text === text) return
    await writeIfChanged(path.join(this.root, rel), text)
    if (this.caching) this.files.set(rel, { text, result: validateVaultFile(rel, text) })
  }

  /** 刪一個 Vault 內的檔，同時丟掉它的逐檔快取。 */
  private async removeKnown(rel: string): Promise<void> {
    await rm(path.join(this.root, rel), { force: true })
    this.files.delete(rel)
  }

  private async readSnapshot(): Promise<Snapshot> {
    const content = emptyContent()
    const quarantine: QuarantinedFile[] = []
    const folder = (rel: string, message: string) => quarantine.push({ path: rel, kind: 'folder', issues: [{ path: rel, message }] })
    const owned: OwnedLinks[] = []

    for (const lang of await listDirs(this.lexemesDir)) {
      if (!isKnownLanguage(lang)) {
        folder(`lexemes/${lang}/`, '不在語言註冊表中的語言資料夾：裡面的詞都沒有載入')
        continue
      }
      for (const id of await listJsonIds(path.join(this.lexemesDir, lang)))
        await this.readFileInto(`lexemes/${lang}/${id}.json`, content, quarantine, undefined, owned)
    }
    unpackPlaceholders(content, owned)
    for (const lang of await listDirs(this.languagesDir)) {
      if (!isKnownLanguage(lang)) {
        folder(`languages/${lang}/`, '不在語言註冊表中的語言資料夾：裡面的字母與音標都沒有載入')
        continue
      }
      await this.readFileInto(`languages/${lang}/symbols.json`, content, quarantine)
    }
    for (const [dir, name] of [
      [this.storiesDir, 'stories'],
      [this.passagesDir, 'passages'],
      [this.questionsDir, 'questions'],
    ] as const) {
      for (const id of await listJsonIds(dir)) await this.readFileInto(`${name}/${id}.json`, content, quarantine)
    }

    const reviews: ReviewReport[] = []
    for (const id of await listJsonIds(this.reviewDir)) await this.readFileInto(`review/${id}.json`, content, quarantine, reviews)

    quarantine.sort((a, b) => a.path.localeCompare(b.path))
    const hidden = hideDanglingRefs(content)
    return { content, quarantine, hidden, reviews }
  }

  /** 修好的檔可以寫入：從保護清單拿掉（之後的讀取會重新驗證）。 */
  private protectedPaths(release: readonly string[] = []): Set<string> {
    return new Set((this.lastSnapshot?.quarantine ?? []).map((q) => q.path).filter((p) => !release.includes(p)))
  }

  /**
   * 把整份內容寫回 Vault：只寫有變的檔案，刪掉已不存在的項目。
   * 待修正的檔絕不覆蓋、不刪除（`release` 列出這次修好、可以寫入的路徑）；隱藏的參照補回去。
   */
  async saveContent(input: ContentData, options: { release?: string[]; legacyEmpty?: boolean } = {}): Promise<void> {
    if (!this.lastSnapshot) this.lastSnapshot = await this.readSnapshot()
    const protect = this.protectedPaths(options.release)
    let content = restoreHiddenRefs(input, this.lastSnapshot.hidden, protect.size > 0)
    const blocked = [
      ...content.lexemes.map((l) => `lexemes/${l.lang}/${l.id}.json`),
      ...[...new Set(content.symbols.map((s) => s.lang))].map((lang) => `languages/${lang}/symbols.json`),
      ...content.stories.map((x) => `stories/${x.id}.json`),
      ...content.passages.map((x) => `passages/${x.id}.json`),
      ...content.questions.map((x) => `questions/${x.id}.json`),
    ].filter((p) => protect.has(p))
    if (blocked.length) {
      throw new VaultError('要寫入的檔案在「待修正」區，修好之前不能覆蓋', blocked.map((p) => ({ path: p, message: '這個檔在待修正區' })))
    }
    const [states, sessions] = await Promise.all([this.loadProgress(), this.loadPracticeSessions()])
    // 新增了同拼法的詞（註冊）就把未註冊詞的關係接過去；未註冊的詞不寫詞檔，連到它的關係改寫成 links（shared/placeholders.ts）
    content = adoptPlaceholders(content).content
    const packedResult = packPlaceholders(content, {
      ...this.placeholderGuards(content, this.lastSnapshot, states, sessions),
      legacyEmpty: options.legacyEmpty,
    })
    const links = packedResult.links
    content = packedResult.content
    this.invalidate()
    const lexemeFiles = new Map(
      content.lexemes.map((lexeme) => [
        lexeme.id,
        { lexeme, senses: [] as ContentData['senses'], relations: [] as ContentData['relations'], links: links.get(lexeme.id) ?? [] },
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
    const fileOf = (f: { lexeme: unknown; senses: unknown[]; relations: unknown[]; links: unknown[] }) =>
      toJson({
        lexeme: f.lexeme,
        // 詞義沒有標籤時不寫 tags，舊檔不會因為多了空欄位而整批重寫
        senses: f.senses.map((sense) => {
          const { tags, ...rest } = sense as { tags?: string[] }
          return tags?.length ? sense : rest
        }),
        ...(f.relations.length ? { relations: f.relations } : {}),
        ...(f.links.length ? { links: f.links } : {}),
      })
    const langs = new Set([...(await listDirs(this.lexemesDir)), ...content.lexemes.map((l) => l.lang)])
    for (const lang of langs) {
      if (!isKnownLanguage(lang)) continue
      const files = [...lexemeFiles.values()].filter((f) => f.lexeme.lang === lang)
      await this.syncDir(path.join(this.lexemesDir, lang), new Map(files.map((f) => [f.lexeme.id, fileOf(f)])), protect, `lexemes/${lang}/`)
    }
    const symbolLangs = new Set([...(await listDirs(this.languagesDir)), ...content.symbols.map((s) => s.lang)])
    for (const lang of symbolLangs) {
      if (!isKnownLanguage(lang)) continue
      const symbols = content.symbols
        .filter((s) => s.lang === lang)
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
      if (protect.has(`languages/${lang}/symbols.json`)) continue
      await this.syncFile(path.join(this.languagesDir, lang, 'symbols.json'), symbols.length ? { symbols } : undefined)
    }
    await this.syncDir(this.storiesDir, new Map(content.stories.map((st) => [st.id, toJson({ story: st })])), protect, 'stories/')
    await this.syncDir(this.passagesDir, new Map(content.passages.map((p) => [p.id, toJson({ passage: p })])), protect, 'passages/')
    await this.syncDir(this.questionsDir, new Map(content.questions.map((q) => [q.id, toJson({ question: q })])), protect, 'questions/')
    // 寫入期間若有請求讀到一半的狀態，這裡再失效一次，不依賴監看事件的時機
    this.invalidate()
  }

  /** 有內容就寫（沒變不寫），沒有就刪掉。 */
  private async syncFile(file: string, value: unknown): Promise<void> {
    const rel = path.relative(this.root, file).split(path.sep).join('/')
    if (value === undefined) await this.removeKnown(rel)
    else await this.writeKnown(rel, toJson(value))
  }

  /** 寫入一個資料夾的檔、刪掉內容裡沒有的；待修正的檔（`protect` 裡的相對路徑）不刪。 */
  private async syncDir(dir: string, files: Map<string, string>, protect: ReadonlySet<string>, relDir: string): Promise<void> {
    for (const [id, text] of files) {
      entityFile(dir, id)
      await this.writeKnown(`${relDir}${id}.json`, text)
    }
    for (const id of await listJsonIds(dir)) {
      if (!files.has(id) && !protect.has(`${relDir}${id}.json`)) await this.removeKnown(`${relDir}${id}.json`)
    }
  }

  /** 是否在待修正區。修正時：驗證 → 合併 → 參照檢查 → saveContent(…, { release: [path] })，見 /api/quarantine/fix。 */
  isQuarantined(relPath: string): boolean {
    return this.protectedPaths().has(relPath)
  }

  /** 放棄一個待修正的檔：刪除它（Vault 在 git 裡時可以還原）。 */
  async discardQuarantined(relPath: string): Promise<void> {
    const entry = (await this.loadQuarantine()).find((q) => q.path === relPath)
    if (!entry || entry.kind === 'folder') throw new VaultError(`待修正區沒有這個檔：${relPath}`)
    this.invalidate()
    await this.removeKnown(relPath)
    this.invalidate()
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
