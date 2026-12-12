/** 前端唯一的資料入口：所有讀寫都透過本機 API，不直接碰檔案。 */
import type { MergeReport, Resolution, ValidationIssue } from '../shared/exchange.ts'
import type { ContentData, ExchangeFile, ProgressFile, ReviewState } from '../shared/model.ts'
import type { Rating } from '../shared/srs.ts'

export class ApiError extends Error {
  readonly issues: ValidationIssue[]
  readonly report?: MergeReport
  constructor(message: string, issues: ValidationIssue[] = [], report?: MergeReport) {
    super(message)
    this.issues = issues
    this.report = report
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
  if (!res.ok) throw new ApiError(body.error ?? `HTTP ${res.status}`, body.issues ?? [], body.report)
  return body as T
}

function postJson<T>(url: string, data: unknown): Promise<T> {
  return request<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
}

export interface VaultSnapshot {
  vaultPath: string
  content: ContentData
  progress: ReviewState[]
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

  review: (itemType: ReviewState['itemType'], itemId: string, rating: Rating, lang?: string) =>
    postJson<ReviewState>('/api/review', { itemType, itemId, rating, lang }),
}
