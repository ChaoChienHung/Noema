/**
 * 讀內建擴充包：字庫（<dir>/library/**.json，拆檔的交換格式）與名單（<dir>/packs/*.json）。
 * 組合與對應的規則在 shared/packLibrary.ts；這裡只管檔案。伺服器與 pack 工具共用。
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { parseExchangeFile, type ValidationIssue } from '../shared/exchange.ts'
import { emptyContent, ENTITY_KINDS, EXCHANGE_VERSION, packListSchema, type PackList } from '../shared/model.ts'
import { checkLibrary, type PackLibrary } from '../shared/packLibrary.ts'

/** 資料夾下所有 JSON 檔（遞迴、排序）；資料夾不存在就是空的 */
async function jsonFiles(dir: string): Promise<string[]> {
  const names = await readdir(dir, { recursive: true }).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return []
    throw err
  })
  return names.filter((n) => n.endsWith('.json')).sort().map((n) => path.join(dir, n))
}

const readJson = async (file: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (err) {
    throw new Error(`${file}：${(err as Error).message}`)
  }
}

const describe = (issues: ValidationIssue[]) => issues.slice(0, 5).map((i) => `${i.path}：${i.message}`).join('\n')

/** 字庫各檔接成一份交換檔（還沒驗證） */
export async function readLibraryJson(dir: string): Promise<Record<string, unknown>> {
  const merged = emptyContent() as unknown as Record<string, unknown[]>
  for (const file of await jsonFiles(path.join(dir, 'library'))) {
    const json = (await readJson(file)) as Record<string, unknown[] | undefined>
    // 一個一個接，不用 push(...)：上萬筆時會超過參數上限
    for (const kind of ENTITY_KINDS) for (const item of json[kind] ?? []) merged[kind].push(item)
  }
  return { format: 'noema', version: EXCHANGE_VERSION, ...merged }
}

export async function readPackLists(dir: string): Promise<PackList[]> {
  return Promise.all((await jsonFiles(path.join(dir, 'packs'))).map(async (file) => {
    const parsed = packListSchema.safeParse(await readJson(file))
    if (!parsed.success) throw new Error(`${file}：${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('；')}`)
    if (parsed.data.id !== path.basename(file, '.json')) throw new Error(`${file}：id 要和檔名相同`)
    return parsed.data
  }))
}

export async function readLibrary(dir: string): Promise<PackLibrary> {
  const [json, packs] = await Promise.all([readLibraryJson(dir), readPackLists(dir)])
  const parsed = parseExchangeFile(json)
  if (!parsed.ok) throw new Error(`${dir}/library 沒通過驗證\n${describe(parsed.issues)}`)
  const { format: _f, version: _v, exportedAt: _e, ...content } = parsed.value
  const issues = checkLibrary({ content, packs })
  if (issues.length) throw new Error(`${dir} 的字庫或名單有錯\n${describe(issues)}`)
  return { content, packs }
}

/** 有快取的讀取：檔案的清單、大小與修改時間都沒變就用上一次的結果 */
export function contentLibrary(dir: string): () => Promise<PackLibrary> {
  let cached: { key: string; library: Promise<PackLibrary> } | undefined
  return async () => {
    const files = [...(await jsonFiles(path.join(dir, 'library'))), ...(await jsonFiles(path.join(dir, 'packs')))]
    const key = (await Promise.all(files.map(async (f) => {
      const s = await stat(f)
      return `${f}:${s.size}:${s.mtimeMs}`
    }))).join('\n')
    if (cached?.key !== key) cached = { key, library: readLibrary(dir) }
    return cached.library
  }
}
