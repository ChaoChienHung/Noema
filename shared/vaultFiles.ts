/**
 * 驗證 Vault 裡的一個檔案：伺服器載入時逐檔驗證，壞的放進「待修正」區；前端的修正編輯器用同一套即時驗證。
 * 設計見 docs/design/vault-quarantine-design.md。
 */
import type { z } from 'zod'
import { isKnownLanguage } from './languages.ts'
import {
  ID_PATTERN,
  emptyContent,
  lexemeFileSchema,
  passageFileSchema,
  questionFileSchema,
  reviewReportSchema,
  storyFileSchema,
  symbolsFileSchema,
  type ContentData,
  type PlaceholderLink,
  type ReviewReport,
  type VaultFileKind,
} from './model.ts'

export interface FileIssue {
  path: string
  message: string
}

/** 把 zod 錯誤轉成「檔案:欄位路徑 + 訊息」，方便使用者找到要改的地方。 */
export function formatIssues(error: z.ZodError, prefix: string): FileIssue[] {
  return error.issues.map((issue) => {
    const field = issue.path
      .map((seg) => (typeof seg === 'number' ? `[${seg}]` : `.${String(seg)}`))
      .join('')
      .replace(/^\./, '')
    return { path: field ? `${prefix}:${field}` : prefix, message: issue.message }
  })
}

export interface VaultFileRef {
  kind: VaultFileKind
  /** 實體 ID（檔名去掉 .json）；字母與音標的檔沒有 */
  id?: string
  /** 語言資料夾（詞、字母與音標） */
  lang?: string
}

/** 從相對路徑認出是哪種檔；不是 Vault 內容檔就回傳 undefined。 */
export function vaultFileRef(relPath: string): VaultFileRef | undefined {
  const parts = relPath.split('/')
  const id = (name: string) => (name.endsWith('.json') ? name.slice(0, -'.json'.length) : undefined)
  if (parts.length === 3 && parts[0] === 'lexemes' && id(parts[2])) return { kind: 'lexeme', lang: parts[1], id: id(parts[2]) }
  if (parts.length === 3 && parts[0] === 'languages' && parts[2] === 'symbols.json') return { kind: 'symbols', lang: parts[1] }
  if (parts.length === 2 && id(parts[1])) {
    const kind = ({ stories: 'story', passages: 'passage', questions: 'question', review: 'review' } as const)[parts[0] as 'stories']
    if (kind) return { kind, id: id(parts[1]) }
  }
  return undefined
}

const CONFLICT_MARKER = /^(<{7}|={7}|>{7})( |$)/m

/** JSON 解析錯誤附上行號（Node 的訊息只有字元位置）。 */
function jsonError(text: string, err: Error): string {
  const m = /position (\d+)/.exec(err.message)
  if (!m) return `JSON 語法錯誤：${err.message}`
  const before = text.slice(0, Number(m[1]))
  const line = before.split('\n').length
  return `第 ${line} 行：JSON 語法錯誤（${err.message}）`
}

/** 內容檔帶來的內容；review/ 的回報不是內容，放在 report。 */
export type VaultFileResult =
  | { ok: true; content: ContentData; report?: ReviewReport; links?: PlaceholderLink[] }
  | { ok: false; issues: FileIssue[] }

/**
 * 驗證一個檔案的原文：Git 衝突標記、JSON 語法、schema、檔名與 ID、語言資料夾一致。
 * 通過時回傳這個檔帶來的內容（只有這個檔的實體）。
 */
export function validateVaultFile(relPath: string, text: string): VaultFileResult {
  const ref = vaultFileRef(relPath)
  if (!ref) return { ok: false, issues: [{ path: relPath, message: '不是 Noema 認得的檔案位置' }] }
  if (ref.lang !== undefined && !isKnownLanguage(ref.lang)) {
    return { ok: false, issues: [{ path: relPath, message: `語言資料夾 ${ref.lang} 不在語言註冊表中` }] }
  }
  if (ref.id !== undefined && !ID_PATTERN.test(ref.id)) {
    return { ok: false, issues: [{ path: relPath, message: '檔名只能用英數字與 . _ -' }] }
  }
  if (CONFLICT_MARKER.test(text)) {
    return { ok: false, issues: [{ path: relPath, message: 'Git 衝突標記（<<<<<<< / ======= / >>>>>>>）：合併時有衝突還沒解決' }] }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    return { ok: false, issues: [{ path: relPath, message: jsonError(text, err as Error) }] }
  }

  const content = emptyContent()
  const issues: FileIssue[] = []
  const fail = (error: z.ZodError) => ({ ok: false as const, issues: formatIssues(error, relPath) })
  switch (ref.kind) {
    case 'lexeme': {
      const parsed = lexemeFileSchema.safeParse(raw)
      if (!parsed.success) return fail(parsed.error)
      const f = parsed.data
      if (f.lexeme.id !== ref.id) issues.push({ path: relPath, message: `檔名與 lexeme.id（${f.lexeme.id}）不一致` })
      if (f.lexeme.lang !== ref.lang) issues.push({ path: relPath, message: `lexeme.lang（${f.lexeme.lang}）與資料夾不一致` })
      if (f.senses.some((s) => s.lexemeId !== ref.id)) issues.push({ path: relPath, message: '詞義的 lexemeId 必須是這個詞' })
      const own = new Set(f.senses.map((s) => s.id))
      if (f.relations.some((r) => !own.has(r.from))) issues.push({ path: relPath, message: '關係的 from 必須是這個詞的詞義' })
      f.links.forEach((l, i) => {
        if (!own.has(l.sense)) issues.push({ path: `${relPath}:links[${i}].sense`, message: '連結的 sense 必須是這個詞的詞義' })
      })
      content.lexemes.push(f.lexeme)
      content.senses.push(...f.senses)
      content.relations.push(...f.relations)
      if (!issues.length && f.links.length) return { ok: true, content, links: f.links }
      break
    }
    case 'symbols': {
      const parsed = symbolsFileSchema.safeParse(raw)
      if (!parsed.success) return fail(parsed.error)
      parsed.data.symbols.forEach((s, i) => {
        if (s.lang !== ref.lang) issues.push({ path: `${relPath}:symbols[${i}].lang`, message: `lang（${s.lang}）與資料夾不一致` })
      })
      content.symbols.push(...parsed.data.symbols)
      break
    }
    case 'story': {
      const parsed = storyFileSchema.safeParse(raw)
      if (!parsed.success) return fail(parsed.error)
      if (parsed.data.story.id !== ref.id) issues.push({ path: relPath, message: '檔名與 story.id 不一致' })
      content.stories.push(parsed.data.story)
      break
    }
    case 'passage': {
      const parsed = passageFileSchema.safeParse(raw)
      if (!parsed.success) return fail(parsed.error)
      if (parsed.data.passage.id !== ref.id) issues.push({ path: relPath, message: '檔名與 passage.id 不一致' })
      content.passages.push(parsed.data.passage)
      break
    }
    case 'review': {
      const parsed = reviewReportSchema.safeParse(raw)
      if (!parsed.success) return fail(parsed.error)
      if (parsed.data.lexemeId !== ref.id) issues.push({ path: relPath, message: `檔名與 lexemeId（${parsed.data.lexemeId}）不一致` })
      if (!issues.length) return { ok: true, content, report: parsed.data }
      break
    }
    case 'question': {
      const parsed = questionFileSchema.safeParse(raw)
      if (!parsed.success) return fail(parsed.error)
      if (parsed.data.question.id !== ref.id) issues.push({ path: relPath, message: '檔名與 question.id 不一致' })
      content.questions.push(parsed.data.question)
      break
    }
  }
  return issues.length ? { ok: false, issues } : { ok: true, content }
}
