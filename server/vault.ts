/**
 * Vault：把內容與進度存成 Git 友善的 JSON 檔。
 *
 *   <vault>/
 *     vault.json                    檔頭與格式版本
 *     concepts/<conceptId>.json     概念 + 從它出發的概念關係
 *     lexemes/<lang>/<lexemeId>.json 詞 + 它的詞義（連到哪些概念）
 *     languages/<lang>/symbols.json 字母與音標（不進圖譜）
 *     stories/<storyId>.json        學習路線的故事（章、集、劇本與各語言的課）
 *     passages/<passageId>.json     閱讀文章
 *     questions/<questionId>.json   題目
 *     progress/review-states.json   個人 SRS 進度（和內容分開）
 *
 * 規格見 docs/specs/vault-spec.md。
 */
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { formatIssues } from './issues.ts'
import {
  EXCHANGE_VERSION,
  ID_PATTERN,
  conceptSchema,
  conceptRelationSchema,
  emptyContent,
  lexemeSchema,
  passageSchema,
  practiceSessionSchema,
  questionSchema,
  reviewStateSchema,
  senseSchema,
  symbolSchema,
  storySchema,
  type ContentData,
  type PracticeSession,
  type ReviewState,
} from '../shared/model.ts'
import { reviewKey } from '../shared/exchange.ts'
import { isKnownLanguage } from '../shared/languages.ts'

const conceptFileSchema = z.object({
  concept: conceptSchema,
  relations: z.array(conceptRelationSchema).default([]),
})
const lexemeFileSchema = z.object({
  lexeme: lexemeSchema,
  senses: z.array(senseSchema).default([]),
})
const symbolsFileSchema = z.object({ symbols: z.array(symbolSchema) })
const storyFileSchema = z.object({ story: storySchema })
const passageFileSchema = z.object({ passage: passageSchema })
const questionFileSchema = z.object({ question: questionSchema })
const vaultHeaderSchema = z.object({ format: z.literal('noema-vault'), version: z.literal(EXCHANGE_VERSION) })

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

export class Vault {
  readonly root: string
  private queue: Promise<unknown> = Promise.resolve()

  constructor(root: string) {
    this.root = path.resolve(root)
  }

  private get conceptsDir() {
    return path.join(this.root, 'concepts')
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

  /** Vault 不存在就建立；已存在就檢查格式版本。 */
  async init(): Promise<void> {
    const headerFile = path.join(this.root, 'vault.json')
    const header = await readJson(headerFile)
    if (header === undefined) {
      await mkdir(this.root, { recursive: true })
      await writeIfChanged(headerFile, toJson({ format: 'noema-vault', version: EXCHANGE_VERSION }))
      return
    }
    const parsed = vaultHeaderSchema.safeParse(header)
    if (!parsed.success) {
      throw new VaultError(`${headerFile} 不是支援的 Noema Vault 版本`, formatIssues(parsed.error, 'vault.json'))
    }
  }

  async loadContent(): Promise<ContentData> {
    const content = emptyContent()
    const issues: { path: string; message: string }[] = []

    for (const id of await listJsonIds(this.conceptsDir)) {
      const rel = `concepts/${id}.json`
      const parsed = conceptFileSchema.safeParse(await readJson(path.join(this.conceptsDir, `${id}.json`)))
      if (!parsed.success) {
        issues.push(...formatIssues(parsed.error, rel))
        continue
      }
      const f = parsed.data
      if (f.concept.id !== id) issues.push({ path: rel, message: `檔名與 concept.id（${f.concept.id}）不一致` })
      if (f.relations.some((r) => r.from !== id)) issues.push({ path: rel, message: '關係的 from 必須是這個概念' })
      content.concepts.push(f.concept)
      content.relations.push(...f.relations)
    }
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
        content.lexemes.push(f.lexeme)
        content.senses.push(...f.senses)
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
    const conceptFiles = new Map(
      content.concepts.map((concept) => [
        concept.id,
        { concept, relations: [] as ContentData['relations'] },
      ]),
    )
    const conceptFile = (conceptId: string) => {
      const f = conceptFiles.get(conceptId)
      if (!f) throw new VaultError(`找不到概念 ${conceptId}，無法寫入`)
      return f
    }
    content.relations.forEach((r) => conceptFile(r.from).relations.push(r))

    const lexemeFiles = new Map(content.lexemes.map((lexeme) => [lexeme.id, { lexeme, senses: [] as ContentData['senses'] }]))
    for (const s of content.senses) {
      const f = lexemeFiles.get(s.lexemeId)
      if (!f) throw new VaultError(`找不到詞 ${s.lexemeId}，無法寫入`)
      f.senses.push(s)
    }

    await this.syncDir(this.conceptsDir, new Map([...conceptFiles].map(([id, f]) => [id, toJson(f)])))
    const langs = new Set([...(await listDirs(this.lexemesDir)), ...content.lexemes.map((l) => l.lang)])
    for (const lang of langs) {
      if (!isKnownLanguage(lang)) continue
      const files = [...lexemeFiles.values()].filter((f) => f.lexeme.lang === lang)
      await this.syncDir(path.join(this.lexemesDir, lang), new Map(files.map((f) => [f.lexeme.id, toJson(f)])))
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

  async loadProgress(): Promise<ReviewState[]> {
    const parsed = z.array(reviewStateSchema).safeParse((await readJson(this.progressFile)) ?? [])
    if (!parsed.success) {
      throw new VaultError('進度檔格式錯誤', formatIssues(parsed.error, 'progress/review-states.json'))
    }
    return parsed.data
  }

  /** 依識別鍵排序後寫入，讓 Git diff 穩定。 */
  async saveProgress(states: ReviewState[]): Promise<void> {
    const sorted = [...states].sort((a, b) => reviewKey(a).localeCompare(reviewKey(b)))
    await writeIfChanged(this.progressFile, toJson(sorted))
  }

  async loadPracticeSessions(): Promise<PracticeSession[]> {
    const parsed = z.array(practiceSessionSchema).safeParse((await readJson(this.practiceSessionsFile)) ?? [])
    if (!parsed.success) {
      throw new VaultError('練習紀錄檔格式錯誤', formatIssues(parsed.error, 'progress/practice-sessions.json'))
    }
    return parsed.data
  }

  /** 依建立時間新到舊（同時間依 id）排序後寫入，讓 Git diff 穩定。 */
  async savePracticeSessions(sessions: PracticeSession[]): Promise<void> {
    const sorted = [...sessions].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    )
    await writeIfChanged(this.practiceSessionsFile, toJson(sorted))
  }
}
