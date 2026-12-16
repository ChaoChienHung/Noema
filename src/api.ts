/** 前端唯一的資料入口：所有讀寫都透過本機 API，不直接碰檔案。 */
import type { LexemeDeletion } from '../shared/deleteLexeme.ts'
import type { LexemeMerge } from '../shared/mergeLexemes.ts'
import type { SenseEnrichment } from '../shared/enrichBridge.ts'
import type { AiCard, CardBatchRequest } from '../shared/cardBridge.ts'
import type { MergeReport, Resolution, ValidationIssue } from '../shared/exchange.ts'
import type { ContentData, ExchangeFile, PracticeMode, PracticeSession, ProgressFile, QuarantinedFile, ReviewLogEntry, ReviewReport, ReviewState, SenseRelation } from '../shared/model.ts'
import type { Rating, ReviewAnchor } from '../shared/srs.ts'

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

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new ApiError('連不到本機伺服器，請確認 npm run dev 正在執行')
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(body.error ?? `HTTP ${res.status}`, body.issues ?? [], body.report, body.reply)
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
}

export const api = {
  loadVault: () => request<VaultSnapshot>('/api/vault'),
  loadReviewLog: () => request<ReviewLogEntry[]>('/api/review-log'),

  importContent: (
    file: unknown,
    options: { dryRun?: boolean; resolutions?: Record<string, Resolution>; defaultResolution?: Resolution } = {},
  ) => postJson<{ ok: true; dryRun: boolean; report: MergeReport }>('/api/import', { file, ...options }),

  importProgress: (file: unknown) =>
    postJson<{ ok: true; updated: number }>('/api/import/progress', file),

  /** 刪除一個詞（連同詞義、關係與進度）；dryRun 只回傳影響 */
  deleteLexeme: (lexemeId: string, dryRun = false) =>
    postJson<{ ok: true; dryRun: boolean; impact: LexemeDeletion }>('/api/lexemes/delete', { lexemeId, dryRun }),

  /** 合併兩個詞：來源詞的意思搬到目標詞底下，來源詞刪除；dryRun 只回傳影響。 */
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
    const params = new URLSearchParams()
    if (filter.tag) params.set('tag', filter.tag)
    if (filter.lang) params.set('lang', filter.lang)
    return request<ExchangeFile>(`/api/export?${params}`)
  },

  exportProgress: () => request<ProgressFile>('/api/export/progress'),

  setMastered: (
    item: { itemType: ReviewState['itemType']; itemId: string },
    mastered: boolean,
    restart = false,
  ) => postJson<ReviewState>('/api/progress/mastered', { ...item, mastered, restart }),

  /** 解鎖（開始或接著複習）或鎖回去（排程保留）。 */
  setLocked: (item: { itemType: ReviewState['itemType']; itemId: string }, locked: boolean) =>
    postJson<ReviewState | null>('/api/progress/locked', { ...item, locked }),

  /** 把就緒的卡加入複習（一次很多張；已有進度或已熟練的不動） */
  startReview: (items: { itemType: ReviewState['itemType']; itemId: string }[]) =>
    postJson<{ started: number }>('/api/progress/start', { items }),

  aiStatus: () => request<{ available: boolean; model?: string }>('/api/ai/status'),

  /** 用 LLM API 補充用法與例句：只回傳解析好的補充，不寫入（寫入仍走 importContent） */
  aiEnrich: (body: { senseIds: string[]; learnLang: string; systemLang: string; notes?: string }) =>
    postJson<{ ok: true; items: SenseEnrichment[]; reply: string }>('/api/ai/enrich', body),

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
    tags?: string[]
  }) => postJson<{ ok: true; file: ExchangeFile; reply: string }>('/api/ai/questions', body),

  review: (itemType: ReviewState['itemType'], itemId: string, rating: Rating, anchor: ReviewAnchor) =>
    postJson<ReviewState>('/api/review', { itemType, itemId, rating, anchor }),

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
}
