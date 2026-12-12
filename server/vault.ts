/**
 * Vault：把內容與進度存成 Git 友善的 JSON 檔。
 *
 *   <vault>/
 *     vault.json                    檔頭與格式版本
 *     concepts/<conceptId>.json     概念 + 各語言的詞 + 概念拆分 + 字卡
 *     passages/<passageId>.json     閱讀文章
 *     questions/<questionId>.json   題目
 *     relations.json                同義/反義關係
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
  cardSchema,
  conceptSchema,
  conceptSplitSchema,
  emptyContent,
  lexemeSchema,
  passageSchema,
  questionSchema,
  relationSchema,
  reviewStateSchema,
  type ContentData,
  type ReviewState,
} from '../shared/model.ts'
import { reviewKey } from '../shared/exchange.ts'

const conceptBundleSchema = z.object({
  concept: conceptSchema,
  lexemes: z.array(lexemeSchema).default([]),
  splits: z.array(conceptSplitSchema).default([]),
  cards: z.array(cardSchema).default([]),
})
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
  private get relationsFile() {
    return path.join(this.root, 'relations.json')
  }
  private get progressFile() {
    return path.join(this.root, 'progress', 'review-states.json')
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
      const parsed = conceptBundleSchema.safeParse(await readJson(path.join(this.conceptsDir, `${id}.json`)))
      if (!parsed.success) {
        issues.push(...formatIssues(parsed.error, rel))
        continue
      }
      const b = parsed.data
      if (b.concept.id !== id) issues.push({ path: rel, message: `檔名與 concept.id（${b.concept.id}）不一致` })
      const foreign = [...b.lexemes, ...b.splits, ...b.cards].find((x) => x.conceptId !== b.concept.id)
      if (foreign) issues.push({ path: rel, message: `內含屬於其他概念（${foreign.conceptId}）的項目` })
      content.concepts.push(b.concept)
      content.lexemes.push(...b.lexemes)
      content.splits.push(...b.splits)
      content.cards.push(...b.cards)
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
    const relations = z.array(relationSchema).safeParse((await readJson(this.relationsFile)) ?? [])
    if (!relations.success) issues.push(...formatIssues(relations.error, 'relations.json'))
    else content.relations = relations.data

    if (issues.length) throw new VaultError('Vault 內有格式錯誤的檔案', issues)
    return content
  }

  /** 把整份內容寫回 Vault：只寫有變的檔案，刪掉已不存在的項目。 */
  async saveContent(content: ContentData): Promise<void> {
    const byConcept = new Map(
      content.concepts.map((concept) => [
        concept.id,
        { concept, lexemes: [] as ContentData['lexemes'], splits: [] as ContentData['splits'], cards: [] as ContentData['cards'] },
      ]),
    )
    const bundleOf = (conceptId: string) => {
      const b = byConcept.get(conceptId)
      if (!b) throw new VaultError(`找不到概念 ${conceptId}，無法寫入`)
      return b
    }
    content.lexemes.forEach((l) => bundleOf(l.conceptId).lexemes.push(l))
    content.splits.forEach((s) => bundleOf(s.conceptId).splits.push(s))
    content.cards.forEach((c) => bundleOf(c.conceptId).cards.push(c))

    await this.syncDir(this.conceptsDir, new Map([...byConcept].map(([id, b]) => [id, toJson(b)])))
    await this.syncDir(this.passagesDir, new Map(content.passages.map((p) => [p.id, toJson({ passage: p })])))
    await this.syncDir(this.questionsDir, new Map(content.questions.map((q) => [q.id, toJson({ question: q })])))
    await writeIfChanged(this.relationsFile, toJson(content.relations))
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
}
