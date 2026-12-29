/**
 * 舊版 JSON Vault 唯讀載入器與備份搬移工具（供遷移至 SQLite 時使用）。
 * 支援舊版 Vault format version 2、3、4；version 1 或更新版本一律拒絕。
 */
import { mkdir, readFile, readdir, rename } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import {
  VAULT_VERSION,
  emptyContent,
  practiceSessionSchema,
  reviewLogEntrySchema,
  reviewStateSchema,
  type ContentData,
  type PracticeSession,
  type ReviewLogEntry,
  type ReviewReport,
  type ReviewState,
} from '../shared/model.ts'
import { formatIssues, validateVaultFile } from '../shared/vaultFiles.ts'
import { isKnownLanguage } from '../shared/languages.ts'
import { packPlaceholders, unpackPlaceholders, type OwnedLinks } from '../shared/placeholders.ts'
import { remapPracticeSessions, remapReviewStates, splitMultiWordLexemes } from '../shared/splitForms.ts'
import { VaultError } from './vault.ts'
import { senseIdsOf } from '../shared/questionLinks.ts'

const legacyHeaderSchema = z.object({
  format: z.literal('noema-vault'),
  version: z.union([z.literal(2), z.literal(3), z.literal(VAULT_VERSION)]),
})

const LEGACY_ENTRIES = [
  'vault.json',
  'lexemes',
  'languages',
  'stories',
  'passages',
  'questions',
  'progress',
  'review',
] as const

export interface LegacyVaultData {
  version: number
  content: ContentData
  reviewStates: ReviewState[]
  reviewLog: ReviewLogEntry[]
  practiceSessions: PracticeSession[]
  reviews: ReviewReport[]
  splitForms?: { lexemes: number }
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

/** 讀取整個舊版 JSON Vault（不改動磁碟上的任何舊檔）。 */
export async function readLegacyJsonVault(root: string): Promise<LegacyVaultData> {
  const headerFile = path.join(root, 'vault.json')
  const header = await readJson(headerFile)
  const parsed = legacyHeaderSchema.safeParse(header)
  if (!parsed.success) {
    throw new VaultError(`${headerFile} 不是支援的 Noema Vault 版本`, formatIssues(parsed.error, 'vault.json'))
  }
  const version = parsed.data.version

  const content = emptyContent()
  const owned: OwnedLinks[] = []
  const reviews: ReviewReport[] = []

  const readFileInto = async (rel: string, collectReview = false) => {
    const text = await readFile(path.join(root, rel), 'utf8').catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return undefined
      throw err
    })
    if (text === undefined) return
    const result = validateVaultFile(rel, text)
    if (!result.ok) {
      throw new VaultError(`舊版 Vault 檔案有誤，無法遷移：${rel}`, result.issues)
    }
    if (collectReview && result.report) reviews.push(result.report)
    if (result.links?.length) owned.push({ owner: result.content.lexemes[0], links: result.links })
    for (const kind of Object.keys(content) as (keyof ContentData)[]) {
      ;(content[kind] as unknown[]).push(...result.content[kind])
    }
  }

  for (const lang of await listDirs(path.join(root, 'lexemes'))) {
    if (!isKnownLanguage(lang)) continue
    for (const id of await listJsonIds(path.join(root, 'lexemes', lang))) {
      await readFileInto(`lexemes/${lang}/${id}.json`)
    }
  }
  unpackPlaceholders(content, owned)

  for (const lang of await listDirs(path.join(root, 'languages'))) {
    if (!isKnownLanguage(lang)) continue
    await readFileInto(`languages/${lang}/symbols.json`)
  }
  for (const dirName of ['stories', 'passages', 'questions'] as const) {
    for (const id of await listJsonIds(path.join(root, dirName))) {
      await readFileInto(`${dirName}/${id}.json`)
    }
  }
  for (const id of await listJsonIds(path.join(root, 'review'))) {
    await readFileInto(`review/${id}.json`, true)
  }

  // 讀取進度與紀錄
  const rawProgress = (await readJson(path.join(root, 'progress', 'review-states.json'))) ?? []
  const parsedProgress = z.array(reviewStateSchema).safeParse(rawProgress)
  if (!parsedProgress.success) {
    throw new VaultError('進度檔格式錯誤', formatIssues(parsedProgress.error, 'progress/review-states.json'))
  }
  let reviewStates = parsedProgress.data

  const rawSessions = (await readJson(path.join(root, 'progress', 'practice-sessions.json'))) ?? []
  const parsedSessions = z.array(practiceSessionSchema).safeParse(rawSessions)
  if (!parsedSessions.success) {
    throw new VaultError('練習紀錄檔格式錯誤', formatIssues(parsedSessions.error, 'progress/practice-sessions.json'))
  }
  let practiceSessions = parsedSessions.data

  let reviewLog: ReviewLogEntry[] = []
  const logText = await readFile(path.join(root, 'progress', 'review-log.jsonl'), 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return undefined
    throw err
  })
  if (logText !== undefined) {
    reviewLog = logText
      .split('\n')
      .filter((line) => line.trim())
      .map((line, i) => {
        try {
          return reviewLogEntrySchema.parse(JSON.parse(line))
        } catch {
          throw new VaultError(`複習紀錄第 ${i + 1} 行格式錯誤`)
        }
      })
  }

  // 若舊 Vault 裡還有多個詞寫在一起的詞，一併拆開並重指進度
  let finalContent = content
  let splitForms: { lexemes: number } | undefined
  const splitResult = splitMultiWordLexemes(finalContent)
  if (splitResult.split > 0) {
    finalContent = splitResult.content
    reviewStates = remapReviewStates(reviewStates, splitResult.senseMap)
    practiceSessions = remapPracticeSessions(practiceSessions, splitResult.senseMap)
    splitForms = { lexemes: splitResult.split }
  }

  // 若是 Vault v2，把舊的空殼詞轉成標準的佔位詞 ID（p-）
  if (version < 3) {
    const referencedSenses = new Set<string>()
    for (const st of reviewStates) if (st.itemType === 'sense') referencedSenses.add(st.itemId)
    for (const q of finalContent.questions) for (const id of senseIdsOf(q)) referencedSenses.add(id)
    for (const p of finalContent.passages) for (const id of p.senseIds) referencedSenses.add(id)
    for (const x of practiceSessions) for (const id of x.senseIds) referencedSenses.add(id)
    for (const r of reviews) for (const f of r.findings) if (f.senseId) referencedSenses.add(f.senseId)
    const keepLexemes = new Set(reviews.map((r) => r.lexemeId))
    const packed = packPlaceholders(finalContent, { referencedSenses, keepLexemes, legacyEmpty: true })
    const packedOwned: OwnedLinks[] = []
    for (const [ownerId, links] of packed.links) {
      const owner = packed.content.lexemes.find((l) => l.id === ownerId)
      if (owner && links.length) packedOwned.push({ owner, links })
    }
    unpackPlaceholders(packed.content, packedOwned)
    finalContent = packed.content
  }

  // 清除指向已不存在詞義的孤兒關係（舊檔壞參照保護）
  const senseIds = new Set(finalContent.senses.map((s) => s.id))
  finalContent.relations = finalContent.relations.filter((r) => senseIds.has(r.from) && senseIds.has(r.to))

  return { version, content: finalContent, reviewStates, reviewLog, practiceSessions, reviews, splitForms }
}

/** 把舊版 JSON 檔案與資料夾移至 legacy-json-backup/ 留作備份。 */
export async function moveLegacyJsonToBackup(root: string): Promise<string> {
  const backupName = 'legacy-json-backup'
  const backupDir = path.join(root, backupName)
  await mkdir(backupDir, { recursive: true })
  for (const name of LEGACY_ENTRIES) {
    const src = path.join(root, name)
    const dst = path.join(backupDir, name)
    await rename(src, dst).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') throw err
    })
  }
  return backupName
}
