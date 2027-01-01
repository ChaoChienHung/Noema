/**
 * 離線用的資料（docs/specs/offline-sync-spec.md；實作說明在 docs/tech/offline-sync.md）。
 * IndexedDB 存一份快照與還沒送到電腦的紀錄；只存資料與決定何時同步，連電腦的請求在 src/api.ts。
 */
import type { ValidationIssue } from '../shared/exchange.ts'
import { reviewKey } from '../shared/exchange.ts'
import { isDeepStrictEqual } from '../shared/equal.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, SYNC_VERSION, VAULT_VERSION, type ContentData, type ReviewLogEntry, type ReviewState } from '../shared/model.ts'
import { buildBatch, localOnly, mergeWords, remapOp, selfContained, withPendingReviews, type OfflineOp } from '../shared/offlineSync.ts'
import { startState, toDateString, type Grade } from '../shared/srs.ts'
import { IN_APP } from './appMode.ts'
import { syncApi, type OfflineClient, type VaultSnapshot } from './api.ts'

const FLAG = 'noema.offline'
const DB_NAME = 'noema-offline'
const CACHE_PREFIX = 'noema-'
/** 手機 App 還沒和電腦同步過：內容是自己匯入的 */
const LOCAL = 'local'
/** 連續複習時先累積，停下來才送 */
const IDLE_MS = 8_000
/** 超過這麼久還沒同步完才顯示進度；平常一兩秒就好，不用每次閃一下 */
const SLOW_MS = 1_500

/** syncedAt：App 還沒和電腦同步過時沒有 */
type Rest = Omit<VaultSnapshot, 'content'> & { log: ReviewLogEntry[]; syncedAt?: string }
type StoredContent = { hash: string; format: number; content: ContentData }
type StoredOp = { seq: number; op: OfflineOp }

export const SYNC_STAGES = ['send', 'download', 'save'] as const
export type SyncStage = (typeof SYNC_STAGES)[number]

export type OfflineProblem = 'unreachable' | 'rejected' | 'version' | 'blocked'
export interface OfflineStatus {
  enabled: boolean
  syncing: boolean
  /** 同步進行到哪一步；還在確認連不連得到電腦時沒有 */
  stage?: SyncStage
  /** 這次同步比較久，值得在頂部列顯示進度 */
  slow?: boolean
  pending: number
  syncedAt?: string
  problem?: OfflineProblem
  /** 電腦拒絕這一批的原因 */
  message?: string
  issues?: ValidationIssue[]
  /** 第一次同步時，只在手機、送不過去的內容有幾筆（problem 是 blocked 時） */
  blocked?: number
  /** 瀏覽器答應不自動清掉資料 */
  persisted?: boolean
}

/** 這個網址能不能離線：要 HTTPS（或 localhost），而且是建置好的版本 */
export const offlineSupported = () =>
  import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator && 'indexedDB' in window && 'locks' in navigator

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB'))
  })
const result = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'))
  })

class Offline implements OfflineClient {
  private status: OfflineStatus
  private listeners = new Set<() => void>()
  private opening?: Promise<IDBDatabase>
  private stored?: StoredContent
  private rest?: Rest
  private ops: StoredOp[] = []
  /** 快照加上離線新增單字的內容；兩者都沒變就沿用 */
  private merged?: { base: ContentData; words: number; content: ContentData }
  private running?: Promise<boolean>
  private idle?: number
  private slowTimer?: number
  /** 同步帶回新的快照時通知畫面 */
  onFresh?: () => void

  constructor() {
    let enabled = IN_APP
    try {
      enabled ||= offlineSupported() && localStorage.getItem(FLAG) === '1'
    } catch {
      // 沒有 localStorage：當成沒打開
    }
    this.status = { enabled, syncing: false, pending: 0 }
  }

  get enabled() {
    return this.status.enabled
  }
  getStatus = () => this.status
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private set(patch: Partial<OfflineStatus>) {
    this.status = { ...this.status, ...patch }
    for (const l of this.listeners) l()
  }

  private open(): Promise<IDBDatabase> {
    this.opening ??= (async () => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore('kv')
        req.result.createObjectStore('ops', { autoIncrement: true })
      }
      const db = await result(req)
      // 另一個分頁要移除離線資料時讓開
      db.onversionchange = () => db.close()
      await this.read(db)
      return db
    })()
    this.opening.catch(() => (this.opening = undefined))
    return this.opening
  }

  private async read(db: IDBDatabase) {
    const tx = db.transaction(['kv', 'ops'])
    const [kv, store] = [tx.objectStore('kv'), tx.objectStore('ops')]
    const [stored, rest, seqs, ops, persisted] = await Promise.all([
      result(kv.get('content') as IDBRequest<StoredContent | undefined>),
      result(kv.get('rest') as IDBRequest<Rest | undefined>),
      result(store.getAllKeys()),
      result(store.getAll() as IDBRequest<OfflineOp[]>),
      navigator.storage?.persisted?.().catch(() => false),
    ])
    // 內容格式換版後不用舊快照，等下次同步；待同步的紀錄照樣保留。只是多了一種內容（例：文法點）時補空的就好
    // App 自己匯入、還沒同步過的內容沒有別處可以下載，一律留著
    const usable = !!stored && (stored.format === VAULT_VERSION || stored.hash === LOCAL)
    if (!usable || stored.hash !== this.stored?.hash) this.stored = usable ? { ...stored, content: { ...emptyContent(), ...stored.content } } : undefined
    this.rest = rest
    if (IN_APP && !rest && !this.stored) {
      // 新安裝的 App：從空的卡庫開始，不需要電腦
      this.stored = { hash: LOCAL, format: VAULT_VERSION, content: emptyContent() }
      this.rest = { vaultPath: '', quarantine: [], reviews: [], progress: [], practiceSessions: [], answers: [], log: [] }
    }
    this.ops = ops.map((op, i) => ({ seq: Number(seqs[i]), op }))
    this.set({ pending: this.pendingCount(), syncedAt: rest?.syncedAt, persisted })
  }

  /** 畫面上的「幾筆」：評分與新增單字；按「開始複習」不另外算 */
  private pendingCount() {
    return this.ops.filter(({ op }) => op.kind === 'word' || op.log).length
  }

  private content(): ContentData | undefined {
    if (!this.stored) return undefined
    const base = this.stored.content
    const files = this.ops.flatMap(({ op }) => (op.kind === 'word' ? [op.file] : []))
    if (!files.length) return base
    if (this.merged?.base === base && this.merged.words === files.length) return this.merged.content
    const words = mergeWords(base, files)
    // 併不進去時畫面先不顯示這些單字；紀錄還在，同步時由電腦回報原因
    const content = words.ok ? words.content : base
    this.merged = { base, words: files.length, content }
    return content
  }

  /** 裝置上的快照加上待同步的紀錄；還沒下載過時是 undefined */
  async snapshot(): Promise<VaultSnapshot | undefined> {
    await this.open()
    const content = this.content()
    if (!content || !this.rest) return undefined
    const { log: _l, syncedAt: _s, ...rest } = this.rest
    const { progress, answers } = withPendingReviews(this.rest, this.ops.map((o) => o.op))
    return { ...rest, content, progress, answers }
  }

  async reviewLog(): Promise<ReviewLogEntry[]> {
    await this.open()
    return this.rest ? withPendingReviews(this.rest, this.ops.map((o) => o.op)).log : []
  }

  private async append(ops: OfflineOp[]) {
    const db = await this.open()
    const tx = db.transaction('ops', 'readwrite')
    const store = tx.objectStore('ops')
    const seqs = ops.map((op) => result(store.add(op)))
    await done(tx)
    for (const [i, seq] of seqs.entries()) this.ops.push({ seq: Number(await seq), op: ops[i] })
    this.set({ pending: this.pendingCount() })
    this.later()
  }

  /** 記下一次評分；next 與 linked 是畫面已經算好的進度 */
  async review(item: Pick<ReviewState, 'itemType' | 'itemId'>, grade: Grade, at: string, after: ReviewState[]): Promise<void> {
    const snapshot = await this.snapshot()
    const progress = new Map((snapshot?.progress ?? []).map((s) => [reviewKey(s), s]))
    const states = after.flatMap((s) => {
      const before = progress.get(reviewKey(s)) ?? null
      return isDeepStrictEqual(before, s) ? [] : [{ before, after: s }]
    })
    // 和 /api/review 相同：還沒到期就答對的字卡與字母不留紀錄，題目留
    if (!states.length && item.itemType !== 'question') return
    const key = reviewKey(item)
    const firstReview = !progress.get(key)?.lastReviewedAt && !(await this.reviewLog()).some((e) => reviewKey(e) === key)
    await this.append([{ kind: 'review', states, log: { date: toDateString(new Date(at)), ...item, grade, firstReview } }])
  }

  /** 開始複習還沒有進度的項目；回傳實際開始的 */
  async start(items: readonly Pick<ReviewState, 'itemType' | 'itemId'>[]): Promise<ReviewState[]> {
    const known = new Set((await this.snapshot())?.progress.map(reviewKey))
    const started = items.filter((i) => !known.has(reviewKey(i))).map(({ itemType, itemId }) => startState({ itemType, itemId }))
    if (started.length) await this.append([{ kind: 'review', states: started.map((after) => ({ before: null, after })) }])
    return started
  }

  /** 離線新增單字；startSenseId 是要直接開始複習的意思 */
  async addWord(file: ContentData, startSenseId?: string): Promise<void> {
    const snapshot = await this.snapshot()
    if (!snapshot) throw new Error('No offline data')
    const own = selfContained(new ContentGraph(snapshot.content), file)
    const words = mergeWords(snapshot.content, [own])
    if (!words.ok) throw new Error(words.issues.map((i) => `${i.path} ${i.message}`).join('; '))
    const ops: OfflineOp[] = [{ kind: 'word', file: own }]
    const itemId = startSenseId && (words.remap.senses[startSenseId] ?? startSenseId)
    if (itemId && !snapshot.progress.some((s) => s.itemType === 'sense' && s.itemId === itemId)) {
      ops.push({ kind: 'review', states: [{ before: null, after: startState({ itemType: 'sense', itemId }) }] })
    }
    await this.append(ops)
  }

  private later() {
    clearTimeout(this.idle)
    this.idle = window.setTimeout(() => void this.sync(), IDLE_MS)
  }

  /** 送出待同步的紀錄並換成最新的快照。連不到時回傳 false，不丟錯誤。 */
  sync = (): Promise<boolean> => {
    this.running ??= navigator.locks
      .request('noema-sync', () => this.run())
      .catch((err: unknown) => {
        this.set({ problem: 'rejected', message: err instanceof Error ? err.message : String(err), issues: undefined })
        return false
      })
      .finally(() => {
        this.running = undefined
        clearTimeout(this.slowTimer)
        this.set({ syncing: false, stage: undefined, slow: false })
      })
    return this.running
  }

  /** 全部送完才算數；改卡片等直接寫電腦的動作之前用 */
  async flush(): Promise<boolean> {
    for (let i = 0; i < 3; i++) if ((await this.sync()) && !this.ops.length) return true
    return false
  }

  private async run(): Promise<boolean> {
    clearTimeout(this.idle)
    this.set({ syncing: true })
    const db = await this.open()
    const hello = await syncApi.hello()
    if (!hello) {
      this.set({ problem: 'unreachable' })
      return false
    }
    // 連得到電腦時順便看有沒有新版程式
    if (!IN_APP) void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => undefined)
    if (hello.version !== SYNC_VERSION) {
      this.set({ problem: 'version' })
      return false
    }
    // 別的分頁可能也加了紀錄或剛同步完，以存下來的為準
    await this.read(db)
    if (this.stored?.hash === LOCAL && !(await this.join(db))) return false
    let batch = await result(db.transaction('kv').objectStore('kv').get('batch') as IDBRequest<{ id: string; last: number } | undefined>)
    if (!batch && this.ops.length) {
      batch = { id: crypto.randomUUID(), last: this.ops.at(-1)!.seq }
      const tx = db.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(batch, 'batch')
      await done(tx)
    }
    const sending = batch ? this.ops.filter((o) => o.seq <= batch.last).map((o) => o.op) : []
    this.set({ stage: 'send' })
    this.slowTimer = window.setTimeout(() => this.set({ slow: true }), SLOW_MS)
    const answer = await syncApi.push(this.stored?.hash, batch && buildBatch(batch.id, sending), () => this.set({ stage: 'download' }))
    if (!answer) {
      this.set({ problem: 'unreachable' })
      return false
    }
    const { status, reply, error, issues } = answer
    if (status !== 200) {
      this.set(status === 409 ? { problem: 'version' } : { problem: 'rejected', message: error ?? `HTTP ${status}`, issues })
      return false
    }
    const { content, contentHash, remap, ...data } = reply
    const rest: Rest = { ...data, syncedAt: new Date().toISOString() }
    this.set({ stage: 'save' })
    // 新快照與「這一批送完了」一起寫：中途關掉時兩個都不算，下次重送同一批
    const tx = db.transaction(['kv', 'ops'], 'readwrite')
    const [kv, store] = [tx.objectStore('kv'), tx.objectStore('ops')]
    if (content) kv.put({ hash: contentHash, format: VAULT_VERSION, content } satisfies StoredContent, 'content')
    kv.put(rest, 'rest')
    if (batch) {
      kv.delete('batch')
      store.delete(IDBKeyRange.upperBound(batch.last))
      if (remap && (Object.keys(remap.lexemes).length || Object.keys(remap.senses).length)) {
        const later = store.openCursor()
        later.onsuccess = () => {
          const cursor = later.result
          if (!cursor) return
          cursor.update(remapOp(cursor.value as OfflineOp, remap))
          cursor.continue()
        }
      }
    }
    await done(tx)
    this.merged = undefined
    await this.read(db)
    this.set({ problem: undefined, message: undefined, issues: undefined })
    this.onFresh?.()
    if (this.ops.length) this.later()
    return true
  }

  /** 還沒和電腦同步過（只有 App 會這樣） */
  get local() {
    return IN_APP && !this.rest?.syncedAt
  }

  /** 第一次和電腦同步：把只有手機才有的單字與進度排進待同步的紀錄，之後才換成電腦的快照 */
  private async join(db: IDBDatabase): Promise<boolean> {
    const answer = await syncApi.push(undefined, undefined)
    if (answer?.status !== 200 || !answer.reply.content) {
      this.set(answer ? { problem: answer.status === 409 ? 'version' : 'rejected', message: answer.error } : { problem: 'unreachable' })
      return false
    }
    // 匯入之後又複習過的，待同步的紀錄裡已經有比較新的進度
    const queued = new Set(this.ops.flatMap(({ op }) => (op.kind === 'review' ? op.states.map((s) => reviewKey(s.after)) : [])))
    const progress = (this.rest?.progress ?? []).filter((s) => !queued.has(reviewKey(s)))
    const { ops, blocked } = localOnly({ content: this.stored!.content, progress }, { ...answer.reply, content: answer.reply.content })
    if (blocked) {
      this.set({ problem: 'blocked', blocked })
      return false
    }
    const tx = db.transaction(['kv', 'ops'], 'readwrite')
    for (const op of ops) tx.objectStore('ops').add(op)
    tx.objectStore('kv').put({ ...this.stored!, hash: '' } satisfies StoredContent, 'content')
    await done(tx)
    await this.read(db)
    return true
  }

  /** App 還沒和電腦同步過時，直接換成匯入後的內容或進度 */
  async saveLocal(patch: { content?: ContentData; progress?: ReviewState[] }): Promise<void> {
    const db = await this.open()
    const stored: StoredContent = { hash: LOCAL, format: VAULT_VERSION, content: patch.content ?? this.stored!.content }
    const rest: Rest = { ...this.rest!, ...(patch.progress ? { progress: patch.progress } : {}) }
    const tx = db.transaction('kv', 'readwrite')
    tx.objectStore('kv').put(stored, 'content')
    tx.objectStore('kv').put(rest, 'rest')
    await done(tx)
    this.merged = undefined
    await this.read(db)
  }

  /** 打開離線：先存好程式與快照，兩個都成功才算打開 */
  async enable(): Promise<boolean> {
    try {
      await navigator.serviceWorker.register('/sw.js')
      const ready = await Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((r) => setTimeout(r, 60_000))])
      if (!ready || !(await this.sync())) throw new Error(this.status.message ?? 'offline setup failed')
      localStorage.setItem(FLAG, '1')
    } catch {
      if (!this.ops.length) await this.erase()
      return false
    }
    const persisted = await navigator.storage?.persist?.().catch(() => false)
    this.set({ enabled: true, persisted })
    return true
  }

  /** 移除裝置上的離線資料；還有沒同步的紀錄時，由畫面先擋下或請使用者下載 */
  async disable(): Promise<void> {
    clearTimeout(this.idle)
    localStorage.removeItem(FLAG)
    await this.erase()
    this.status = { enabled: false, syncing: false, pending: 0 }
    this.set({})
  }

  private async erase() {
    const db = await this.opening?.catch(() => undefined)
    db?.close()
    this.opening = undefined
    this.stored = this.rest = this.merged = undefined
    this.ops = []
    await result(indexedDB.deleteDatabase(DB_NAME))
    const registration = await navigator.serviceWorker.getRegistration()
    await registration?.unregister()
    for (const key of await caches.keys()) if (key.startsWith(CACHE_PREFIX)) await caches.delete(key)
  }

  /** 換成電腦上的新版程式再重新載入 */
  async update(): Promise<void> {
    const registration = await navigator.serviceWorker.getRegistration()
    const worker = await registration?.update().then((r) => r.installing ?? r.waiting).catch(() => undefined)
    if (worker) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 30_000)
        worker.addEventListener('statechange', () => {
          if (worker.state !== 'activated' && worker.state !== 'redundant') return
          clearTimeout(timer)
          resolve()
        })
      })
    }
    location.reload()
  }

  /** 待同步的紀錄（給使用者下載備份） */
  pendingFile() {
    return { format: 'noema-offline', version: SYNC_VERSION, exportedAt: new Date().toISOString(), batch: buildBatch(crypto.randomUUID(), this.ops.map((o) => o.op)) }
  }
}

export const offline = new Offline()
