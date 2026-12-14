/** 前端唯一的資料入口：所有讀寫都透過本機 API，不直接碰檔案。 */
import type { MergeReport, Resolution, ValidationIssue } from '../shared/exchange.ts'
import type { ContentData, ExchangeFile, PracticeMode, PracticeSession, ProgressFile, ReviewState } from '../shared/model.ts'
import type { Rating } from '../shared/srs.ts'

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
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
}

export const api = {
  loadVault: () => request<VaultSnapshot>('/api/vault'),

  importContent: (
    file: unknown,
    options: { dryRun?: boolean; resolutions?: Record<string, Resolution>; defaultResolution?: Resolution } = {},
  ) => postJson<{ ok: true; dryRun: boolean; report: MergeReport }>('/api/import', { file, ...options }),

  importProgress: (file: unknown) => postJson<{ ok: true; updated: number }>('/api/import/progress', file),

  exportContent: (filter: { tag?: string; lang?: string } = {}) => {
    const params = new URLSearchParams()
    if (filter.tag) params.set('tag', filter.tag)
    if (filter.lang) params.set('lang', filter.lang)
    return request<ExchangeFile>(`/api/export?${params}`)
  },

  exportProgress: () => request<ProgressFile>('/api/export/progress'),

  setMastered: (
    item: { itemType: ReviewState['itemType']; itemId: string; lang?: string },
    mastered: boolean,
    restart = false,
  ) => postJson<ReviewState>('/api/progress/mastered', { ...item, mastered, restart }),

  aiStatus: () => request<{ available: boolean; model?: string }>('/api/ai/status'),

  /** 用 LLM API 出題：只回傳解析好的題目，不寫入（寫入仍走 importContent） */
  aiQuestions: (body: {
    conceptIds: string[]
    types: string[]
    count: number
    learnLang: string
    systemLang: string
    notes?: string
    tags?: string[]
  }) => postJson<{ ok: true; file: ExchangeFile; reply: string }>('/api/ai/questions', body),

  review: (itemType: ReviewState['itemType'], itemId: string, rating: Rating, lang?: string) =>
    postJson<ReviewState>('/api/review', { itemType, itemId, rating, lang }),

  savePracticeSession: (session: {
    mode: PracticeMode
    lang: string
    systemLang?: string
    title: string
    passageId?: string
    conceptIds?: string[]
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
