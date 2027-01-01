/** 前端唯一的資料入口：所有讀寫都透過本機 API，不直接碰檔案。 */
import type { WordFill, WordFillRequest } from '../shared/wordFillBridge.ts'
import type { SenseFill, SenseFillRequest } from '../shared/senseFillBridge.ts'
import type { SenseDeletion, SensesDeletion } from '../shared/deleteSense.ts'
import type { QuestionsDeletion } from '../shared/deleteQuestion.ts'
import type { LexemeMerge } from '../shared/mergeLexemes.ts'
import type { SenseMerge } from '../shared/mergeSenses.ts'
import type { SenseEnrichment } from '../shared/enrichBridge.ts'
import type { AiCard, CardBatchRequest } from '../shared/cardBridge.ts'
import type { PackSummary, PackView } from '../shared/packLibrary.ts'
import type { MergeReport, Resolution, ValidationIssue } from '../shared/exchange.ts'
import { SYNC_VERSION, type SyncBatch } from '../shared/model.ts'
import type { ContentData, ExchangeFile, Note, NoteCreate, NoteUpdate, PracticeMode, PracticeSession, ProgressFile, QuarantinedFile, ReviewLogEntry, ReviewReport, ReviewState, SenseRelation } from '../shared/model.ts'
import type { Grade, ReviewAnchor } from '../shared/srs.ts'
import type { PracticeChange } from '../shared/practiceFeedback.ts'
import type { ExplainRequest, SimilarRequest } from '../shared/questionCoach.ts'
import type { Scene, SceneRequest } from '../shared/scenes.ts'
import { defineMessages, messagesFor } from '../shared/i18n.ts'
import { localizeIssues, localizeText } from '../shared/issueText.ts'
import type { AnswerSummary } from '../shared/senseReview.ts'
import { parseExchangeFile, type MergeRemap } from '../shared/exchange.ts'

/** 只有 dryRun 有：和內建包原版不同的卡數（shared/packLibrary.ts 的 differsFromPack） */
export interface PackChanged {
  packChanged?: number
}

/** 伺服器有沒有設定模型，是雲端 API 還是本機 LLM */
export interface AiStatus {
  available: boolean
  model?: string
  track?: 'api' | 'local'
}

export class ApiError extends Error {
  readonly issues: ValidationIssue[]
  readonly report?: MergeReport
  /** AI 出題失敗時，模型的原始回答 */
  readonly reply?: string
  constructor(message: string, issues: ValidationIssue[] = [], report?: MergeReport, reply?: string) {
    super(message)
    this.issues = issues
    this.report = report
    this.reply = reply
  }
}

/** 系統語言：每個請求帶 X-Noema-Lang，伺服器的訊息與 AI Prompt 跟著它（shared/i18n.ts）。App 每次 render 時更新。 */
let apiLang = 'zh-Hant'
export function setApiLang(lang: string): void {
  apiLang = lang
}

/** 離線模組（src/offline.ts）；由 main.tsx 接上，api.ts 只靠這個介面，測試不必載入瀏覽器的部分 */
export interface OfflineClient {
  readonly enabled: boolean
  getStatus(): { pending: number; message?: string }
  sync(): Promise<boolean>
  flush(): Promise<boolean>
  snapshot(): Promise<VaultSnapshot | undefined>
  reviewLog(): Promise<ReviewLogEntry[]>
  review(item: Pick<ReviewState, 'itemType' | 'itemId'>, grade: Grade, at: string, after: ReviewState[]): Promise<void>
  addWord(file: ContentData, startSenseId?: string): Promise<void>
}
/** 手機 App 自己處理的部分（src/appClient.ts）；網頁版沒有，照舊走本機伺服器 */
export interface AppClient {
  /** 連電腦；還沒設定電腦的網址時是 undefined */
  syncFetch(path: string, init: { method?: string; headers?: Record<string, string>; body?: string; timeout: number }): Promise<SyncResponse> | undefined
  importContent(file: unknown, dryRun: boolean, replaces: boolean): Promise<{ ok: true; dryRun: boolean; report: MergeReport }>
  importProgress(file: unknown): Promise<{ ok: true; updated: number }>
  /** 開始複習還沒有進度的項目；有進度的（封存過的）要在電腦上做 */
  startReview(items: { itemType: ReviewState['itemType']; itemId: string }[]): Promise<ReviewState[]>
  exportContent(filter: { tag?: string; lang?: string }): Promise<ExchangeFile>
  exportProgress(): Promise<ProgressFile>
  helpDoc(lang: string): Promise<{ title: string; path: string; content: string }>
}
type SyncResponse = Pick<Response, 'ok' | 'status' | 'json'>
let app: AppClient | undefined
export function connectApp(client: AppClient): void {
  app = client
}

let offline: OfflineClient | undefined
export function connectOffline(client: OfflineClient): void {
  offline = client
}

export type SyncReply = Omit<VaultSnapshot, 'content'> & { log: ReviewLogEntry[]; contentHash: string; content?: ContentData; remap?: MergeRemap }
/** 只確認連不連得到；電腦睡著時 Tailscale 的連線會一直等，要自己放棄 */
const PING_MS = 6_000
const SYNC_MS = 120_000

function syncRequest(init: { method?: string; headers?: Record<string, string>; body?: string; timeout: number }): Promise<SyncResponse> {
  if (!app) {
    const { timeout, ...rest } = init
    return fetch('/api/sync', { ...rest, signal: AbortSignal.timeout(timeout) })
  }
  return app.syncFetch('/api/sync', init) ?? Promise.reject(new Error('No computer'))
}

/** 給離線模組用：不丟錯誤，連不到時回傳 undefined */
export const syncApi = {
  hello: (): Promise<{ version: number } | undefined> =>
    syncRequest({ timeout: PING_MS })
      .then((r) => (r.ok ? (r.json() as Promise<{ version: number }>) : undefined))
      .catch(() => undefined),
  /** onReply：電腦已經處理完、開始下載回應時呼叫 */
  push: async (contentHash: string | undefined, batch: SyncBatch | undefined, onReply?: () => void): Promise<{ status: number; reply: SyncReply; error?: string; issues?: ValidationIssue[] } | undefined> => {
    try {
      const res = await syncRequest({
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Noema-Lang': apiLang },
        body: JSON.stringify({ version: SYNC_VERSION, contentHash, batch }),
        timeout: SYNC_MS,
      })
      if (res.ok) onReply?.()
      // 電腦的 Noema 沒開時，回應會是 Tailscale 的錯誤頁，不是 JSON
      const body = (await res.json()) as SyncReply & { error?: string; issues?: ValidationIssue[] }
      return { status: res.status, reply: body, error: body.error && localizeText(body.error, apiLang), issues: body.issues && localizeIssues(body.issues, apiLang) }
    } catch {
      return undefined
    }
  },
}

const M = defineMessages({
  'zh-Hant': { offline: '連不到本機伺服器，請確認 npm run dev 正在執行', needsComputer: '這個功能要連到電腦才能用。複習和新增單字不受影響。', notInApp: '手機 App 還不能做這件事，請在電腦上做，再同步過來。', badFile: '檔案驗證失敗' },
  en: { offline: 'Cannot reach the local server. Make sure npm run dev is running.', needsComputer: 'This needs a connection to the computer. Reviewing and adding words still work.', notInApp: 'The phone app cannot do this yet. Do it on the computer, then sync.', badFile: 'File failed validation' },
  id: { offline: 'Tidak dapat terhubung ke server lokal. Pastikan npm run dev berjalan.', needsComputer: 'Fitur ini memerlukan koneksi ke komputer. Ulasan dan penambahan kata tetap bisa digunakan.', notInApp: 'Aplikasi ponsel belum bisa melakukan ini. Lakukan di komputer, lalu sinkronkan.', badFile: 'Validasi berkas gagal' },
  ko: { offline: '로컬 서버에 연결할 수 없습니다. npm run dev가 실행 중인지 확인하세요.', needsComputer: '이 기능은 컴퓨터에 연결해야 합니다. 복습과 단어 추가는 계속 사용할 수 있습니다.', notInApp: '휴대폰 앱에서는 아직 할 수 없습니다. 컴퓨터에서 한 뒤 동기화하세요.', badFile: '파일 검증 실패' },
})

export const apiLanguage = () => apiLang
export const apiMessage = (key: 'notInApp' | 'badFile') => messagesFor(M, apiLang)[key]

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  // App 裡沒有伺服器；不擋的話會拿到 App 自己的 index.html
  if (app) throw new ApiError(messagesFor(M, apiLang).notInApp)
  // 直接改電腦的動作要接在離線紀錄之後，否則會改到還沒送過去的卡
  if (offline?.enabled && init?.method && offline.getStatus().pending && !(await offline.flush())) {
    throw new ApiError(messagesFor(M, apiLang).needsComputer)
  }
  let res: Response
  try {
    res = await fetch(url, { ...init, headers: { ...init?.headers, 'X-Noema-Lang': apiLang } })
  } catch {
    const m = messagesFor(M, apiLang)
    throw new ApiError(offline?.enabled ? m.needsComputer : m.offline)
  }
  const body = await res.json().catch(() => ({})) as { error?: string; issues?: ValidationIssue[]; report?: MergeReport; reply?: string }
  // 伺服器的錯誤訊息只寫中文一份；英文介面在這裡翻（shared/issueText.ts）
  if (!res.ok) throw new ApiError(localizeText(body.error ?? `HTTP ${res.status}`, apiLang), localizeIssues(body.issues ?? [], apiLang), body.report, body.reply)
  return body as T
}

function postJson<T>(url: string, data: unknown): Promise<T> {
  return request<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
}

export interface VaultSnapshot {
  vaultPath: string
  content: ContentData
  /** 「待修正」區：讀不進來的檔（其他內容照常載入） */
  quarantine: QuarantinedFile[]
  /** agent 檢查卡片的回報（review/），一個詞一份 */
  reviews: ReviewReport[]
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  /** 每張單字卡、每一題的作答統計 */
  answers: AnswerSummary[]
}

/** 評分的結果；題目另外帶著一起更新的單字進度 */
export type ReviewResult = ReviewState & { linked?: ReviewState[] }

export const api = {
  /** 打開離線的裝置：先和電腦同步，連不到就用裝置上的。cached 不等同步（打開 App 時先顯示）。 */
  loadVault: async (cached = false): Promise<VaultSnapshot> => {
    if (!offline?.enabled) return request<VaultSnapshot>('/api/vault')
    const stored = cached ? await offline.snapshot() : undefined
    if (stored) return stored
    await offline.sync()
    const snapshot = await offline.snapshot()
    if (!snapshot) throw new ApiError(offline.getStatus().message ?? messagesFor(M, apiLang).offline)
    return snapshot
  },
  loadReviewLog: () => (offline?.enabled ? offline.reviewLog() : request<ReviewLogEntry[]>('/api/review-log')),


  /** 內建擴充包的清單與數量（對照目前的卡庫） */
  packs: () => (app ? Promise.resolve<PackSummary[]>([]) : request<PackSummary[]>('/api/packs')),
  /** 一個內建包的卡片；only 只取字庫的那一張，照原樣（「仍要加入」） */
  pack: (id: string, only?: string) =>
    request<PackView>(`/api/packs/${encodeURIComponent(id)}${only ? `?only=${encodeURIComponent(only)}` : ''}`),

  importContent: (
    file: unknown,
    options: { dryRun?: boolean; resolutions?: Record<string, Resolution>; defaultResolution?: Resolution } = {},
  ): Promise<{ ok: true; dryRun: boolean; report: MergeReport }> => {
    if (!app) return postJson('/api/import', { file, ...options })
    const replaces = options.defaultResolution === 'incoming' || Object.values(options.resolutions ?? {}).includes('incoming')
    return app.importContent(file, options.dryRun ?? false, replaces)
  },

  importProgress: (file: unknown) =>
    app ? app.importProgress(file) : postJson<{ ok: true; updated: number }>('/api/import/progress', file),

  /** 刪除一個意思（連同關係與進度；最後一個意思時詞也刪）；dryRun 只回傳影響 */
  deleteSense: (senseId: string, dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean; impact: SenseDeletion & PackChanged }>('/api/senses/delete', { senseId, dryRun }),
  /** 一次刪好幾個意思（卡庫批次刪除）；dryRun 只回傳影響 */
  deleteSenses: (senseIds: string[], dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean; impact: SensesDeletion & PackChanged }>('/api/senses/delete-many', { senseIds, dryRun }),

  /** 刪除題目（連同複習進度）；dryRun 只回傳影響 */
  deleteQuestions: (questionIds: string[], dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean; impact: QuestionsDeletion }>('/api/questions/delete', { questionIds, dryRun }),

  /** 合併兩個詞：來源詞的意思搬到目標詞底下，來源詞刪除；dryRun 只回傳影響。 */
  /** 把連到同拼法未註冊詞的關係接到這個意思（新增的詞有好幾個意思時由使用者選） */
  adoptPlaceholder: (placeholderSenseId: string, senseId: string, relation: SenseRelation) =>
    postJson<{ ok: true }>('/api/placeholders/adopt', { placeholderSenseId, senseId, relation }),
  mergeSenses: (sourceId: string, targetId: string, dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean; impact: SenseMerge }>('/api/senses/merge', { sourceId, targetId, dryRun }),
  mergeLexemes: (sourceId: string, targetId: string, dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean; impact: LexemeMerge }>('/api/lexemes/merge', { sourceId, targetId, dryRun }),

  /** 修正「待修正」區的一個檔：驗證、合併、參照檢查後寫入；dryRun 只驗證。 */
  fixQuarantined: (path: string, text: string, dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean }>('/api/quarantine/fix', { path, text, dryRun }),

  /** 處理檢查回報的一筆建議：apply 時套用到內容，否則忽略；兩者都把它從回報拿掉。 */
  resolveReview: (lexemeId: string, index: number, apply: boolean) =>
    postJson<{ ok: true }>('/api/reviews/resolve', { lexemeId, index, apply }),

  /** 放棄「待修正」區的一個檔（刪除）。 */
  discardQuarantined: (path: string) => postJson<{ ok: true }>('/api/quarantine/discard', { path }),

  /** 刪除一條詞義之間的關係（對稱，兩邊一起消失）。新增關係走 importContent。 */
  deleteRelation: (relation: SenseRelation) => postJson<{ ok: true }>('/api/relations/delete', relation),

  exportContent: (filter: { tag?: string; lang?: string } = {}) => {
    if (app) return app.exportContent(filter)
    const params = new URLSearchParams()
    if (filter.tag) params.set('tag', filter.tag)
    if (filter.lang) params.set('lang', filter.lang)
    return request<ExchangeFile>(`/api/export?${params}`)
  },

  exportProgress: () => (app ? app.exportProgress() : request<ProgressFile>('/api/export/progress')),

  /** 封存（排程保留）或取消封存（接著原本的進度；沒有進度的從今天開始）。 */
  setArchived: async (item: { itemType: ReviewState['itemType']; itemId: string }, archived: boolean): Promise<ReviewState> => {
    if (!app || archived) return postJson<ReviewState>('/api/progress/archived', { ...item, archived })
    const [started] = await app.startReview([item])
    if (!started) throw new ApiError(messagesFor(M, apiLang).notInApp)
    return started
  },

  /** 手動設定熟練度（0–6）：設定該階預設穩定度與下次到期日，並進入複習中。 */
  setMastery: (item: { itemType: ReviewState['itemType']; itemId: string }, level: number) =>
    postJson<ReviewState>('/api/progress/mastery', { ...item, level }),
  /** 說的熟練度（0–6，只有單字卡） */
  setSpeaking: (senseId: string, level: number) => postJson<ReviewState>('/api/progress/speaking', { senseId, level }),

  /** 把封存的卡加入複習（一次很多張；沒有進度的從今天開始，手動封存的接著原本的進度） */
  startReview: async (items: { itemType: ReviewState['itemType']; itemId: string }[]): Promise<{ started: number }> => {
    if (!app) return postJson<{ started: number }>('/api/progress/start', { items })
    const started = (await app.startReview(items)).length
    if (!started && items.length) throw new ApiError(messagesFor(M, apiLang).notInApp)
    return { started }
  },

  /** 卡庫多選：一次封存（只動複習中的卡，排程保留） */
  archiveMany: (items: { itemType: ReviewState['itemType']; itemId: string }[]) =>
    postJson<{ changed: number }>('/api/progress/archive', { items }),

  applyPractice: (changes: PracticeChange[]) => postJson<{ updated: number }>('/api/practice/apply', { changes }),
  aiStatus: () => (app ? Promise.resolve<AiStatus>({ available: false }) : request<AiStatus>('/api/ai/status')),

  /** 讀取使用手冊（docs/guide/user-guide.md） */
  helpDoc: () => (app ? app.helpDoc(apiLang) : request<{ title: string; path: string; content: string }>('/api/help/doc')),

  /** 用 LLM API 依使用手冊回答問題 */
  helpAsk: (question: string) => postJson<{ answer: string; model: string }>('/api/help/ask', { question }),

  /** 用 LLM API 補充用法與例句：只回傳解析好的補充，不寫入（寫入仍走 importContent） */
  aiEnrich: (body: { senseIds: string[]; learnLang: string; systemLang: string; notes?: string; overwrite?: boolean }) =>
    postJson<{ ok: true; items: SenseEnrichment[]; reply: string }>('/api/ai/enrich', body),

  /** 用 LLM API（雲端或本機）替一張卡填內容：只回傳解析好的欄位，填進編輯表單，不寫入 */
  aiFillWord: (body: WordFillRequest) => postJson<{ ok: true; fill: WordFill; reply: string }>('/api/ai/fill-word', body),
  aiFill: (body: SenseFillRequest) => postJson<{ ok: true; fill: SenseFill; reply: string }>('/api/ai/fill', body),

  /** 用 LLM API 批次產生單字卡：只回傳解析好的卡，不寫入（預覽後走 importContent） */
  aiCards: (body: CardBatchRequest) => postJson<{ ok: true; cards: AiCard[]; reply: string }>('/api/ai/cards', body),

  /** 用 LLM API 出題：只回傳解析好的題目，不寫入（寫入仍走 importContent） */
  aiQuestions: (body: {
    senseIds: string[]
    types: string[]
    count: number
    learnLang: string
    systemLang: string
    notes?: string
    material?: string
    multipleAnswers?: boolean
    tags?: string[]
  }) => postJson<{ ok: true; file: ExchangeFile; reply: string }>('/api/ai/questions', body),

  /** 作答後的 AI 解析（Mode B／C）：回傳 Markdown，不寫入 */
  aiExplain: (body: ExplainRequest) => postJson<{ ok: true; explanation: string; reply: string }>('/api/ai/explain', body),

  /** 和人練的情境（Mode B／C）：只回傳情境，不寫入 */
  aiScenes: (body: SceneRequest) => postJson<{ ok: true; scenes: Scene[]; reply: string }>('/api/ai/scenes', body),

  /** 延伸練習（Mode B／C）：只回傳題目，作答後勾選要存的再走 importContent */
  aiSimilar: (body: SimilarRequest) => postJson<{ ok: true; file: ExchangeFile; reply: string }>('/api/ai/similar', body),

  /** 手動新增單字，並視需要直接開始複習；打開離線的裝置先存在裝置上 */
  addWord: async (file: unknown, resolutions: Record<string, Resolution>, startSenseId?: string): Promise<void> => {
    if (offline?.enabled) {
      const parsed = parseExchangeFile(file)
      if (!parsed.ok) throw new ApiError(parsed.issues[0].message, localizeIssues(parsed.issues, apiLang))
      return offline.addWord(parsed.value, startSenseId)
    }
    await api.importContent(file, { resolutions })
    if (startSenseId) await api.setArchived({ itemType: 'sense', itemId: startSenseId }, false)
  },

  /** expected 是畫面已經算好的結果；打開離線的裝置直接存它 */
  review: async (itemType: ReviewState['itemType'], itemId: string, grade: Grade, anchor: ReviewAnchor,
    guard?: { at: string; previous: string | null }, expected?: ReviewResult): Promise<ReviewResult> => {
    if (offline?.enabled && guard && expected) {
      const { linked = [], ...next } = expected
      await offline.review({ itemType, itemId }, grade, guard.at, [next, ...linked])
      return expected
    }
    return request<ReviewResult>('/api/review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemType, itemId, grade, anchor, guard }),
      signal: guard ? AbortSignal.timeout(15000) : undefined,
    })
  },

  savePracticeSession: (session: {
    mode: PracticeMode
    lang: string
    systemLang?: string
    title: string
    passageId?: string
    senseIds?: string[]
    prompt?: string
    input?: string
    feedback?: string
    score?: { correct: number; total: number }
    reviewSource?: 'bridge' | 'api' | 'static' | 'manual'
  }) => postJson<PracticeSession>('/api/practice-sessions', session),

  deletePracticeSession: (id: string) =>
    request<{ ok: true }>(`/api/practice-sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  aiPracticeReview: (body: {
    mode: PracticeMode
    learnLang: string
    systemLang: string
    title: string
    prompt?: string
    input: string
  }) => postJson<{ ok: true; feedback: string }>('/api/ai/practice-review', body),

  listNotes: () => request<Note[]>('/api/notes'),
  createNote: (payload: NoteCreate) => postJson<Note>('/api/notes', payload),
  updateNote: (id: string, patch: NoteUpdate) =>
    request<Note>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteNote: (id: string) =>
    request<{ ok: true }>(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  queryLibrary: (params: { q?: string; langs?: string[]; page?: number; pageSize?: number; sort?: 'recent' | 'alpha' }) => {
    const qs = new URLSearchParams()
    if (params.q) qs.set('q', params.q)
    if (params.langs?.length) qs.set('langs', params.langs.join(','))
    if (params.page) qs.set('page', String(params.page))
    if (params.pageSize) qs.set('pageSize', String(params.pageSize))
    if (params.sort) qs.set('sort', params.sort)
    return request<{ items: { lexeme: ContentData['lexemes'][number]; senses: ContentData['senses'] }[]; total: number; page: number; pageSize: number }>(`/api/library?${qs.toString()}`)
  },

  queryQuestions: (params: { q?: string; langs?: string[]; types?: string[]; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams()
    if (params.q) qs.set('q', params.q)
    if (params.langs?.length) qs.set('langs', params.langs.join(','))
    if (params.types?.length) qs.set('types', params.types.join(','))
    if (params.page) qs.set('page', String(params.page))
    if (params.pageSize) qs.set('pageSize', String(params.pageSize))
    return request<{ items: ContentData['questions']; total: number; page: number; pageSize: number }>(`/api/questions?${qs.toString()}`)
  },
}
